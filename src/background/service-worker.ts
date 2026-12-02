import { getSettings, onSettingsChanged, saveSettings } from '../shared/storage';
import {
  ContentToSwMessage,
  DEFAULT_SETTINGS,
  ExtensionSettings,
  OFFSCREEN_PORT_NAME,
  OffscreenToSwMessage,
  SessionErrorCode,
  SessionSnapshot,
  SessionStatus,
  SwToContentMessage,
  SwToOffscreenMessage,
  SwToUiBroadcastMessage,
  TargetKind,
  UiToSwMessage,
} from '../shared/types';

const CONTEXT_MENU_ID = 'gemini-dictation-toggle';
const OFFSCREEN_URL = 'offscreen.html';

let currentSettings: ExtensionSettings = { ...DEFAULT_SETTINGS };
let status: SessionStatus = 'idle';
let errorMessage: string | null = null;
let errorCode: SessionErrorCode | null = null;

let offscreenPort: chrome.runtime.Port | null = null;
let pendingOffscreenWaiters: Array<() => void> = [];
let creatingOffscreen: Promise<void> | null = null;

let activeTabId: number | null = null;
let activeTabIsRestricted = false;
let sidePanelFocused = false;
let activeFrameId = 0;
let activeTargetKey: string | null = null;
let activeTargetKind: TargetKind = 'none';
let hasTranscriptInCurrentSession = false;
let currentSessionId = 0;
let stoppingRequested = false;
let pendingPttFinish = false;

function getSnapshot(): SessionSnapshot {
  return {
    status,
    mode: currentSettings.mode,
    languageCode: currentSettings.languageCode,
    errorMessage,
    errorCode,
  };
}

function isActiveStatus(s: SessionStatus): boolean {
  return (
    s === 'connecting' ||
    s === 'listening' ||
    s === 'finalizing' ||
    s === 'paused' ||
    s === 'reconnecting'
  );
}

function updateBadge(): void {
  switch (status) {
    case 'listening':
      void chrome.action.setBadgeText({ text: 'ON' });
      void chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
      void chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
      break;
    case 'finalizing':
      void chrome.action.setBadgeText({ text: '...' });
      void chrome.action.setBadgeBackgroundColor({ color: '#3b82f6' });
      void chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
      break;
    case 'connecting':
    case 'reconnecting':
      void chrome.action.setBadgeText({ text: '...' });
      void chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' });
      void chrome.action.setBadgeTextColor?.({ color: '#111827' });
      break;
    case 'paused':
      void chrome.action.setBadgeText({ text: 'II' });
      void chrome.action.setBadgeBackgroundColor({ color: '#64748b' });
      void chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
      break;
    case 'error':
      void chrome.action.setBadgeText({ text: '!' });
      void chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
      void chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
      break;
    default:
      void chrome.action.setBadgeText({ text: '' });
      break;
  }
}

function isInjectableUrl(url: string | undefined): boolean {
  if (!url) return false;
  if (
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://chromewebstore.google.com')
  ) {
    return false;
  }
  return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('file://');
}

async function refreshTabRestrictedStatus(tabId: number): Promise<boolean> {
  try {
    const tab = await chrome.tabs.get(tabId);
    const restricted = !isInjectableUrl(tab.url);
    if (tabId === activeTabId) {
      activeTabIsRestricted = restricted;
    }
    return restricted;
  } catch {
    return true;
  }
}

function sendBroadcastToUi(msg: SwToUiBroadcastMessage): void {
  void chrome.runtime.sendMessage(msg).catch(() => {
    // No popup or side panel open
  });
}

async function ensureContentScriptInjected(tabId: number): Promise<void> {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!isInjectableUrl(tab.url)) return;
  } catch {
    return;
  }

  try {
    await chrome.tabs.sendMessage(
      tabId,
      { type: 'QUERY_ACTIVE_TARGET' } satisfies SwToContentMessage,
      { frameId: 0 }
    );
  } catch {
    try {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ['content.js'],
      });
    } catch {
      // Restricted pages (Chrome Web Store, chrome://) cannot be scripted
    }
  }
}

