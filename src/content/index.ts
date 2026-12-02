import {
  matchesPttKeyDown,
  matchesPttKeyUp,
  ParsedPttHotkey,
  parsePttHotkey,
} from '../shared/ptt-hotkey';
import { getPrefs, onPrefsChanged } from '../shared/storage';
import {
  ContentToSwMessage,
  DEFAULT_PREFS,
  SessionSnapshot,
  SwToContentMessage,
  TranscriptionMode,
} from '../shared/types';
import { ClipboardFallbackAdapter } from './adapters/clipboard-fallback-adapter';
import { ContentEditableAdapter } from './adapters/contenteditable-adapter';
import { GoogleDocsAdapter } from './adapters/google-docs-adapter';
import { InputTextareaAdapter } from './adapters/input-textarea-adapter';
import type { EditorAdapter } from './adapters/types';
import { DictationHud } from './hud';
import {
  detectActiveTarget,
  DetectedTarget,
  getDeepActiveElement,
  isContentEditableElement,
  isTextInputElement,
} from './target-detector';

const isTopFrame = window === window.top;

let sessionActive = false;
let isActiveTargetFrame = isTopFrame;
let currentMode: TranscriptionMode = 'SMART';
let preferInlineInsertion = DEFAULT_PREFS.preferInlineInsertion;
let spokenFormattingInVerbatim = DEFAULT_PREFS.spokenFormattingInVerbatim;
let parsedPttHotkey: ParsedPttHotkey | null = parsePttHotkey(DEFAULT_PREFS.pushToTalkKey);
let pttPressed = false;
let prefsInitialized = false;

let currentTargetId: string | null = null;
let activeAdapter: EditorAdapter | null = null;
let lastFocusedEditable: Element | null = null;

function sendToSw(msg: ContentToSwMessage): void {
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {});
  } catch {
    // Extension context invalidated during reload
  }
}

const hud = isTopFrame
  ? new DictationHud({
      onTogglePause: () => sendToSw({ type: 'HUD_TOGGLE_PAUSE' }),
      onStop: () => sendToSw({ type: 'HUD_STOP' }),
      onToggleMode: (mode) => sendToSw({ type: 'HUD_TOGGLE_MODE', mode }),
      onPositionChanged: (position) => sendToSw({ type: 'HUD_POSITION_CHANGED', position }),
      onOpenOptions: () => sendToSw({ type: 'OPEN_OPTIONS', query: 'setup=apikey' }),
    })
  : null;

function buildAdapterForTarget(target: DetectedTarget): EditorAdapter {
  const allowInline = preferInlineInsertion && !target.prefersFloatingPreview;

  if (target.kind === 'google-docs' && target.element instanceof HTMLIFrameElement) {
    return new GoogleDocsAdapter(target.element);
  }
  if (target.kind === 'input-textarea' && isTextInputElement(target.element)) {
    return new InputTextareaAdapter(target.element, allowInline);
  }
  if (target.kind === 'contenteditable' && isContentEditableElement(target.element)) {
    return new ContentEditableAdapter(target.element, allowInline);
  }
  return new ClipboardFallbackAdapter();
}

function refreshActiveTarget(forceNotify = false, restoreFocus = false): void {
  const detected = detectActiveTarget(document, window.location, lastFocusedEditable);
  const changed = detected.targetId !== currentTargetId;

  if (restoreFocus && detected.element instanceof HTMLElement && document.activeElement !== detected.element) {
    try {
      detected.element.focus({ preventScroll: true });
    } catch {
      detected.element.focus();
    }
  }

  if (changed || !activeAdapter) {
    currentTargetId = detected.targetId;
    activeAdapter = buildAdapterForTarget(detected);
    if (isTopFrame) {
      hud?.clearPreview();
    }
  }

  if (changed || forceNotify) {
    sendToSw({
      type: 'TARGET_FOCUS_CHANGED',
      targetId: detected.targetId,
      targetKind: detected.kind,
      hasEditableTarget: detected.kind !== 'none',
    });
  }
}

function handleSessionState(msg: Extract<SwToContentMessage, { type: 'SESSION_STATE' }>): void {
  const snapshot: SessionSnapshot = msg.snapshot;
  currentMode = snapshot.mode;
  preferInlineInsertion = msg.preferInlineInsertion;
  spokenFormattingInVerbatim = msg.spokenFormattingInVerbatim;
  isActiveTargetFrame = msg.isActiveTargetFrame;

  const wasActive = sessionActive;
  sessionActive =
    snapshot.status === 'connecting' ||
    snapshot.status === 'listening' ||
    snapshot.status === 'finalizing' ||
    snapshot.status === 'paused' ||
    snapshot.status === 'reconnecting';

  if (isTopFrame && hud) {
    hud.setPosition(msg.hudPosition);
    hud.updateState(snapshot);
  }

  if (sessionActive && !wasActive) {
    activeAdapter = null;
    currentTargetId = null;
    refreshActiveTarget(true, true);
  } else if (!sessionActive) {
    activeAdapter?.resetSession();
    activeAdapter = null;
    currentTargetId = null;
  }
}

