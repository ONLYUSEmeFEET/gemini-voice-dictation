import { InputTextareaAdapter } from '../content/adapters/input-textarea-adapter';
import { testGeminiApiKey } from '../offscreen/gemini-live-client';
import {
  buildHotkeySpecFromKeyDown,
  formatPttHotkey,
  isModifierCode,
  isUnsafeSingleTypingKey,
  parsePttHotkey,
} from '../shared/ptt-hotkey';
import {
  getSettings,
  normalizeCustomVocabulary,
  savePrefs,
  saveSettings,
} from '../shared/storage';
import {
  COMMON_LANGUAGES,
  MAX_CUSTOM_VOCABULARY,
  SessionSnapshot,
  SwToUiBroadcastMessage,
  TranscriptionMode,
  UiToSwMessage,
} from '../shared/types';

const setupCallout = document.getElementById('setupCallout') as HTMLDivElement;

// Onboarding elements
const onboardingCard = document.getElementById('onboardingCard') as HTMLElement;
const dismissOnboardingBtn = document.getElementById('dismissOnboardingBtn') as HTMLButtonElement;
const stepApiKey = document.getElementById('stepApiKey') as HTMLDivElement;
const stepApiBadge = document.getElementById('stepApiBadge') as HTMLSpanElement;
const stepMic = document.getElementById('stepMic') as HTMLDivElement;
const stepMicBadge = document.getElementById('stepMicBadge') as HTMLSpanElement;
const stepGrantMicBtn = document.getElementById('stepGrantMicBtn') as HTMLButtonElement;
const stepPractice = document.getElementById('stepPractice') as HTMLDivElement;
const stepPracticeBadge = document.getElementById('stepPracticeBadge') as HTMLSpanElement;
const practiceTextarea = document.getElementById('practiceTextarea') as HTMLTextAreaElement;
const practiceMeterFill = document.getElementById('practiceMeterFill') as HTMLDivElement;
const practiceToggleBtn = document.getElementById('practiceToggleBtn') as HTMLButtonElement;
const practiceClearBtn = document.getElementById('practiceClearBtn') as HTMLButtonElement;

// API key elements
const apiKeyInput = document.getElementById('apiKeyInput') as HTMLInputElement;
const toggleKeyVisibility = document.getElementById('toggleKeyVisibility') as HTMLButtonElement;
const saveKeyBtn = document.getElementById('saveKeyBtn') as HTMLButtonElement;
const testKeyBtn = document.getElementById('testKeyBtn') as HTMLButtonElement;
const testResultBanner = document.getElementById('testResultBanner') as HTMLDivElement;

// Mic elements
const micStatusBadge = document.getElementById('micStatusBadge') as HTMLSpanElement;
const micSelect = document.getElementById('micSelect') as HTMLSelectElement;
const grantMicBtn = document.getElementById('grantMicBtn') as HTMLButtonElement;
const testMicBtn = document.getElementById('testMicBtn') as HTMLButtonElement;
const micMeterFill = document.getElementById('micMeterFill') as HTMLDivElement;

// Transcription elements
const optModeSmart = document.getElementById('optModeSmart') as HTMLButtonElement;
const optModeVerbatim = document.getElementById('optModeVerbatim') as HTMLButtonElement;
const optLangSelect = document.getElementById('optLangSelect') as HTMLSelectElement;
const customLangInput = document.getElementById('customLangInput') as HTMLInputElement;
const spokenFmtToggle = document.getElementById('spokenFmtToggle') as HTMLInputElement;
const vocabTextarea = document.getElementById('vocabTextarea') as HTMLTextAreaElement;
const vocabCount = document.getElementById('vocabCount') as HTMLSpanElement;

// Behavior & Hotkey elements
const inlineToggle = document.getElementById('inlineToggle') as HTMLInputElement;
const soundCuesToggle = document.getElementById('soundCuesToggle') as HTMLInputElement;
const vadSelect = document.getElementById('vadSelect') as HTMLSelectElement;
const idleSelect = document.getElementById('idleSelect') as HTMLSelectElement;
const pttInput = document.getElementById('pttInput') as HTMLInputElement;
const pttWarning = document.getElementById('pttWarning') as HTMLDivElement;
const clearPttBtn = document.getElementById('clearPttBtn') as HTMLButtonElement;
const resetHudBtn = document.getElementById('resetHudBtn') as HTMLButtonElement;
const shortcutsBtn = document.getElementById('shortcutsBtn') as HTMLButtonElement;
const versionLabel = document.getElementById('versionLabel') as HTMLSpanElement;
const toast = document.getElementById('toast') as HTMLDivElement;

