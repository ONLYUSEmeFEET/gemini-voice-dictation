import {
  COMMON_LANGUAGES,
  ExtensionSettings,
  SessionSnapshot,
  TranscriptionMode,
  UiToSwMessage,
} from '../shared/types';

const statusBadge = document.getElementById('statusBadge') as HTMLSpanElement;
const setupBanner = document.getElementById('setupBanner') as HTMLDivElement;
const setupBannerText = document.getElementById('setupBannerText') as HTMLSpanElement;
const setupBannerBtn = document.getElementById('setupBannerBtn') as HTMLButtonElement;
const setupBannerAltBtn = document.getElementById('setupBannerAltBtn') as HTMLButtonElement;
const toggleBtn = document.getElementById('toggleBtn') as HTMLButtonElement;
const modeSmartBtn = document.getElementById('modeSmart') as HTMLButtonElement;
const modeVerbatimBtn = document.getElementById('modeVerbatim') as HTMLButtonElement;
const modeHint = document.getElementById('modeHint') as HTMLSpanElement;
const langSelect = document.getElementById('langSelect') as HTMLSelectElement;
const openOptionsBtn = document.getElementById('openOptionsBtn') as HTMLButtonElement;
const openShortcutsBtn = document.getElementById('openShortcutsBtn') as HTMLButtonElement;

let currentSettings: ExtensionSettings | null = null;
let currentStatus: SessionSnapshot['status'] = 'idle';
let micPermissionState: PermissionState | 'unknown' = 'unknown';
let activeTabWindowId: number | null = null;
let activeTabIsRestricted = false;
let activeShortcutLabel = '';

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

function sendMessage<T>(msg: UiToSwMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function populateLanguages(selectedCode: string): void {
  langSelect.innerHTML = '';
  let found = false;
  for (const item of COMMON_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = item.code;
    opt.textContent = item.label;
    if (item.code === selectedCode) {
      opt.selected = true;
      found = true;
    }
    langSelect.appendChild(opt);
  }
  if (!found && selectedCode) {
    const customOpt = document.createElement('option');
    customOpt.value = selectedCode;
    customOpt.textContent = `Custom (${selectedCode})`;
    customOpt.selected = true;
    langSelect.appendChild(customOpt);
  }
}

function renderMode(mode: TranscriptionMode): void {
  const isSmart = mode === 'SMART';
  modeSmartBtn.classList.toggle('active', isSmart);
  modeVerbatimBtn.classList.toggle('active', !isSmart);
  modeHint.textContent = isSmart
    ? 'Cleans filler words, fixes self-corrections, and formats punctuation.'
    : 'Exact word-for-word transcript (supports spoken "new line" & "new paragraph").';
}

function renderSetupBanner(snapshot: SessionSnapshot): void {
  setupBanner.classList.remove('hidden', 'error', 'success');
  setupBannerAltBtn.classList.add('hidden');

  if (snapshot.status === 'error' && snapshot.errorMessage) {
    setupBanner.classList.add('error');
    setupBannerText.textContent = snapshot.errorMessage;
    setupBannerBtn.textContent = 'Settings';
    setupBannerBtn.onclick = () => void chrome.runtime.openOptionsPage();
    return;
  }

  if (currentSettings && !currentSettings.apiKey) {
    setupBannerText.textContent = 'Add your Gemini API key to get started.';
    setupBannerBtn.textContent = 'Add Key';
    setupBannerBtn.onclick = () => void chrome.runtime.openOptionsPage();
    return;
  }

  if (micPermissionState === 'prompt' || micPermissionState === 'denied') {
    setupBannerText.textContent = 'Grant one-time microphone permission.';
    setupBannerBtn.textContent = 'Allow Mic';
    setupBannerBtn.onclick = () => {
      void chrome.tabs.create({ url: chrome.runtime.getURL('permissions.html') });
    };
    return;
  }

  if (activeTabIsRestricted) {
    setupBannerText.textContent =
      'Chrome blocks dictation & Push-to-Talk on New Tab. Use the Side Panel or google.com.';
    setupBannerBtn.textContent = 'Side Panel';
    setupBannerBtn.onclick = () => {
      if (activeTabWindowId !== null && chrome.sidePanel?.open) {
        void chrome.sidePanel.open({ windowId: activeTabWindowId }).catch(() => {});
        window.close();
      }
    };
    setupBannerAltBtn.classList.remove('hidden');
    setupBannerAltBtn.textContent = 'google.com';
    setupBannerAltBtn.onclick = () => {
      void sendMessage({ type: 'OPEN_GOOGLE_SEARCH_TAB' }).then(() => window.close());
    };
    return;
  }

  setupBanner.classList.add('hidden');
}

function renderSnapshot(snapshot: SessionSnapshot): void {
  currentStatus = snapshot.status;
  renderMode(snapshot.mode);
  renderSetupBanner(snapshot);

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
      statusBadge.textContent = 'Finalizing';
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
      break;
    case 'error':
      statusBadge.classList.add('err');
      statusBadge.textContent = 'Error';
      break;
    default:
      statusBadge.classList.add('ok');
      statusBadge.textContent = 'Ready';
      break;
  }

  const shortcutSuffix = activeShortcutLabel ? ` (${activeShortcutLabel})` : '';
  toggleBtn.className = isActive ? 'btn btn-danger popup-cta' : 'btn btn-primary popup-cta';
  toggleBtn.textContent = isActive
    ? `Stop Dictation${shortcutSuffix}`
    : `Start Dictation${shortcutSuffix}`;
}