chrome.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
  const msg = raw as SwToContentMessage;

  switch (msg.type) {
    case 'SESSION_STATE':
      ensurePrefsLoaded();
      handleSessionState(msg);
      sendResponse({ ok: true });
      return false;

    case 'QUERY_ACTIVE_TARGET':
      refreshActiveTarget(true);
      sendResponse({ ok: true });
      return false;

    case 'SESSION_ROTATED':
      activeAdapter?.resetSession();
      if (isTopFrame) {
        hud?.clearPreview();
      }
      sendResponse({ ok: true });
      return false;

    case 'AUDIO_LEVEL':
      if (isTopFrame) {
        hud?.updateAudioLevel(msg.rms);
      }
      return false;

    case 'TRANSCRIPT_INTERIM': {
      if (!sessionActive) return false;
      if (isActiveTargetFrame) {
        if (!activeAdapter) refreshActiveTarget(false);
        const result = activeAdapter?.applyInterim(msg.text, currentMode);
        if (isTopFrame && result) {
          hud?.updatePreview(
            result.strategy,
            result.previewFinal ?? '',
            result.previewInterim ?? msg.text,
            result.notice
          );
        }
      } else if (isTopFrame) {
        // Active target is in an iframe; keep HUD unobtrusive unless needed
        hud?.updatePreview('inline', '', '');
      }
      return false;
    }

    case 'TRANSCRIPT_FINAL': {
      if (!sessionActive) return false;
      if (isActiveTargetFrame) {
        if (!activeAdapter) refreshActiveTarget(false);
        const result = activeAdapter?.applyFinal(
          msg.text,
          msg.mode,
          spokenFormattingInVerbatim
        );
        if (isTopFrame && result) {
          hud?.updatePreview(
            result.strategy,
            result.previewFinal ?? '',
            result.previewInterim ?? '',
            result.notice
          );
        }
      }
      return false;
    }

    case 'TURN_COMPLETE':
      return false;
  }

  return false;
});

// Continuously remember the last focused editable element (so toolbar popup blur never loses target),
// and update live focus transitions while dictation is active for follow-focus & SMART rotation.
document.addEventListener(
  'focusin',
  () => {
    ensurePrefsLoaded();
    const active = getDeepActiveElement(document);
    if (isTextInputElement(active) || isContentEditableElement(active)) {
      lastFocusedEditable = active;
    }
    if (!sessionActive) return;
    refreshActiveTarget(false);
  },
  true
);

// Load only non-sensitive preferences (never reads apiKey).
// Subframes defer reading until first focus or session activation to avoid overhead on ad/tracking iframes.
function ensurePrefsLoaded(): void {
  if (prefsInitialized) return;
  prefsInitialized = true;
  void getPrefs()
    .then((p) => {
      parsedPttHotkey = parsePttHotkey(p.pushToTalkKey);
      preferInlineInsertion = p.preferInlineInsertion;
      spokenFormattingInVerbatim = p.spokenFormattingInVerbatim;
    })
    .catch(() => {});
  onPrefsChanged((p) => {
    parsedPttHotkey = parsePttHotkey(p.pushToTalkKey);
    preferInlineInsertion = p.preferInlineInsertion;
    spokenFormattingInVerbatim = p.spokenFormattingInVerbatim;
  });
}

if (isTopFrame) {
  ensurePrefsLoaded();
}

window.addEventListener(
  'keydown',
  (e) => {
    if (!parsedPttHotkey) return;
    if (matchesPttKeyDown(e, parsedPttHotkey)) {
      e.preventDefault();
      if (e.repeat || pttPressed) return;
      pttPressed = true;
      sendToSw({ type: 'PTT_START' });
    }
  },
  true
);

window.addEventListener(
  'keyup',
  (e) => {
    if (!parsedPttHotkey || !pttPressed) return;
    if (matchesPttKeyUp(e, parsedPttHotkey)) {
      e.preventDefault();
      pttPressed = false;
      sendToSw({ type: 'PTT_STOP' });
    }
  },
  true
);

window.addEventListener('blur', () => {
  if (pttPressed) {
    pttPressed = false;
    sendToSw({ type: 'PTT_STOP' });
  }
});