async function sendToTabFrame(
  tabId: number,
  frameId: number,
  message: SwToContentMessage
): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message, { frameId });
  } catch {
    // Frame may have navigated away or does not accept content scripts
  }
}

async function broadcastStateToTab(tabId: number, overrideSnapshot?: SessionSnapshot): Promise<void> {
  const snapshot = overrideSnapshot ?? getSnapshot();

  // Always notify top frame (owns the Shadow DOM HUD)
  await sendToTabFrame(tabId, 0, {
    type: 'SESSION_STATE',
    snapshot,
    preferInlineInsertion: currentSettings.preferInlineInsertion,
    spokenFormattingInVerbatim: currentSettings.spokenFormattingInVerbatim,
    hudPosition: currentSettings.hudPosition,
    isActiveTargetFrame: activeFrameId === 0,
  });

  // If focus is inside a subframe, also sync state to that frame
  if (activeFrameId !== 0) {
    await sendToTabFrame(tabId, activeFrameId, {
      type: 'SESSION_STATE',
      snapshot,
      preferInlineInsertion: currentSettings.preferInlineInsertion,
      spokenFormattingInVerbatim: currentSettings.spokenFormattingInVerbatim,
      hudPosition: currentSettings.hudPosition,
      isActiveTargetFrame: true,
    });
  }
}

function broadcastStateToExtensionViews(): void {
  sendBroadcastToUi({
    type: 'SESSION_STATE_BROADCAST',
    snapshot: getSnapshot(),
    isRestrictedTab: activeTabIsRestricted,
  });
}

async function syncAllState(): Promise<void> {
  updateBadge();
  broadcastStateToExtensionViews();
  if (activeTabId !== null) {
    await broadcastStateToTab(activeTabId);
  }
}

async function hasOffscreenDocument(): Promise<boolean> {
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
    });
    return contexts.length > 0;
  }
  return offscreenPort !== null;
}

async function ensureOffscreenReady(): Promise<chrome.runtime.Port> {
  if (offscreenPort) return offscreenPort;

  const alreadyExists = await hasOffscreenDocument();
  if (!alreadyExists) {
    if (!creatingOffscreen) {
      creatingOffscreen = chrome.offscreen
        .createDocument({
          url: OFFSCREEN_URL,
          reasons: [
            chrome.offscreen.Reason.USER_MEDIA,
            chrome.offscreen.Reason.AUDIO_PLAYBACK,
          ],
          justification:
            'Capture microphone audio, play subtle dictation chimes, and stream 16kHz PCM to the Gemini Live Transcribe API.',
        })
        .finally(() => {
          creatingOffscreen = null;
        });
    }
    await creatingOffscreen;
  }

  if (offscreenPort) return offscreenPort;

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for offscreen audio host.'));
    }, 5000);

    pendingOffscreenWaiters.push(() => {
      clearTimeout(timer);
      resolve();
    });
  });

  if (!offscreenPort) {
    throw new Error('Offscreen audio host disconnected before ready.');
  }
  return offscreenPort;
}

async function closeOffscreenIfIdle(): Promise<void> {
  if (isActiveStatus(status)) return;
  try {
    if (await hasOffscreenDocument()) {
      await chrome.offscreen.closeDocument();
    }
  } catch {
    // Ignore close races
  }
}

function postToOffscreen(msg: SwToOffscreenMessage): void {
  try {
    offscreenPort?.postMessage(msg);
  } catch {
    // Ignored; handled by disconnect lifecycle
  }
}

async function resolveCurrentActiveTab(): Promise<number | null> {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs[0]?.id ?? null;
}

