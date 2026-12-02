import type {
  HudPosition,
  InsertionStrategy,
  SessionSnapshot,
  TranscriptionMode,
} from '../shared/types';

export interface HudCallbacks {
  onTogglePause: () => void;
  onStop: () => void;
  onToggleMode: (nextMode: TranscriptionMode) => void;
  onPositionChanged: (pos: HudPosition | null) => void;
  onOpenOptions: () => void;
}

const SVG_GRIP = `<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true"><circle cx="2.5" cy="2.5" r="1.2"/><circle cx="7.5" cy="2.5" r="1.2"/><circle cx="2.5" cy="7" r="1.2"/><circle cx="7.5" cy="7" r="1.2"/><circle cx="2.5" cy="11.5" r="1.2"/><circle cx="7.5" cy="11.5" r="1.2"/></svg>`;
const SVG_PAUSE = `<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><rect x="2" y="1.5" width="2.8" height="9" rx="0.9"/><rect x="7.2" y="1.5" width="2.8" height="9" rx="0.9"/></svg>`;
const SVG_PLAY = `<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M3 1.7a.6.6 0 0 1 .9-.52l6.7 4.3a.6.6 0 0 1 0 1.04l-6.7 4.3A.6.6 0 0 1 3 10.3V1.7z"/></svg>`;
const SVG_STOP = `<svg width="11" height="11" viewBox="0 0 11 11" fill="currentColor" aria-hidden="true"><rect x="1.5" y="1.5" width="8" height="8" rx="1.6"/></svg>`;

