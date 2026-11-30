import type { UiToSwMessage } from '../shared/types';

const allowBtn = document.getElementById('allowBtn') as HTMLButtonElement;
const openOptionsBtn = document.getElementById('openOptionsBtn') as HTMLButtonElement;
const permStatus = document.getElementById('permStatus') as HTMLDivElement;

const params = new URLSearchParams(window.location.search);
const shouldAutoStart = params.get('autostart') === '1';

allowBtn.addEventListener('click', async () => {
  allowBtn.disabled = true;
  allowBtn.textContent = 'Requesting microphone...';
  permStatus.className = 'banner hidden';

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();

    permStatus.className = 'banner success';
    permStatus.textContent =
      'Microphone access granted! You can return to your tab and press Alt+Shift+D to dictate.';
    allowBtn.textContent = 'Microphone Enabled';

    void chrome.runtime.sendMessage({
      type: 'MIC_PERMISSION_GRANTED',
      autoStart: shouldAutoStart,
    } satisfies UiToSwMessage);
  } catch (err) {
    allowBtn.disabled = false;
    allowBtn.textContent = 'Try Again';
    permStatus.className = 'banner error';
    permStatus.textContent =
      err instanceof Error
        ? `Permission not granted: ${err.message}`
        : 'Microphone permission was denied. Check Chrome site settings for this extension.';
  }
});

openOptionsBtn.addEventListener('click', () => {
  void chrome.runtime.openOptionsPage();
});