async function startDictation(explicitTabId?: number): Promise<void> {
  currentSettings = await getSettings();
  errorMessage = null;
  errorCode = null;
  stoppingRequested = false;
  pendingPttFinish = false;

  if (!currentSettings.apiKey) {
    status = 'error';
    errorCode = 'NO_API_KEY';
    errorMessage = 'Add your Gemini API key in Options to start dictating.';
    await syncAllState();
    await chrome.tabs.create({ url: chrome.runtime.getURL('options.html?setup=apikey') });
    return;
  }

  const tabId = explicitTabId ?? (await resolveCurrentActiveTab());
  activeTabId = tabId;
  activeTabIsRestricted = tabId !== null ? await refreshTabRestrictedStatus(tabId) : true;
  activeFrameId = 0;
  activeTargetKey = null;
  activeTargetKind = 'none';
  hasTranscriptInCurrentSession = false;

  if (tabId !== null && !activeTabIsRestricted) {
    await ensureContentScriptInjected(tabId);
    await sendToTabFrame(tabId, 0, { type: 'QUERY_ACTIVE_TARGET' });
  }

  status = 'connecting';
  await syncAllState();

  try {
    const port = await ensureOffscreenReady();
    port.postMessage({
      type: 'START_CAPTURE',
      settings: currentSettings,
    } satisfies SwToOffscreenMessage);
    if (pendingPttFinish) {
      pendingPttFinish = false;
      status = 'finalizing';
      await syncAllState();
      port.postMessage({ type: 'FINISH_CAPTURE' } satisfies SwToOffscreenMessage);
    }
  } catch (err) {
    status = 'error';
    errorCode = 'MIC_ERROR';
    errorMessage =
      err instanceof Error ? err.message : 'Could not start offscreen audio capture.';
    await syncAllState();
  }
}

async function finishDictationGracefully(): Promise<void> {
  if (!isActiveStatus(status) || status === 'finalizing') return;
  if (!offscreenPort) {
    // Still booting offscreen during an ultra-short PTT press – finish right after START_CAPTURE
    pendingPttFinish = true;
    status = 'finalizing';
    await syncAllState();
    return;
  }
  status = 'finalizing';
  await syncAllState();
  postToOffscreen({ type: 'FINISH_CAPTURE' });
}

async function stopDictation(): Promise<void> {
  stoppingRequested = true;
  pendingPttFinish = false;
  if (offscreenPort) {
    postToOffscreen({ type: 'STOP_CAPTURE' });
  }
  status = 'idle';
  errorMessage = null;
  errorCode = null;
  hasTranscriptInCurrentSession = false;
  activeTargetKey = null;
  await syncAllState();

  // Close offscreen document shortly after stopping so the browser clears the mic indicator
  setTimeout(() => {
    void closeOffscreenIfIdle();
  }, 300);
}

async function toggleDictation(explicitTabId?: number): Promise<void> {
  if (isActiveStatus(status)) {
    await stopDictation();
  } else {
    await startDictation(explicitTabId);
  }
}

async function rotateSmartSessionIfNeeded(reason: 'focus-change' | 'settings-change'): Promise<void> {
  if (!isActiveStatus(status) || !offscreenPort) return;
  if (reason === 'focus-change' && (currentSettings.mode !== 'SMART' || !hasTranscriptInCurrentSession)) {
    return;
  }

  hasTranscriptInCurrentSession = false;
  postToOffscreen({ type: 'ROTATE_SESSION', settings: currentSettings });
  const nextSid = currentSessionId + 1;
  if (activeTabIsRestricted || sidePanelFocused) {
    sendBroadcastToUi({ type: 'SIDEPANEL_SESSION_ROTATED', sessionId: nextSid });
  }
  if (activeTabId !== null && !activeTabIsRestricted) {
    await sendToTabFrame(activeTabId, activeFrameId, {
      type: 'SESSION_ROTATED',
      sessionId: nextSid,
    });
    if (activeFrameId !== 0) {
      await sendToTabFrame(activeTabId, 0, {
        type: 'SESSION_ROTATED',
        sessionId: nextSid,
      });
    }
  }
}