const HUD_STYLES = `
:host {
  all: initial;
  position: fixed;
  z-index: 2147483647;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
  color: #f8fafc;
  pointer-events: none;
}

.wrap {
  position: fixed;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
}

.preview {
  pointer-events: auto;
  width: min(440px, calc(100vw - 32px));
  max-height: 150px;
  overflow-y: auto;
  background: rgba(15, 23, 42, 0.94);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 14px;
  padding: 10px 14px;
  box-shadow: 0 14px 36px rgba(2, 6, 23, 0.45);
  display: none;
  flex-direction: column;
  gap: 6px;
}

.preview.visible {
  display: flex;
}

.preview-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: #94a3b8;
}

.preview-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.mini-btn {
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(30, 41, 59, 0.9);
  color: #e2e8f0;
  font-size: 11px;
  font-weight: 500;
  border-radius: 6px;
  padding: 2px 8px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.mini-btn:hover {
  background: rgba(51, 65, 85, 0.95);
}

.mini-btn:focus-visible,
.mode-btn:focus-visible,
.icon-btn:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}

.preview-body {
  font-size: 13.5px;
  line-height: 1.45;
  color: #f8fafc;
  white-space: pre-wrap;
  word-break: break-word;
}

.preview-interim {
  color: #93c5fd;
  font-style: italic;
}

.pill {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 9px;
  height: 42px;
  padding: 0 10px 0 9px;
  border-radius: 9999px;
  background: rgba(15, 23, 42, 0.94);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border: 1px solid rgba(96, 165, 250, 0.35);
  box-shadow: 0 12px 32px rgba(2, 6, 23, 0.48), 0 0 0 1px rgba(59, 130, 246, 0.14);
  cursor: grab;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.pill.dragging {
  cursor: grabbing;
}

.pill.listening {
  border-color: rgba(96, 165, 250, 0.6);
  box-shadow: 0 12px 32px rgba(2, 6, 23, 0.5), 0 0 16px rgba(59, 130, 246, 0.28);
}

.pill.paused {
  border-color: rgba(148, 163, 184, 0.35);
}

.pill.error {
  border-color: rgba(248, 113, 113, 0.7);
  box-shadow: 0 12px 32px rgba(2, 6, 23, 0.5), 0 0 16px rgba(239, 68, 68, 0.25);
}

.grip {
  display: inline-flex;
  align-items: center;
  color: rgba(148, 163, 184, 0.55);
  flex-shrink: 0;
}

.pill:hover .grip {
  color: rgba(203, 213, 225, 0.85);
}

.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #38bdf8;
  flex-shrink: 0;
}

.pill.listening .dot {
  background: #ef4444;
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.25);
  animation: pulse 1.6s ease-in-out infinite;
}

.pill.connecting .dot,
.pill.reconnecting .dot {
  background: #f59e0b;
  animation: pulse 1s ease-in-out infinite;
}

.pill.finalizing .dot {
  background: #38bdf8;
  animation: pulse 0.8s ease-in-out infinite;
}

.pill.paused .dot {
  background: #94a3b8;
}

.pill.error .dot {
  background: #ef4444;
}

@keyframes pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.86); }
}

@media (prefers-reduced-motion: reduce) {
  .pill.listening .dot,
  .pill.connecting .dot,
  .pill.reconnecting .dot,
  .pill.finalizing .dot {
    animation: none;
  }
  .bar {
    transition: none;
  }
}

.bars {
  display: inline-flex;
  align-items: center;
  gap: 2.5px;
  height: 18px;
}

.bar {
  width: 3px;
  height: 4px;
  border-radius: 99px;
  background: linear-gradient(180deg, #60a5fa 0%, #38bdf8 100%);
  transition: height 0.08s ease;
}

.status-label {
  font-size: 12.5px;
  font-weight: 500;
  color: #e2e8f0;
  max-width: 210px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mode-btn {
  border: 1px solid rgba(96, 165, 250, 0.35);
  background: rgba(37, 99, 235, 0.22);
  color: #bfdbfe;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  border-radius: 9999px;
  padding: 3px 9px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.mode-btn:hover {
  background: rgba(37, 99, 235, 0.38);
  color: #ffffff;
}

.mode-btn.verbatim {
  border-color: rgba(148, 163, 184, 0.35);
  background: rgba(51, 65, 85, 0.45);
  color: #cbd5e1;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: none;
  background: rgba(51, 65, 85, 0.55);
  color: #e2e8f0;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.icon-btn:hover {
  background: rgba(71, 85, 105, 0.85);
  color: #ffffff;
}

.icon-btn.stop {
  background: rgba(239, 68, 68, 0.22);
  color: #fca5a5;
}

.icon-btn.stop:hover {
  background: rgba(239, 68, 68, 0.44);
  color: #ffffff;
}
`;

/**
 * Isolated Closed Shadow DOM Floating Status Pill.
 * Stays completely absent from the DOM while idle and mounts lazily only
 * during active dictation (or brief error display).
 */
export class DictationHud {
  private readonly callbacks: HudCallbacks;
  private host: HTMLDivElement | null = null;
  private wrapEl: HTMLDivElement | null = null;
  private pillEl: HTMLDivElement | null = null;
  private statusEl: HTMLSpanElement | null = null;
  private modeBtn: HTMLButtonElement | null = null;
  private pauseBtn: HTMLButtonElement | null = null;
  private barEls: HTMLSpanElement[] = [];

  private previewEl: HTMLDivElement | null = null;
  private previewNoticeEl: HTMLSpanElement | null = null;
  private previewFinalEl: HTMLSpanElement | null = null;
  private previewInterimEl: HTMLSpanElement | null = null;
  private copyBtn: HTMLButtonElement | null = null;

