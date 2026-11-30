import {
  applyVerbatimSpokenFormatting,
  extractAppendDelta,
  formatWithLeadingSpace,
} from '../../shared/spoken-commands';
import type { InsertionStrategy, TranscriptionMode } from '../../shared/types';
import type { AdapterUpdateResult, EditorAdapter } from './types';

function dispatchPasteToDocsIframe(
  iframe: HTMLIFrameElement,
  text: string
): boolean {
  try {
    const iframeDoc = iframe.contentDocument;
    if (!iframeDoc) return false;

    const editable =
      iframeDoc.querySelector<HTMLElement>('[contenteditable="true"]') ??
      iframeDoc.body;
    if (!editable) return false;

    editable.focus();

    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', text);

    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dataTransfer,
    });

    editable.dispatchEvent(pasteEvent);

    // Also attempt execCommand('insertText') if paste event wasn't cancelled
    if (!pasteEvent.defaultPrevented && typeof iframeDoc.execCommand === 'function') {
      iframeDoc.execCommand('insertText', false, text);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Dedicated adapter for Google Docs (`docs.google.com/document/*`).
 * Always uses Floating Preview for live interim streaming and commits
 * finalized phrases into Docs' hidden `.docs-texteventtarget-iframe`
 * via synthetic paste events, with automatic clipboard fallback.
 */
export class GoogleDocsAdapter implements EditorAdapter {
  readonly strategy: InsertionStrategy = 'floating-preview';

  private readonly iframe: HTMLIFrameElement;
  private committedCumulative = '';
  private lastInsertedChar = '';

  constructor(iframe: HTMLIFrameElement) {
    this.iframe = iframe;
  }

  resetSession(): void {
    this.committedCumulative = '';
    this.lastInsertedChar = '';
  }

  applyInterim(text: string, _mode: TranscriptionMode): AdapterUpdateResult {
    return {
      strategy: 'floating-preview',
      previewFinal: this.committedCumulative,
      previewInterim: text,
    };
  }

  applyFinal(
    text: string,
    mode: TranscriptionMode,
    spokenFormattingInVerbatim: boolean
  ): AdapterUpdateResult {
    let delta: string;
    if (mode === 'SMART') {
      delta = extractAppendDelta(this.committedCumulative, text);
      this.committedCumulative = text;
    } else {
      delta = spokenFormattingInVerbatim
        ? applyVerbatimSpokenFormatting(text)
        : text;
      this.committedCumulative = this.committedCumulative
        ? `${this.committedCumulative}${formatWithLeadingSpace(this.lastInsertedChar, delta)}`
        : delta;
    }

    if (!delta) {
      return {
        strategy: 'floating-preview',
        previewFinal: this.committedCumulative,
        previewInterim: '',
      };
    }

    const payload = formatWithLeadingSpace(this.lastInsertedChar, delta);
    const inserted = dispatchPasteToDocsIframe(this.iframe, payload);
    this.lastInsertedChar = payload.slice(-1);

    if (!inserted) {
      void navigator.clipboard?.writeText(payload).catch(() => {});
      return {
        strategy: 'floating-preview',
        previewFinal: this.committedCumulative,
        previewInterim: '',
        notice: 'Copied to clipboard – press Ctrl+V in Google Docs',
      };
    }

    return {
      strategy: 'floating-preview',
      previewFinal: this.committedCumulative,
      previewInterim: '',
    };
  }
}
