import { testGeminiApiKey } from '../offscreen/gemini-live-client';
import { getSettings, normalizeCustomVocabulary, saveSettings } from '../shared/storage';
import {
  COMMON_LANGUAGES,
  MAX_CUSTOM_VOCABULARY,
  TranscriptionMode,
} from '../shared/types';

const setupCallout = document.getElementById('setupCallout') as HTMLDivElement;
const apiKeyInput = document.getElementById('apiKeyInput') as HTMLInputElement;
const toggleKeyVisibility = document.getElementById('toggleKeyVisibility') as HTMLButtonElement;
const testKeyBtn = document.getElementById('testKeyBtn') as HTMLButtonElement;
const testResultBanner = document.getElementById('testResultBanner') as HTMLDivElement;

const micStatusBadge = document.getElementById('micStatusBadge') as HTMLSpanElement;
const micSelect = document.getElementById('micSelect') as HTMLSelectElement;
const grantMicBtn = document.getElementById('grantMicBtn') as HTMLButtonElement;
const testMicBtn = document.getElementById('testMicBtn') as HTMLButtonElement;
const micMeterFill = document.getElementById('micMeterFill') as HTMLDivElement;

const optModeSmart = document.getElementById('optModeSmart') as HTMLButtonElement;
const optModeVerbatim = document.getElementById('optModeVerbatim') as HTMLButtonElement;
const optLangSelect = document.getElementById('optLangSelect') as HTMLSelectElement;
const customLangInput = document.getElementById('customLangInput') as HTMLInputElement;
const spokenFmtToggle = document.getElementById('spokenFmtToggle') as HTMLInputElement;
const vocabTextarea = document.getElementById('vocabTextarea') as HTMLTextAreaElement;
const vocabCount = document.getElementById('vocabCount') as HTMLSpanElement;

const inlineToggle = document.getElementById('inlineToggle') as HTMLInputElement;
const vadSelect = document.getElementById('vadSelect') as HTMLSelectElement;
const idleSelect = document.getElementById('idleSelect') as HTMLSelectElement;
const pttInput = document.getElementById('pttInput') as HTMLInputElement;
const clearPttBtn = document.getElementById('clearPttBtn') as HTMLButtonElement;
const shortcutsBtn = document.getElementById('shortcutsBtn') as HTMLButtonElement;
const saveBtn = document.getElementById('saveBtn') as HTMLButtonElement;
const toast = document.getElementById('toast') as HTMLDivElement;

let selectedMode: TranscriptionMode = 'SMART';
let pttCode = '';
let recordingPtt = false;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

// Live mic test state
let testStream: MediaStream | null = null;
let testAudioCtx: AudioContext | null = null;
let testRafId: number | null = null;

function showToast(text: string): void {
  toast.textContent = text;
  toast.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('visible');
  }, 2200);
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

async function refreshMicrophones(selectedDeviceId: string): Promise<void> {
  let permState: PermissionState | 'unknown' = 'unknown';
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    permState = status.state;
  } catch {
    permState = 'unknown';
  }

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

async function persistSettings(): Promise<void> {
  const languageCode =
    optLangSelect.value === '__custom__'
      ? customLangInput.value.trim()
      : optLangSelect.value;

  await saveSettings({
    apiKey: apiKeyInput.value.trim(),
    mode: selectedMode,
    languageCode,
    customVocabulary: normalizeCustomVocabulary(vocabTextarea.value),
    microphoneDeviceId: micSelect.value,
    vadSilenceMs: Number(vadSelect.value),
    idleAutoStopSec: Number(idleSelect.value),
    preferInlineInsertion: inlineToggle.checked,
    spokenFormattingInVerbatim: spokenFmtToggle.checked,
    pushToTalkKey: pttCode,
  });

  showToast('Settings saved');
}

async function init(): Promise<void> {
  const settings = await getSettings();

  const params = new URLSearchParams(window.location.search);
  if (params.get('setup') === 'apikey' && !settings.apiKey) {
    setupCallout.classList.remove('hidden');
  }

  apiKeyInput.value = settings.apiKey;
  renderMode(settings.mode);
  populateLanguages(settings.languageCode);
  spokenFmtToggle.checked = settings.spokenFormattingInVerbatim;
  vocabTextarea.value = settings.customVocabulary.join('\n');
  updateVocabCounter();

  inlineToggle.checked = settings.preferInlineInsertion;
  vadSelect.value = String(settings.vadSilenceMs);
  if (!vadSelect.value) vadSelect.value = '800';
  idleSelect.value = String(settings.idleAutoStopSec);
  if (!idleSelect.value) idleSelect.value = '60';

  pttCode = settings.pushToTalkKey;
  pttInput.value = pttCode;

  await refreshMicrophones(settings.microphoneDeviceId);
}

toggleKeyVisibility.addEventListener('click', () => {
  const hidden = apiKeyInput.type === 'password';
  apiKeyInput.type = hidden ? 'text' : 'password';
  toggleKeyVisibility.textContent = hidden ? 'Hide' : 'Show';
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
    setupCallout.classList.add('hidden');
    showToast('API key verified and saved');
  }
});

grantMicBtn.addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    await refreshMicrophones(micSelect.value);
    showToast('Microphone permission granted');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Microphone permission denied');
    await refreshMicrophones(micSelect.value);
  }
});

testMicBtn.addEventListener('click', () => {
  void toggleMicTest();
});

optModeSmart.addEventListener('click', () => renderMode('SMART'));
optModeVerbatim.addEventListener('click', () => renderMode('VERBATIM'));

optLangSelect.addEventListener('change', () => {
  const isCustom = optLangSelect.value === '__custom__';
  customLangInput.classList.toggle('hidden', !isCustom);
  if (isCustom) customLangInput.focus();
});

vocabTextarea.addEventListener('input', updateVocabCounter);

pttInput.addEventListener('focus', () => {
  recordingPtt = true;
  pttInput.placeholder = 'Press any key now (Esc to cancel)...';
});

pttInput.addEventListener('blur', () => {
  recordingPtt = false;
  pttInput.placeholder = 'Disabled – click here and press a key (e.g. Right Alt or F9)';
});

pttInput.addEventListener('keydown', (e) => {
  if (!recordingPtt) return;
  e.preventDefault();
  if (e.code === 'Escape') {
    pttInput.blur();
    return;
  }
  pttCode = e.code;
  pttInput.value = pttCode;
  pttInput.blur();
});

clearPttBtn.addEventListener('click', () => {
  pttCode = '';
  pttInput.value = '';
});

shortcutsBtn.addEventListener('click', () => {
  void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

saveBtn.addEventListener('click', () => {
  void persistSettings();
});

window.addEventListener('beforeunload', stopMicTest);

void init();