  private currentMode: TranscriptionMode = 'SMART';
  private position: HudPosition | null = null;
  private latestPreviewText = '';
  private errorDismissTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
  }

  private ensureMounted(): void {
    if (this.host && this.host.isConnected) return;

    const host = document.createElement('div');
    host.setAttribute('data-voice-dictation-hud', '1');
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = HUD_STYLES;
    shadow.appendChild(style);

    const wrap = document.createElement('div');
    wrap.className = 'wrap';

    // Preview drawer (auto-shown for Google Docs / fallback editors / clipboard mode)
    const preview = document.createElement('div');
    preview.className = 'preview';
    preview.setAttribute('role', 'region');
    preview.setAttribute('aria-label', 'Live dictation preview');

    const previewHeader = document.createElement('div');
    previewHeader.className = 'preview-header';

    const previewNotice = document.createElement('span');
    previewNotice.textContent = 'Live preview';

    const previewActions = document.createElement('div');
    previewActions.className = 'preview-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'mini-btn';
    copyBtn.setAttribute('aria-label', 'Copy transcript to clipboard');
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('mousedown', (e) => e.preventDefault());
    copyBtn.addEventListener('click', () => {
      const toCopy = this.latestPreviewText.trim();
      if (!toCopy) return;
      void navigator.clipboard?.writeText(toCopy).then(() => {
        copyBtn.textContent = 'Copied';
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
        }, 1400);
      });
    });
    previewActions.appendChild(copyBtn);

    previewHeader.appendChild(previewNotice);
    previewHeader.appendChild(previewActions);

    const previewBody = document.createElement('div');
    previewBody.className = 'preview-body';
    const previewFinal = document.createElement('span');
    const previewInterim = document.createElement('span');
    previewInterim.className = 'preview-interim';
    previewBody.appendChild(previewFinal);
    previewBody.appendChild(previewInterim);

    preview.appendChild(previewHeader);
    preview.appendChild(previewBody);

    // Compact status pill
    const pill = document.createElement('div');
    pill.className = 'pill connecting';
    pill.title = 'Drag to move – double-click to re-center';

    const grip = document.createElement('span');
    grip.className = 'grip';
    grip.innerHTML = SVG_GRIP;

    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.setAttribute('aria-hidden', 'true');

    const bars = document.createElement('span');
    bars.className = 'bars';
    bars.setAttribute('aria-hidden', 'true');
    this.barEls = [];
    for (let i = 0; i < 5; i++) {
      const bar = document.createElement('span');
      bar.className = 'bar';
      bars.appendChild(bar);
      this.barEls.push(bar);
    }

    const statusLabel = document.createElement('span');
    statusLabel.className = 'status-label';
    statusLabel.setAttribute('role', 'status');
    statusLabel.setAttribute('aria-live', 'polite');
    statusLabel.textContent = 'Connecting...';

    const modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'mode-btn';
    modeBtn.title = 'Switch Smart / Verbatim mode';
    modeBtn.setAttribute('aria-label', 'Switch transcription mode');
    modeBtn.textContent = 'Smart';
    modeBtn.addEventListener('mousedown', (e) => e.preventDefault());
    modeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const next: TranscriptionMode = this.currentMode === 'SMART' ? 'VERBATIM' : 'SMART';
      this.callbacks.onToggleMode(next);
    });

    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'icon-btn';
    pauseBtn.title = 'Pause dictation';
    pauseBtn.setAttribute('aria-label', 'Pause dictation');
    pauseBtn.innerHTML = SVG_PAUSE;
    pauseBtn.addEventListener('mousedown', (e) => e.preventDefault());
    pauseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onTogglePause();
    });

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'icon-btn stop';
    stopBtn.title = 'Stop dictation';
    stopBtn.setAttribute('aria-label', 'Stop dictation');
    stopBtn.innerHTML = SVG_STOP;
    stopBtn.addEventListener('mousedown', (e) => e.preventDefault());
    stopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onStop();
    });

    pill.append(grip, dot, bars, statusLabel, modeBtn, pauseBtn, stopBtn);

    this.attachDragHandlers(pill, wrap);

    wrap.append(preview, pill);
    shadow.appendChild(wrap);
    (document.body ?? document.documentElement).appendChild(host);

    this.host = host;
    this.wrapEl = wrap;
    this.pillEl = pill;
    this.statusEl = statusLabel;
    this.modeBtn = modeBtn;
    this.pauseBtn = pauseBtn;
    this.previewEl = preview;
    this.previewNoticeEl = previewNotice;
    this.previewFinalEl = previewFinal;
    this.previewInterimEl = previewInterim;
    this.copyBtn = copyBtn;

    this.applyPosition();
  }

  private attachDragHandlers(pill: HTMLDivElement, wrap: HTMLDivElement): void {
    let dragging = false;
    let moved = false;
    let offsetX = 0;
    let offsetY = 0;

    pill.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      this.position = null;
      this.applyPosition();
      this.callbacks.onPositionChanged(null);
    });

    pill.addEventListener('mousedown', (e) => {
      // Never steal focus from the user's active text box!
      e.preventDefault();
      if ((e.target as HTMLElement).closest('button')) return;

      dragging = true;
      moved = false;
      pill.classList.add('dragging');
      const rect = wrap.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;

      const onMove = (moveEvent: MouseEvent) => {
        if (!dragging) return;
        moved = true;
        const maxX = Math.max(8, window.innerWidth - rect.width - 8);
        const maxY = Math.max(8, window.innerHeight - rect.height - 8);
        const x = Math.max(8, Math.min(moveEvent.clientX - offsetX, maxX));
        const y = Math.max(8, Math.min(moveEvent.clientY - offsetY, maxY));
        this.position = { x, y };
        this.applyPosition();
      };

      const onUp = () => {
        if (!dragging) return;
        dragging = false;
        pill.classList.remove('dragging');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (moved && this.position) {
          this.callbacks.onPositionChanged(this.position);
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  private applyPosition(): void {
    if (!this.wrapEl) return;
    if (this.position) {
      const clampedX = Math.max(8, Math.min(this.position.x, window.innerWidth - 260));
      const clampedY = Math.max(8, Math.min(this.position.y, window.innerHeight - 56));
      this.wrapEl.style.left = `${clampedX}px`;
      this.wrapEl.style.top = `${clampedY}px`;
      this.wrapEl.style.bottom = 'auto';
      this.wrapEl.style.transform = 'none';
    } else {
      this.wrapEl.style.left = '50%';
      this.wrapEl.style.top = 'auto';
      this.wrapEl.style.bottom = '24px';
      this.wrapEl.style.transform = 'translateX(-50%)';
    }
  }

  setPosition(position: HudPosition | null): void {
    this.position = position;
    this.applyPosition();
  }

  updateState(snapshot: SessionSnapshot): void {
    if (this.errorDismissTimer) {
      clearTimeout(this.errorDismissTimer);
      this.errorDismissTimer = null;
    }

    if (snapshot.status === 'idle') {
      this.unmount();
      return;
    }

    this.ensureMounted();
    if (!this.pillEl || !this.statusEl || !this.modeBtn || !this.pauseBtn) return;

    this.currentMode = snapshot.mode;
    this.pillEl.className = `pill ${snapshot.status}`;
    this.modeBtn.textContent = snapshot.mode === 'SMART' ? 'Smart' : 'Verbatim';
    this.modeBtn.className =
      snapshot.mode === 'SMART' ? 'mode-btn' : 'mode-btn verbatim';

    switch (snapshot.status) {
      case 'connecting':
        this.statusEl.textContent = 'Connecting...';
        this.pauseBtn.innerHTML = SVG_PAUSE;
        this.pauseBtn.title = 'Pause dictation';
        this.pauseBtn.setAttribute('aria-label', 'Pause dictation');
        break;
      case 'reconnecting':
        this.statusEl.textContent = 'Reconnecting...';
        this.pauseBtn.innerHTML = SVG_PAUSE;
        this.pauseBtn.title = 'Pause dictation';
        this.pauseBtn.setAttribute('aria-label', 'Pause dictation');
        break;
      case 'listening':
        this.statusEl.textContent = 'Listening';
        this.pauseBtn.innerHTML = SVG_PAUSE;
        this.pauseBtn.title = 'Pause dictation';
        this.pauseBtn.setAttribute('aria-label', 'Pause dictation');
        break;
      case 'finalizing':
        this.statusEl.textContent = 'Finalizing...';
        this.pauseBtn.innerHTML = SVG_PAUSE;
        this.updateAudioLevel(0);
        break;
      case 'paused':
        this.statusEl.textContent = 'Paused';
        this.pauseBtn.innerHTML = SVG_PLAY;
        this.pauseBtn.title = 'Resume dictation';
        this.pauseBtn.setAttribute('aria-label', 'Resume dictation');
        this.updateAudioLevel(0);
        break;
      case 'error':
        this.statusEl.textContent = snapshot.errorMessage || 'Dictation error';
        this.updateAudioLevel(0);
        if (snapshot.errorCode === 'NO_API_KEY' || snapshot.errorCode === 'INVALID_API_KEY') {
          this.statusEl.style.cursor = 'pointer';
          this.statusEl.onclick = () => this.callbacks.onOpenOptions();
        }
        this.errorDismissTimer = setTimeout(() => {
          this.unmount();
        }, 6000);
        break;
    }
  }

  updateAudioLevel(rms: number): void {
    if (this.barEls.length === 0) return;
    const clamped = Math.min(1, Math.max(0, rms * 10));
    const weights = [0.55, 0.85, 1.0, 0.8, 0.5];
    for (let i = 0; i < this.barEls.length; i++) {
      const bar = this.barEls[i];
      if (!bar) continue;
      const weight = weights[i] ?? 0.7;
      const px = Math.round(4 + clamped * 14 * weight);
      bar.style.height = `${px}px`;
    }
  }

  updatePreview(
    strategy: InsertionStrategy,
    finalText: string,
    interimText: string,
    notice?: string
  ): void {
    if (!this.previewEl || !this.previewFinalEl || !this.previewInterimEl || !this.previewNoticeEl) {
      return;
    }

    const shouldShow =
      strategy !== 'inline' &&
      (finalText.length > 0 || interimText.length > 0 || Boolean(notice));

    if (!shouldShow) {
      this.previewEl.classList.remove('visible');
      return;
    }

    this.previewEl.classList.add('visible');
    this.previewNoticeEl.textContent =
      notice ??
      (strategy === 'clipboard-fallback'
        ? 'No text box focused – click Copy'
        : 'Live preview');

    const spacer = finalText && interimText && !/\s$/.test(finalText) ? ' ' : '';
    this.previewFinalEl.textContent = finalText;
    this.previewInterimEl.textContent = interimText ? `${spacer}${interimText}` : '';
    this.latestPreviewText = `${finalText}${interimText ? `${spacer}${interimText}` : ''}`;

    if (this.copyBtn) {
      this.copyBtn.style.display = this.latestPreviewText.trim() ? 'inline-block' : 'none';
    }
    this.previewEl.scrollTop = this.previewEl.scrollHeight;
  }

  clearPreview(): void {
    this.latestPreviewText = '';
    if (this.previewFinalEl) this.previewFinalEl.textContent = '';
    if (this.previewInterimEl) this.previewInterimEl.textContent = '';
    this.previewEl?.classList.remove('visible');
  }

  unmount(): void {
    if (this.errorDismissTimer) {
      clearTimeout(this.errorDismissTimer);
      this.errorDismissTimer = null;
    }
    if (this.host) {
      this.host.remove();
      this.host = null;
    }
    this.wrapEl = null;
    this.pillEl = null;
    this.statusEl = null;
    this.modeBtn = null;
    this.pauseBtn = null;
    this.barEls = [];
    this.previewEl = null;
    this.previewNoticeEl = null;
    this.previewFinalEl = null;
    this.previewInterimEl = null;
    this.copyBtn = null;
  }
}