async function checkMicPermission(): Promise<void> {
  try {
    const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    micPermissionState = res.state;
  } catch {
    micPermissionState = 'unknown';
  }
}

async function loadActiveShortcut(): Promise<void> {
  try {
    const commands = await chrome.commands.getAll();
    const toggleCmd = commands.find((c) => c.name === 'toggle-dictation');
    activeShortcutLabel = toggleCmd?.shortcut?.trim() ?? '';
  } catch {
    activeShortcutLabel = '';
  }
}

async function init(): Promise<void> {
  await Promise.all([checkMicPermission(), loadActiveShortcut()]);
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    activeTabWindowId = tab?.windowId ?? null;
    activeTabIsRestricted = !isInjectableUrl(tab?.url);
  } catch {
    activeTabIsRestricted = false;
  }

  const res = await sendMessage<{ snapshot: SessionSnapshot; settings: ExtensionSettings }>({
    type: 'GET_SESSION_STATE',
  });
  currentSettings = res.settings;
  populateLanguages(res.settings.languageCode);
  renderSnapshot(res.snapshot);
}

toggleBtn.addEventListener('click', async () => {
  const isIdle = currentStatus === 'idle' || currentStatus === 'error';
  if (isIdle && activeTabIsRestricted && activeTabWindowId !== null && chrome.sidePanel?.open) {
    // Call sidePanel.open synchronously inside click gesture before awaiting message
    void chrome.sidePanel.open({ windowId: activeTabWindowId }).catch(() => {});
  }
  const res = await sendMessage<{ snapshot: SessionSnapshot }>({ type: 'TOGGLE_DICTATION' });
  renderSnapshot(res.snapshot);
  if (isIdle && activeTabIsRestricted) {
    window.close();
  }
});

modeSmartBtn.addEventListener('click', async () => {
  const res = await sendMessage<{ snapshot: SessionSnapshot }>({
    type: 'SET_MODE',
    mode: 'SMART',
  });
  renderSnapshot(res.snapshot);
});

modeVerbatimBtn.addEventListener('click', async () => {
  const res = await sendMessage<{ snapshot: SessionSnapshot }>({
    type: 'SET_MODE',
    mode: 'VERBATIM',
  });
  renderSnapshot(res.snapshot);
});

langSelect.addEventListener('change', async () => {
  const res = await sendMessage<{ snapshot: SessionSnapshot }>({
    type: 'SET_LANGUAGE',
    languageCode: langSelect.value,
  });
  renderSnapshot(res.snapshot);
});

openOptionsBtn.addEventListener('click', () => {
  void chrome.runtime.openOptionsPage();
});

openShortcutsBtn.addEventListener('click', () => {
  void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

chrome.runtime.onMessage.addListener((raw) => {
  const msg = raw as { type?: string; snapshot?: SessionSnapshot };
  if (msg.type === 'SESSION_STATE_BROADCAST' && msg.snapshot) {
    renderSnapshot(msg.snapshot);
  }
});

void init();