async function routeTranscriptToActiveTab(message: SwToContentMessage): Promise<void> {
  // Route directly to the Chrome Side Panel when on chrome://newtab / restricted pages,
  // or when the user is explicitly focused inside the Side Panel scratchpad.
  if (activeTabIsRestricted || sidePanelFocused) {
    if (message.type === 'TRANSCRIPT_INTERIM') {
      sendBroadcastToUi({
        type: 'SIDEPANEL_TRANSCRIPT_INTERIM',
        text: message.text,
        sessionId: message.sessionId,
      });
    } else if (message.type === 'TRANSCRIPT_FINAL') {
      sendBroadcastToUi({
        type: 'SIDEPANEL_TRANSCRIPT_FINAL',
        text: message.text,
        mode: message.mode,
        sessionId: message.sessionId,
      });
    }
    return;
  }

  if (activeTabId === null) return;

  // Send to active target frame for text insertion
  await sendToTabFrame(activeTabId, activeFrameId, message);

  // If active target is in a subframe, mirror transcript to top frame so the HUD stays updated
  if (activeFrameId !== 0) {
    await sendToTabFrame(activeTabId, 0, message);
  }
}

function handleOffscreenMessage(msg: OffscreenToSwMessage): void {
  switch (msg.type) {
    case 'OFFSCREEN_READY':
      return;

    case 'STATE_CHANGED': {
      if (stoppingRequested && msg.status !== 'idle') return;
      status = msg.status;
      errorMessage = msg.errorMessage ?? null;
      errorCode = msg.errorCode ?? null;

      if (msg.status === 'error' && msg.errorCode === 'MIC_PERMISSION_DENIED') {
        void chrome.tabs.create({
          url: chrome.runtime.getURL('permissions.html?autostart=1'),
        });
      }

      if (msg.status === 'idle' || msg.status === 'error') {
        setTimeout(() => {
          void closeOffscreenIfIdle();
        }, 300);
      }

      void syncAllState();
      return;
    }

    case 'TRANSCRIPT_INTERIM':
      currentSessionId = msg.sessionId;
      hasTranscriptInCurrentSession = true;
      void routeTranscriptToActiveTab({
        type: 'TRANSCRIPT_INTERIM',
        text: msg.text,
        sessionId: msg.sessionId,
      });
      return;

    case 'TRANSCRIPT_FINAL':
      currentSessionId = msg.sessionId;
      hasTranscriptInCurrentSession = true;
      void routeTranscriptToActiveTab({
        type: 'TRANSCRIPT_FINAL',
        text: msg.text,
        mode: msg.mode,
        sessionId: msg.sessionId,
      });
      return;

    case 'TURN_COMPLETE':
      void routeTranscriptToActiveTab({
        type: 'TURN_COMPLETE',
        sessionId: msg.sessionId,
      });
      return;

    case 'AUDIO_LEVEL':
      if (activeTabIsRestricted || sidePanelFocused) {
        sendBroadcastToUi({ type: 'SIDEPANEL_AUDIO_LEVEL', rms: msg.rms });
      }
      if (activeTabId !== null && !activeTabIsRestricted) {
        void sendToTabFrame(activeTabId, 0, { type: 'AUDIO_LEVEL', rms: msg.rms });
      }
      return;

    case 'IDLE_AUTO_STOP':
      status = 'idle';
      errorCode = 'IDLE_TIMEOUT';
      errorMessage = 'Stopped automatically after extended silence.';
      hasTranscriptInCurrentSession = false;
      void syncAllState();
      setTimeout(() => {
        void closeOffscreenIfIdle();
      }, 300);
      return;
  }
}

// ---------------------------------------------------------------------------
// Chrome Event Listeners
// ---------------------------------------------------------------------------

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== OFFSCREEN_PORT_NAME) return;

  offscreenPort = port;
  const waiters = pendingOffscreenWaiters;
  pendingOffscreenWaiters = [];
  for (const resolve of waiters) resolve();

  port.onMessage.addListener((raw) => {
    handleOffscreenMessage(raw as OffscreenToSwMessage);
  });

  port.onDisconnect.addListener(() => {
    if (offscreenPort === port) {
      offscreenPort = null;
    }
    if (isActiveStatus(status) && !stoppingRequested) {
      status = 'idle';
      void syncAllState();
    }
  });
});

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Toggle Voice Dictation for Gemini',
      contexts: ['editable', 'page', 'selection'],
    });
  });

  if (details.reason === 'install') {
    void chrome.tabs.create({ url: chrome.runtime.getURL('options.html?welcome=1') });
  }
});