const practiceAdapter = new InputTextareaAdapter(practiceTextarea, true);

let selectedMode: TranscriptionMode = 'SMART';
let pttCode = '';
let recordingPtt = false;
let pendingModifierCode: string | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let vocabDebounceTimer: ReturnType<typeof setTimeout> | null = null;

let hasApiKey = false;
let micGranted = false;
let practiceActive = false;
let practiceCompleted = false;

// Live mic test state
let testStream: MediaStream | null = null;
let testAudioCtx: AudioContext | null = null;
let testRafId: number | null = null;

function sendToSw<T = unknown>(msg: UiToSwMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function showToast(text: string): void {
  toast.textContent = text;
  toast.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('visible');
  }, 2000);
}

function updateOnboardingChecklist(): void {
  stepApiKey.classList.toggle('done', hasApiKey);
  stepApiBadge.className = hasApiKey ? 'badge ok' : 'badge warn';
  stepApiBadge.textContent = hasApiKey ? 'Done' : 'Pending';

  stepMic.classList.toggle('done', micGranted);
  stepMicBadge.className = micGranted ? 'badge ok' : 'badge warn';
  stepMicBadge.textContent = micGranted ? 'Allowed' : 'Pending';
  stepGrantMicBtn.classList.toggle('hidden', micGranted);

  stepPractice.classList.toggle('done', practiceCompleted);
  if (practiceCompleted) {
    stepPracticeBadge.className = 'badge ok';
    stepPracticeBadge.textContent = 'Working!';
  } else if (practiceActive) {
    stepPracticeBadge.className = 'badge live';
    stepPracticeBadge.textContent = 'Listening...';
  } else {
    stepPracticeBadge.className = 'badge';
    stepPracticeBadge.textContent = 'Ready to test';
  }

  practiceToggleBtn.disabled = !hasApiKey || !micGranted;
}

function renderMode(mode: TranscriptionMode): void {
  selectedMode = mode;
  optModeSmart.classList.toggle('active', mode === 'SMART');
  optModeVerbatim.classList.toggle('active', mode === 'VERBATIM');
}

function populateLanguages(savedCode: string): void {
  optLangSelect.innerHTML = '';
  let matchedPreset = false;

  for (const item of COMMON_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = item.code;
    opt.textContent = item.label;
    if (item.code === savedCode) {
      opt.selected = true;
      matchedPreset = true;
    }
    optLangSelect.appendChild(opt);
  }

  const customOpt = document.createElement('option');
  customOpt.value = '__custom__';
  customOpt.textContent = 'Custom BCP-47 code...';
  if (savedCode && !matchedPreset) {
    customOpt.selected = true;
    customLangInput.value = savedCode;
    customLangInput.classList.remove('hidden');
  }
  optLangSelect.appendChild(customOpt);
}

function updateVocabCounter(): void {
  const terms = normalizeCustomVocabulary(vocabTextarea.value);
  vocabCount.textContent = `${terms.length} / ${MAX_CUSTOM_VOCABULARY.toLocaleString()}`;
  vocabCount.className = terms.length >= MAX_CUSTOM_VOCABULARY ? 'badge warn' : 'badge';
}

function renderPttBinding(spec: string): void {
  pttCode = spec;
  pttInput.value = formatPttHotkey(spec);

  const parsed = parsePttHotkey(spec);
  if (parsed && parsed.modifiers.length === 0 && isUnsafeSingleTypingKey(parsed.code)) {
    pttWarning.className = 'banner';
    pttWarning.textContent =
      `Warning: "${formatPttHotkey(spec)}" is a regular typing key. Prefer a combo (like Ctrl+Space) or a dedicated key (Right Ctrl, Right Alt, F9).`;
  } else {
    pttWarning.className = 'banner hidden';
    pttWarning.textContent = '';
  }
}

async function autoSavePrefs(updates: Parameters<typeof savePrefs>[0], label = 'Saved'): Promise<void> {
  await savePrefs(updates);
  showToast(label);
}

