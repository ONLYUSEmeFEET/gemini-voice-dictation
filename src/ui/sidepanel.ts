import { InputTextareaAdapter } from '../content/adapters/input-textarea-adapter';
import {
  matchesPttKeyDown,
  matchesPttKeyUp,
  ParsedPttHotkey,
  parsePttHotkey,
} from '../shared/ptt-hotkey';
import { onSettingsChanged } from '../shared/storage';
import {
  DEFAULT_SETTINGS,
  ExtensionSettings,
  SessionSnapshot,
  SwToUiBroadcastMessage,
  TranscriptionMode,
  UiToSwMessage,
} from '../shared/types';

const statusBadge = document.getElementById('spStatusBadge') as HTMLSpanElement;
const banner = document.getElementById('spBanner') as HTMLDivElement;
const toggleBtn = document.getElementById('spToggleBtn') as HTMLButtonElement;
const pauseBtn = document.getElementById('spPauseBtn') as HTMLButtonElement;
const meterFill = document.getElementById('spMeterFill') as HTMLDivElement;
const modeSmartBtn = document.getElementById('spModeSmart') as HTMLButtonElement;
const modeVerbatimBtn = document.getElementById('spModeVerbatim') as HTMLButtonElement;
const dictationBox = document.getElementById('dictationBox') as HTMLTextAreaElement;
const searchGoogleBtn = document.getElementById('searchGoogleBtn') as HTMLButtonElement;
const copyTextBtn = document.getElementById('copyTextBtn') as HTMLButtonElement;
const clearTextBtn = document.getElementById('clearTextBtn') as HTMLButtonElement;
const openGoogleBtn = document.getElementById('openGoogleBtn') as HTMLButtonElement;

const adapter = new InputTextareaAdapter(dictationBox, true);
let currentMode: TranscriptionMode = 'SMART';
let spokenFormattingInVerbatim = DEFAULT_SETTINGS.spokenFormattingInVerbatim;
let parsedPttHotkey: ParsedPttHotkey | null = null;
let pttPressed = false;

function sendToSw<T = unknown>(msg: UiToSwMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function renderMode(mode: TranscriptionMode): void {
  currentMode = mode;
  modeSmartBtn.classList.toggle('active', mode === 'SMART');
  modeVerbatimBtn.classList.toggle('active', mode === 'VERBATIM');
}

function renderSnapshot(snapshot: SessionSnapshot): void {
  renderMode(snapshot.mode);

  const isActive =
    snapshot.status === 'listening' ||
    snapshot.status === 'connecting' ||
    snapshot.status === 'finalizing' ||
    snapshot.status === 'reconnecting' ||
    snapshot.status === 'paused';

  statusBadge.className = 'badge';
  switch (snapshot.status) {
    case 'listening':
      statusBadge.classList.add('live');
      statusBadge.textContent = 'Listening';
      break;
    case 'finalizing':
      statusBadge.classList.add('warn');
      statusBadge.textContent = 'Finalizing...';
      meterFill.style.width = '0%';
      break;
    case 'connecting':
      statusBadge.classList.add('warn');
      statusBadge.textContent = 'Connecting';
      break;
    case 'reconnecting':
      statusBadge.classList.add('warn');
      statusBadge.textContent = 'Reconnecting';
      break;
    case 'paused':
      statusBadge.textContent = 'Paused';
      meterFill.style.width = '0%';
      break;
    case 'error':
      statusBadge.classList.add('err');
      statusBadge.textContent = 'Error';
      meterFill.style.width = '0%';
      break;
    default:
      statusBadge.classList.add('ok');
      statusBadge.textContent = 'Ready';
      meterFill.style.width = '0%';
      break;
  }

  toggleBtn.className = isActive ? 'btn btn-danger' : 'btn btn-primary';
  toggleBtn.textContent = isActive ? 'Stop Dictation' : 'Start Dictation';

  pauseBtn.classList.toggle('hidden', !isActive);
  pauseBtn.textContent = snapshot.status === 'paused' ? 'Resume' : 'Pause';

  if (snapshot.status === 'error' && snapshot.errorMessage) {
    banner.className = 'banner error';
    banner.textContent = snapshot.errorMessage;
  } else {
    banner.className = 'banner hidden';
    banner.textContent = '';
  }
}

function submitGoogleSearch(): void {
  const query = dictationBox.value.trim();
  if (!query) return;
  void sendToSw({ type: 'SEARCH_GOOGLE_IN_ACTIVE_TAB', query });
}

toggleBtn.addEventListener('click', async () => {
  const res = await sendToSw<{ snapshot: SessionSnapshot }>({ type: 'TOGGLE_DICTATION' });
  renderSnapshot(res.snapshot);
  dictationBox.focus();
});

pauseBtn.addEventListener('click', () => {
  void chrome.runtime.sendMessage({ type: 'HUD_TOGGLE_PAUSE' });
});

modeSmartBtn.addEventListener('click', async () => {
  const res = await sendToSw<{ snapshot: SessionSnapshot }>({
    type: 'SET_MODE',
    mode: 'SMART',
  });
  renderSnapshot(res.snapshot);
});

modeVerbatimBtn.addEventListener('click', async () => {
  const res = await sendToSw<{ snapshot: SessionSnapshot }>({
    type: 'SET_MODE',
    mode: 'VERBATIM',
  });
  renderSnapshot(res.snapshot);
});

searchGoogleBtn.addEventListener('click', submitGoogleSearch);

copyTextBtn.addEventListener('click', () => {
  const text = dictationBox.value.trim();
  if (!text) return;
  void navigator.clipboard.writeText(text).then(() => {
    copyTextBtn.textContent = 'Copied';
    setTimeout(() => {
      copyTextBtn.textContent = 'Copy';
    }, 1400);
  });
});

clearTextBtn.addEventListener('click', () => {
  dictationBox.value = '';
  adapter.resetSession();
  void sendToSw({ type: 'SIDEPANEL_CLEAR_SESSION' });
  dictationBox.focus();
});

openGoogleBtn.addEventListener('click', () => {
  void sendToSw({ type: 'OPEN_GOOGLE_SEARCH_TAB' });
});

dictationBox.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    submitGoogleSearch();
  }
});