chrome.runtime.onStartup.addListener(() => {
  // Clear any stale badge left from an unexpected browser shutdown
  void chrome.action.setBadgeText({ text: '' });
});

function maybeOpenSidePanelForTab(tab: chrome.tabs.Tab | undefined): void {
  if (!tab || isActiveStatus(status)) return;
  if (!isInjectableUrl(tab.url) && tab.windowId !== undefined && chrome.sidePanel?.open) {
    // Must be invoked synchronously inside the user-gesture callback before any await
    void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return;
  maybeOpenSidePanelForTab(tab);
  void toggleDictation(tab?.id);
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'toggle-dictation') {
    maybeOpenSidePanelForTab(tab);
    void toggleDictation(tab?.id);
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const restricted = await refreshTabRestrictedStatus(tabId);

  if (!isActiveStatus(status)) {
    activeTabId = tabId;
    activeTabIsRestricted = restricted;
    return;
  }

  const prevTabId = activeTabId;
  activeTabId = tabId;
  activeTabIsRestricted = restricted;
  activeFrameId = 0;
  activeTargetKey = null;
  activeTargetKind = 'none';

  // Hide HUD on the previous tab cleanly
  if (prevTabId !== null && prevTabId !== tabId) {
    await broadcastStateToTab(prevTabId, {
      ...getSnapshot(),
      status: 'idle',
      errorMessage: null,
      errorCode: null,
    });
  }

  if (!restricted) {
    await ensureContentScriptInjected(tabId);
  }
  await rotateSmartSessionIfNeeded('focus-change');
  broadcastStateToExtensionViews();
  if (!restricted) {
    await broadcastStateToTab(tabId);
    await sendToTabFrame(tabId, 0, { type: 'QUERY_ACTIVE_TARGET' });
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tabId !== activeTabId || !changeInfo.url) return;
  activeTabIsRestricted = !isInjectableUrl(tab.url);
  if (isActiveStatus(status)) {
    broadcastStateToExtensionViews();
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (activeTabId === tabId) {
    activeTabId = null;
    activeFrameId = 0;
    activeTargetKey = null;
  }
});

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  const msg = raw as ContentToSwMessage | UiToSwMessage;

  switch (msg.type) {
    case 'GET_SESSION_STATE':
      void getSettings().then((settings) => {
        currentSettings = settings;
        sendResponse({ snapshot: getSnapshot(), settings });
      });
      return true;

    case 'TOGGLE_DICTATION':
      void toggleDictation().then(() => sendResponse({ snapshot: getSnapshot() }));
      return true;

    case 'START_DICTATION':
      void startDictation().then(() => sendResponse({ snapshot: getSnapshot() }));
      return true;

    case 'STOP_DICTATION':
    case 'HUD_STOP':
      void stopDictation().then(() => sendResponse({ snapshot: getSnapshot() }));
      return true;

    case 'HUD_TOGGLE_PAUSE':
      if (status === 'listening') {
        postToOffscreen({ type: 'PAUSE_CAPTURE' });
      } else if (status === 'paused') {
        postToOffscreen({ type: 'RESUME_CAPTURE' });
      }
      sendResponse({ ok: true });
      return false;

    case 'HUD_TOGGLE_MODE':
    case 'SET_MODE':
      void saveSettings({ mode: msg.mode }).then((updated) => {
        currentSettings = updated;
        sendResponse({ snapshot: getSnapshot() });
      });
      return true;

    case 'SET_LANGUAGE':
      void saveSettings({ languageCode: msg.languageCode }).then((updated) => {
        currentSettings = updated;
        sendResponse({ snapshot: getSnapshot() });
      });
      return true;

    case 'HUD_POSITION_CHANGED':
      void saveSettings({ hudPosition: msg.position });
      sendResponse({ ok: true });
      return false;

    case 'PTT_START':
      if (!isActiveStatus(status)) {
        void startDictation(sender.tab?.id);
      }
      sendResponse({ ok: true });
      return false;

    case 'PTT_STOP':
      if (isActiveStatus(status)) {
        void finishDictationGracefully();
      }
      sendResponse({ ok: true });
      return false;

    case 'OPEN_GOOGLE_SEARCH_TAB':
      void (async () => {
        const tabId = activeTabId ?? (await resolveCurrentActiveTab());
        if (tabId !== null) {
          await chrome.tabs.update(tabId, { url: 'https://www.google.com/' });
        } else {
          await chrome.tabs.create({ url: 'https://www.google.com/' });
        }
      })();
      sendResponse({ ok: true });
      return false;

    case 'OPEN_OPTIONS': {
      const suffix = msg.query ? `?${msg.query}` : '';
      void chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${suffix}`) });
      sendResponse({ ok: true });
      return false;
    }

    case 'MIC_PERMISSION_GRANTED':
      if (msg.autoStart) {
        void startDictation();
      }
      sendResponse({ ok: true });
      return false;

    case 'SEARCH_GOOGLE_IN_ACTIVE_TAB': {
      const trimmed = msg.query.trim();
      if (trimmed) {
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
        void (async () => {
          const tabId = activeTabId ?? (await resolveCurrentActiveTab());
          if (tabId !== null) {
            await chrome.tabs.update(tabId, { url: searchUrl });
          } else {
            await chrome.tabs.create({ url: searchUrl });
          }
          if (isActiveStatus(status)) {
            await stopDictation();
          }
        })();
      }
      sendResponse({ ok: true });
      return false;
    }

    case 'SIDEPANEL_FOCUS': {
      const changed = sidePanelFocused !== msg.focused;
      sidePanelFocused = msg.focused;
      if (changed && isActiveStatus(status)) {
        void rotateSmartSessionIfNeeded('focus-change');
      }
      sendResponse({ ok: true });
      return false;
    }

    case 'SIDEPANEL_CLEAR_SESSION':
      if (isActiveStatus(status)) {
        void rotateSmartSessionIfNeeded('settings-change');
      }
      sendResponse({ ok: true });
      return false;

    case 'TARGET_FOCUS_CHANGED': {
      const senderTabId = sender.tab?.id ?? null;
      const senderFrameId = sender.frameId ?? 0;

      if (senderTabId === null || senderTabId !== activeTabId) {
        sendResponse({ ok: true });
        return false;
      }

      if (msg.hasEditableTarget && msg.targetId) {
        const nextKey = `${senderTabId}:${senderFrameId}:${msg.targetId}`;
        const prevKey = activeTargetKey;
        const prevFrame = activeFrameId;

        activeFrameId = senderFrameId;
        activeTargetKey = nextKey;
        activeTargetKind = msg.targetKind;

        if (prevKey !== null && prevKey !== nextKey) {
          void rotateSmartSessionIfNeeded('focus-change');
        }
        if (prevFrame !== senderFrameId && isActiveStatus(status)) {
          void broadcastStateToTab(senderTabId);
        }
      } else if (senderFrameId === activeFrameId && !msg.hasEditableTarget) {
        // Focused element moved to non-editable area in the active frame
        if (activeTargetKind !== 'none') {
          activeTargetKind = 'none';
          activeTargetKey = null;
        }
      }
      sendResponse({ ok: true });
      return false;
    }
  }

  return false;
});

// React to live settings updates from Options / Popup
void getSettings().then((settings) => {
  currentSettings = settings;
});

onSettingsChanged((next) => {
  const prev = currentSettings;
  currentSettings = next;

  const requiresSessionRotate =
    prev.mode !== next.mode ||
    prev.languageCode !== next.languageCode ||
    prev.apiKey !== next.apiKey ||
    prev.customVocabulary.join('\0') !== next.customVocabulary.join('\0');

  if (isActiveStatus(status)) {
    if (requiresSessionRotate) {
      void rotateSmartSessionIfNeeded('settings-change');
    } else if (
      prev.vadSilenceMs !== next.vadSilenceMs ||
      prev.idleAutoStopSec !== next.idleAutoStopSec
    ) {
      postToOffscreen({ type: 'UPDATE_SETTINGS', settings: next });
    }
    void syncAllState();
  }
});