async function refreshMicrophones(selectedDeviceId: string): Promise<void> {
  let permState: PermissionState | 'unknown' = 'unknown';
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    permState = status.state;
  } catch {
    permState = 'unknown';
  }

  micGranted = permState === 'granted';
  micStatusBadge.className = 'badge';
  if (permState === 'granted') {
    micStatusBadge.classList.add('ok');
    micStatusBadge.textContent = 'Allowed';
  } else if (permState === 'denied') {
    micStatusBadge.classList.add('err');
    micStatusBadge.textContent = 'Blocked in Chrome';
  } else {
    micStatusBadge.classList.add('warn');
    micStatusBadge.textContent = 'Permission Needed';
  }

  micSelect.innerHTML = '';
  const defaultOpt = document.createElement('option');
  defaultOpt.value = '';
  defaultOpt.textContent = 'System Default Microphone';
  micSelect.appendChild(defaultOpt);

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((d) => d.kind === 'audioinput');
    for (let i = 0; i < audioInputs.length; i++) {
      const dev = audioInputs[i];
      if (!dev || dev.deviceId === 'default') continue;
      const opt = document.createElement('option');
      opt.value = dev.deviceId;
      opt.textContent = dev.label || `Microphone ${i + 1}`;
      if (dev.deviceId === selectedDeviceId) {
        opt.selected = true;
      }
      micSelect.appendChild(opt);
    }
  } catch {
    // Ignore enumerateDevices errors prior to permission grant
  }

  updateOnboardingChecklist();
}

async function requestMicPermission(): Promise<void> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    await refreshMicrophones(micSelect.value);
    showToast('Microphone permission granted');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Microphone permission denied');
    await refreshMicrophones(micSelect.value);
  }
}

function stopMicTest(): void {
  if (testRafId !== null) {
    cancelAnimationFrame(testRafId);
    testRafId = null;
  }
  if (testAudioCtx) {
    void testAudioCtx.close().catch(() => {});
    testAudioCtx = null;
  }
  if (testStream) {
    for (const track of testStream.getTracks()) track.stop();
    testStream = null;
  }
  micMeterFill.style.width = '0%';
  testMicBtn.textContent = 'Test Mic';
}

async function toggleMicTest(): Promise<void> {
  if (testStream) {
    stopMicTest();
    return;
  }

  try {
    const deviceId = micSelect.value;
    testStream = await navigator.mediaDevices.getUserMedia({
      audio: deviceId ? { deviceId: { exact: deviceId } } : true,
    });
    await refreshMicrophones(deviceId);

    testAudioCtx = new AudioContext();
    const src = testAudioCtx.createMediaStreamSource(testStream);
    const analyser = testAudioCtx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);

    const data = new Uint8Array(analyser.fftSize);
    testMicBtn.textContent = 'Stop Test';

    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = ((data[i] ?? 128) - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      const pct = Math.min(100, Math.round(rms * 360));
      micMeterFill.style.width = `${pct}%`;
      testRafId = requestAnimationFrame(tick);
    };
    tick();
  } catch (err) {
    stopMicTest();
    showToast(err instanceof Error ? err.message : 'Unable to access microphone.');
  }
}

function renderPracticeState(snapshot: SessionSnapshot): void {
  const running =
    snapshot.status === 'listening' ||
    snapshot.status === 'connecting' ||
    snapshot.status === 'finalizing' ||
    snapshot.status === 'reconnecting' ||
    snapshot.status === 'paused';

  if (!running && practiceActive) {
    practiceActive = false;
    practiceMeterFill.style.width = '0%';
    void sendToSw({ type: 'SIDEPANEL_FOCUS', focused: false });
  }

  practiceToggleBtn.className = practiceActive ? 'btn btn-danger' : 'btn btn-primary';
  practiceToggleBtn.textContent = practiceActive
    ? 'Stop Practice Dictation'
    : 'Start Practice Dictation';
  updateOnboardingChecklist();
}

async function init(): Promise<void> {
  const settings = await getSettings();

  try {
    const manifest = chrome.runtime.getManifest();
    versionLabel.textContent = `v${manifest.version}`;
  } catch {
    // Fallback to static label
  }

  const params = new URLSearchParams(window.location.search);
  const isWelcome = params.get('welcome') === '1';
  if (params.get('setup') === 'apikey' && !settings.apiKey) {
    setupCallout.classList.remove('hidden');
  }

  hasApiKey = settings.apiKey.length > 0;
  apiKeyInput.value = settings.apiKey;
  renderMode(settings.mode);
  populateLanguages(settings.languageCode);
  spokenFmtToggle.checked = settings.spokenFormattingInVerbatim;
  vocabTextarea.value = settings.customVocabulary.join('\n');
  updateVocabCounter();

  inlineToggle.checked = settings.preferInlineInsertion;
  soundCuesToggle.checked = settings.soundCues;
  vadSelect.value = String(settings.vadSilenceMs);
  if (!vadSelect.value) vadSelect.value = '800';
  idleSelect.value = String(settings.idleAutoStopSec);
  if (!idleSelect.value) idleSelect.value = '60';

  renderPttBinding(settings.pushToTalkKey);
  await refreshMicrophones(settings.microphoneDeviceId);

  const shouldShowOnboarding =
    isWelcome || (!settings.onboardingDismissed && (!hasApiKey || !micGranted));
  onboardingCard.classList.toggle('hidden', !shouldShowOnboarding);
}

