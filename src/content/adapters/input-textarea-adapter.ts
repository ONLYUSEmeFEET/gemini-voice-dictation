import {
  applyVerbatimSpokenFormatting,
  computeTextPatch,
  formatWithLeadingSpace,
} from '../../shared/spoken-commands';
import type { InsertionStrategy, TranscriptionMode } from '../../shared/types';
import type { AdapterUpdateResult, EditorAdapter } from './types';

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
}

function dispatchInputEvents(
  el: HTMLInputElement | HTMLTextAreaElement,
  data: string | null,
  isFinal: boolean
): void {
  try {
    el.dispatchEvent(
      new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: isFinal ? 'insertText' : 'insertCompositionText',
        data,
      })
    );
  } catch {
    // Ignore environments without InputEvent constructor
  }

  try {
    el.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        inputType: isFinal ? 'insertText' : 'insertCompositionText',
        data,
      })
    );
  } catch {
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  if (isFinal) {
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

/**
 * Inline live-insertion adapter for `<input>` and `<textarea>` elements,
 * compatible with React, Vue, Angular, and Svelte controlled inputs.
 */
export class InputTextareaAdapter implements EditorAdapter {
  readonly strategy: InsertionStrategy;

  private readonly el: HTMLInputElement | HTMLTextAreaElement;
  private anchorStart: number;
  private committedEnd: number;
  private liveEnd: number;
  private committedText = '';
  private lastWrittenValue: string;
  private initialized = false;

  constructor(
    el: HTMLInputElement | HTMLTextAreaElement,
    preferInline = true
  ) {
    this.el = el;
    this.strategy = preferInline ? 'inline' : 'floating-preview';
    const caret = el.selectionStart ?? el.value.length;
    this.anchorStart = caret;
    this.committedEnd = caret;
    this.liveEnd = caret;
    this.lastWrittenValue = el.value;
  }

  resetSession(): void {
    const caret = this.el.selectionEnd ?? this.el.value.length;
    this.anchorStart = caret;
    this.committedEnd = caret;
    this.liveEnd = caret;
    this.committedText = '';
    this.lastWrittenValue = this.el.value;
    this.initialized = false;
  }

  private syncAnchorIfExternallyEdited(): void {
    if (!this.initialized) {
      const start = this.el.selectionStart ?? this.el.value.length;
      const end = this.el.selectionEnd ?? start;
      // If user has selected text before dictating, replace that selection on first insert
      this.anchorStart = start;
      this.committedEnd = start;
      this.liveEnd = end;
      this.committedText = '';
      this.lastWrittenValue = this.el.value;
      this.initialized = true;
      return;
    }

    if (this.el.value !== this.lastWrittenValue) {
      // User typed or edited manually during the session – checkpoint cleanly at current caret
      const caret = this.el.selectionStart ?? this.el.value.length;
      this.anchorStart = caret;
      this.committedEnd = caret;
      this.liveEnd = this.el.selectionEnd ?? caret;
      this.committedText = '';
      this.lastWrittenValue = this.el.value;
    }
  }

  private replaceRange(
    start: number,
    end: number,
    replacement: string,
    isFinal: boolean
  ): void {
    const currentVal = this.el.value;
    const safeStart = Math.max(0, Math.min(start, currentVal.length));
    const safeEnd = Math.max(safeStart, Math.min(end, currentVal.length));
    const nextVal = currentVal.slice(0, safeStart) + replacement + currentVal.slice(safeEnd);

    setNativeValue(this.el, nextVal);
    const nextCaret = safeStart + replacement.length;
    try {
      this.el.setSelectionRange(nextCaret, nextCaret);
    } catch {
      // Some input types (e.g. email in older engines) disallow setSelectionRange
    }
    this.lastWrittenValue = this.el.value;
    dispatchInputEvents(this.el, replacement, isFinal);
  }

  applyInterim(text: string, _mode: TranscriptionMode): AdapterUpdateResult {
    if (this.strategy !== 'inline') {
      return {
        strategy: 'floating-preview',
        previewFinal: this.committedText,
        previewInterim: text,
      };
    }

    this.syncAnchorIfExternallyEdited();

    const charBefore =
      this.committedEnd > 0 ? this.el.value.charAt(this.committedEnd - 1) : '';
    const formatted = formatWithLeadingSpace(charBefore, text);

    this.replaceRange(this.committedEnd, this.liveEnd, formatted, false);
    this.liveEnd = this.committedEnd + formatted.length;

    return { strategy: 'inline' };
  }

  applyFinal(
    text: string,
    mode: TranscriptionMode,
    spokenFormattingInVerbatim: boolean
  ): AdapterUpdateResult {
    this.syncAnchorIfExternallyEdited();

    if (mode === 'SMART') {
      const charBeforeAnchor =
        this.anchorStart > 0 ? this.el.value.charAt(this.anchorStart - 1) : '';
      const targetFull = formatWithLeadingSpace(charBeforeAnchor, text);
      const currentSpan = this.el.value.slice(this.anchorStart, this.liveEnd);
      const patch = computeTextPatch(currentSpan, targetFull);

      if (patch.deleteCount > 0 || patch.insertText.length > 0) {
        this.replaceRange(
          this.anchorStart + patch.start,
          this.anchorStart + patch.start + patch.deleteCount,
          patch.insertText,
          true
        );
      } else if (this.liveEnd !== this.anchorStart + targetFull.length) {
        this.replaceRange(this.anchorStart, this.liveEnd, targetFull, true);
      }

      this.committedText = targetFull;
      this.committedEnd = this.anchorStart + targetFull.length;
      this.liveEnd = this.committedEnd;

      return {
        strategy: this.strategy,
        previewFinal: this.committedText,
        previewInterim: '',
      };
    }

    // VERBATIM mode: finalized text is a per-segment delta
    const processed = spokenFormattingInVerbatim
      ? applyVerbatimSpokenFormatting(text)
      : text;
    const charBefore =
      this.committedEnd > 0 ? this.el.value.charAt(this.committedEnd - 1) : '';
    const formatted = formatWithLeadingSpace(charBefore, processed);

    this.replaceRange(this.committedEnd, this.liveEnd, formatted, true);
    this.committedEnd += formatted.length;
    this.liveEnd = this.committedEnd;
    this.anchorStart = this.committedEnd;
    this.committedText += formatted;

    return {
      strategy: this.strategy,
      previewFinal: this.committedText,
      previewInterim: '',
    };
  }
}