// Support Push-to-Talk directly inside the Side Panel as well
window.addEventListener(
  'keydown',
  (e) => {
    if (!parsedPttHotkey) return;
    if (matchesPttKeyDown(e, parsedPttHotkey)) {
      e.preventDefault();
      if (e.repeat || pttPressed) return;
      pttPressed = true;
      void chrome.runtime.sendMessage({ type: 'PTT_START' });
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
      void chrome.runtime.sendMessage({ type: 'PTT_STOP' });
    }
  },
  true
);

window.addEventListener('blur', () => {
  if (pttPressed) {
    pttPressed = false;
    void chrome.runtime.sendMessage({ type: 'PTT_STOP' });
  }
});

onSettingsChanged((s) => {
  parsedPttHotkey = parsePttHotkey(s.pushToTalkKey);
  spokenFormattingInVerbatim = s.spokenFormattingInVerbatim;
});

dictationBox.addEventListener('focus', () => {
  void sendToSw({ type: 'SIDEPANEL_FOCUS', focused: true });
});

dictationBox.addEventListener('blur', () => {
  void sendToSw({ type: 'SIDEPANEL_FOCUS', focused: false });
});

window.addEventListener('beforeunload', () => {
  void sendToSw({ type: 'SIDEPANEL_FOCUS', focused: false });
});

chrome.runtime.onMessage.addListener((raw) => {
  const msg = raw as SwToUiBroadcastMessage;
  switch (msg.type) {
    case 'SESSION_STATE_BROADCAST':
      renderSnapshot(msg.snapshot);
      break;
    case 'SIDEPANEL_TRANSCRIPT_INTERIM':
      adapter.applyInterim(msg.text, currentMode);
      dictationBox.scrollTop = dictationBox.scrollHeight;
      break;
    case 'SIDEPANEL_TRANSCRIPT_FINAL':
      adapter.applyFinal(msg.text, msg.mode, spokenFormattingInVerbatim);
      dictationBox.scrollTop = dictationBox.scrollHeight;
      break;
    case 'SIDEPANEL_AUDIO_LEVEL': {
      const pct = Math.min(100, Math.round(msg.rms * 360));
      meterFill.style.width = `${pct}%`;
      break;
    }
    case 'SIDEPANEL_SESSION_ROTATED':
      adapter.resetSession();
      break;
  }
});

async function init(): Promise<void> {
  const res = await sendToSw<{ snapshot: SessionSnapshot; settings: ExtensionSettings }>({
    type: 'GET_SESSION_STATE',
  });
  spokenFormattingInVerbatim = res.settings.spokenFormattingInVerbatim;
  parsedPttHotkey = parsePttHotkey(res.settings.pushToTalkKey);
  renderSnapshot(res.snapshot);
  dictationBox.focus();
}

void init();