// Onboarding events
dismissOnboardingBtn.addEventListener('click', () => {
  onboardingCard.classList.add('hidden');
  void savePrefs({ onboardingDismissed: true });
});

stepGrantMicBtn.addEventListener('click', () => {
  void requestMicPermission();
});

practiceToggleBtn.addEventListener('click', async () => {
  if (!practiceActive) {
    practiceActive = true;
    practiceTextarea.focus();
    await sendToSw({ type: 'SIDEPANEL_FOCUS', focused: true });
    const res = await sendToSw<{ snapshot: SessionSnapshot }>({ type: 'START_DICTATION' });
    renderPracticeState(res.snapshot);
  } else {
    practiceActive = false;
    await sendToSw({ type: 'STOP_DICTATION' });
    await sendToSw({ type: 'SIDEPANEL_FOCUS', focused: false });
    practiceMeterFill.style.width = '0%';
    renderPracticeState({
      status: 'idle',
      mode: selectedMode,
      languageCode: '',
      errorMessage: null,
      errorCode: null,
    });
  }
});

practiceClearBtn.addEventListener('click', () => {
  practiceTextarea.value = '';
  practiceAdapter.resetSession();
  if (practiceActive) {
    void sendToSw({ type: 'SIDEPANEL_CLEAR_SESSION' });
  }
});

// Live transcript reception for the embedded Step 3 Practice Box
chrome.runtime.onMessage.addListener((raw) => {
  const msg = raw as SwToUiBroadcastMessage;
  if (!practiceActive) return;

  switch (msg.type) {
    case 'SESSION_STATE_BROADCAST':
      renderPracticeState(msg.snapshot);
      break;
    case 'SIDEPANEL_TRANSCRIPT_INTERIM':
      practiceAdapter.applyInterim(msg.text, selectedMode);
      break;
    case 'SIDEPANEL_TRANSCRIPT_FINAL':
      practiceAdapter.applyFinal(msg.text, msg.mode, spokenFmtToggle.checked);
      if (msg.text.trim().length > 0 && !practiceCompleted) {
        practiceCompleted = true;
        updateOnboardingChecklist();
        showToast('Dictation works! You are all set.');
      }
      break;
    case 'SIDEPANEL_AUDIO_LEVEL': {
      const pct = Math.min(100, Math.round(msg.rms * 360));
      practiceMeterFill.style.width = `${pct}%`;
      break;
    }
    case 'SIDEPANEL_SESSION_ROTATED':
      practiceAdapter.resetSession();
      break;
  }
});

// API key events
toggleKeyVisibility.addEventListener('click', () => {
  const hidden = apiKeyInput.type === 'password';
  apiKeyInput.type = hidden ? 'text' : 'password';
  toggleKeyVisibility.textContent = hidden ? 'Hide' : 'Show';
});

saveKeyBtn.addEventListener('click', async () => {
  const key = apiKeyInput.value.trim();
  await saveSettings({ apiKey: key });
  hasApiKey = key.length > 0;
  if (hasApiKey) setupCallout.classList.add('hidden');
  updateOnboardingChecklist();
  showToast('API key saved');
});

testKeyBtn.addEventListener('click', async () => {
  const key = apiKeyInput.value.trim();
  testKeyBtn.disabled = true;
  testKeyBtn.textContent = 'Testing...';
  testResultBanner.className = 'banner';
  testResultBanner.textContent = 'Connecting to gemini-3.5-transcribe-live...';

  const result = await testGeminiApiKey(key);
  testKeyBtn.disabled = false;
  testKeyBtn.textContent = 'Test Connection';

  testResultBanner.className = result.ok ? 'banner success' : 'banner error';
  testResultBanner.textContent = result.message;

  if (result.ok) {
    await saveSettings({ apiKey: key });
    hasApiKey = true;
    setupCallout.classList.add('hidden');
    updateOnboardingChecklist();
    showToast('API key verified and saved');
  }
});

// Microphone events
grantMicBtn.addEventListener('click', () => {
  void requestMicPermission();
});

testMicBtn.addEventListener('click', () => {
  void toggleMicTest();
});

micSelect.addEventListener('change', () => {
  void autoSavePrefs({ microphoneDeviceId: micSelect.value }, 'Microphone saved');
});

// Auto-saved transcription & behavior events
optModeSmart.addEventListener('click', () => {
  renderMode('SMART');
  void autoSavePrefs({ mode: 'SMART' }, 'Mode: Smart');
});

optModeVerbatim.addEventListener('click', () => {
  renderMode('VERBATIM');
  void autoSavePrefs({ mode: 'VERBATIM' }, 'Mode: Verbatim');
});

optLangSelect.addEventListener('change', () => {
  const isCustom = optLangSelect.value === '__custom__';
  customLangInput.classList.toggle('hidden', !isCustom);
  if (isCustom) {
    customLangInput.focus();
  } else {
    void autoSavePrefs({ languageCode: optLangSelect.value }, 'Language saved');
  }
});

customLangInput.addEventListener('change', () => {
  void autoSavePrefs({ languageCode: customLangInput.value.trim() }, 'Language saved');
});

spokenFmtToggle.addEventListener('change', () => {
  void autoSavePrefs({ spokenFormattingInVerbatim: spokenFmtToggle.checked });
});

vocabTextarea.addEventListener('input', () => {
  updateVocabCounter();
  if (vocabDebounceTimer) clearTimeout(vocabDebounceTimer);
  vocabDebounceTimer = setTimeout(() => {
    void autoSavePrefs(
      { customVocabulary: normalizeCustomVocabulary(vocabTextarea.value) },
      'Vocabulary saved'
    );
  }, 450);
});

inlineToggle.addEventListener('change', () => {
  void autoSavePrefs({ preferInlineInsertion: inlineToggle.checked });
});

soundCuesToggle.addEventListener('change', () => {
  void autoSavePrefs({ soundCues: soundCuesToggle.checked });
});

vadSelect.addEventListener('change', () => {
  void autoSavePrefs({ vadSilenceMs: Number(vadSelect.value) });
});

idleSelect.addEventListener('change', () => {
  void autoSavePrefs({ idleAutoStopSec: Number(idleSelect.value) });
});

// Push-to-Talk recorder (auto-saves on bind/clear)
pttInput.addEventListener('focus', () => {
  recordingPtt = true;
  pendingModifierCode = null;
  pttInput.placeholder = 'Press a key or combo now (Esc to cancel)...';
});

pttInput.addEventListener('blur', () => {
  recordingPtt = false;
  pendingModifierCode = null;
  pttInput.placeholder =
    'Disabled – click here and press a key (e.g. Right Ctrl, F9) or combo (e.g. Ctrl+Space)';
});

pttInput.addEventListener('keydown', (e) => {
  if (!recordingPtt) return;
  e.preventDefault();
  if (e.code === 'Escape') {
    pttInput.blur();
    return;
  }

  if (isModifierCode(e.code)) {
    pendingModifierCode = e.code;
    pttInput.value = `${formatPttHotkey(e.code)} + ... (release to bind standalone)`;
    return;
  }

  pendingModifierCode = null;
  const spec = buildHotkeySpecFromKeyDown(e);
  renderPttBinding(spec);
  pttInput.blur();
  void autoSavePrefs({ pushToTalkKey: pttCode }, 'Push-to-Talk hotkey saved');
});

pttInput.addEventListener('keyup', (e) => {
  if (!recordingPtt) return;
  if (pendingModifierCode && e.code === pendingModifierCode) {
    e.preventDefault();
    const standalone = pendingModifierCode;
    pendingModifierCode = null;
    renderPttBinding(standalone);
    pttInput.blur();
    void autoSavePrefs({ pushToTalkKey: pttCode }, 'Push-to-Talk hotkey saved');
  }
});

clearPttBtn.addEventListener('click', () => {
  renderPttBinding('');
  void autoSavePrefs({ pushToTalkKey: '' }, 'Push-to-Talk disabled');
});

resetHudBtn.addEventListener('click', () => {
  void autoSavePrefs({ hudPosition: null }, 'HUD position reset to bottom-center');
});

shortcutsBtn.addEventListener('click', () => {
  void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

window.addEventListener('beforeunload', () => {
  stopMicTest();
  if (practiceActive) {
    void sendToSw({ type: 'SIDEPANEL_FOCUS', focused: false });
    void sendToSw({ type: 'STOP_DICTATION' });
  }
});

void init();
