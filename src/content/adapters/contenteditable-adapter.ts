import {
  applyVerbatimSpokenFormatting,
  computeTextPatch,
  extractAppendDelta,
  formatWithLeadingSpace,
} from '../../shared/spoken-commands';
import type { InsertionStrategy, TranscriptionMode } from '../../shared/types';
import type { AdapterUpdateResult, EditorAdapter } from './types';

function getCharBeforeSelection(el: HTMLElement): string {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return '';
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer)) return '';

  if (range.startContainer.nodeType === Node.TEXT_NODE) {
    const text = range.startContainer.textContent ?? '';
    if (range.startOffset > 0) {
      return text.charAt(range.startOffset - 1);
    }
  }

  // Fallback: inspect text preceding caret within the editable element
  try {
    const preRange = document.createRange();
    preRange.selectNodeContents(el);
    preRange.setEnd(range.startContainer, range.startOffset);
    const before = preRange.toString();
    return before.length > 0 ? before.charAt(before.length - 1) : '';
  } catch {
    return '';
  }
}

function getTextBeforeSelection(el: HTMLElement, maxChars: number): string {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return '';
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer)) return '';

  try {
    const preRange = document.createRange();
    preRange.selectNodeContents(el);
    preRange.setEnd(range.startContainer, range.startOffset);
    const full = preRange.toString();
    return full.slice(Math.max(0, full.length - maxChars));
  } catch {
    return '';
  }
}

/**
 * Selects `deleteCount` characters immediately preceding the current caret
 * and replaces them via `execCommand('insertText')`, which fires native
 * `beforeinput`/`input` events respected by ProseMirror, Lexical, Quill,
 * TipTap, Gmail, Notion, and Slack.
 */
function replaceBackwardChars(
  el: HTMLElement,
  deleteCount: number,
  insertText: string
): boolean {
  el.focus();
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;

  if (deleteCount > 0) {
    const range = sel.getRangeAt(0);
    // Fast path: caret is inside a single text node with enough characters
    if (
      range.collapsed &&
      range.startContainer.nodeType === Node.TEXT_NODE &&
      range.startOffset >= deleteCount
    ) {
      const replaceRange = document.createRange();
      replaceRange.setStart(range.startContainer, range.startOffset - deleteCount);
      replaceRange.setEnd(range.startContainer, range.startOffset);
      sel.removeAllRanges();
      sel.addRange(replaceRange);
    } else if (typeof sel.modify === 'function') {
      sel.collapseToEnd();
      for (let i = 0; i < deleteCount; i++) {
        sel.modify('extend', 'backward', 'character');
      }
    } else {
      return false;
    }
  }

  if (insertText === '' && deleteCount > 0) {
    return document.execCommand('delete', false);
  }

  const inserted = document.execCommand('insertText', false, insertText);
  if (inserted) return true;

  // Fallback for environments where execCommand is unavailable
  const fallbackSel = window.getSelection();
  if (!fallbackSel || fallbackSel.rangeCount === 0) return false;
  const r = fallbackSel.getRangeAt(0);
  r.deleteContents();
  const textNode = document.createTextNode(insertText);
  r.insertNode(textNode);
  r.setStartAfter(textNode);
  r.collapse(true);
  fallbackSel.removeAllRanges();
  fallbackSel.addRange(r);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/**
 * Layered adapter for `contenteditable` surfaces (Gmail, Notion, Slack,
 * ProseMirror, TipTap, Lexical, Slate, etc.).
 * Uses inline live interim insertion by default and automatically promotes
 * to Floating Preview mode if a virtualized editor rejects live backward
 * range replacement.
 */
export class ContentEditableAdapter implements EditorAdapter {
  strategy: InsertionStrategy;

  private readonly el: HTMLElement;
  private committedText = '';
  private interimText = '';
  private lastInsertedChar = '';

  constructor(el: HTMLElement, preferInline = true) {
    this.el = el;
    this.strategy = preferInline ? 'inline' : 'floating-preview';
  }

  resetSession(): void {
    this.committedText = '';
    this.interimText = '';
    this.lastInsertedChar = '';
  }

  private promoteToFloatingPreview(): void {
    this.strategy = 'floating-preview';
    this.interimText = '';
  }

  private verifyInsertedTail(expectedText: string): boolean {
    if (!expectedText) return true;
    const sampleLen = Math.min(expectedText.length, 24);
    const expectedTail = expectedText.slice(-sampleLen).replace(/\s+/g, ' ').trim();
    if (!expectedTail) return true;
    const actualTail = getTextBeforeSelection(this.el, sampleLen + 6)
      .replace(/\s+/g, ' ')
      .trim();
    return actualTail.endsWith(expectedTail);
  }

  applyInterim(text: string, _mode: TranscriptionMode): AdapterUpdateResult {
    if (this.strategy !== 'inline') {
      return {
        strategy: 'floating-preview',
        previewFinal: this.committedText,
        previewInterim: text,
      };
    }

    const prevInterim = this.interimText;
    const charBefore =
      prevInterim.length > 0
        ? this.committedText.slice(-1) || getCharBeforeSelection(this.el)
        : getCharBeforeSelection(this.el);
    const nextInterim = formatWithLeadingSpace(charBefore, text);

    const ok = replaceBackwardChars(this.el, prevInterim.length, nextInterim);
    if (!ok || !this.verifyInsertedTail(nextInterim)) {
      // Remove any half-applied interim if possible and fall back cleanly
      this.promoteToFloatingPreview();
      return {
        strategy: 'floating-preview',
        previewFinal: this.committedText,
        previewInterim: text,
        notice: 'Switched to Floating Preview for this editor',
      };
    }

    this.interimText = nextInterim;
    return { strategy: 'inline' };
  }

  applyFinal(
    text: string,
    mode: TranscriptionMode,
    spokenFormattingInVerbatim: boolean
  ): AdapterUpdateResult {
    if (this.strategy === 'floating-preview') {
      return this.applyFinalFloatingPreview(text, mode, spokenFormattingInVerbatim);
    }

    if (mode === 'SMART') {
      const currentFull = this.committedText + this.interimText;
      const charBeforeAnchor =
        currentFull.length === 0 ? getCharBeforeSelection(this.el) : '';
      const targetFull =
        currentFull.length === 0
          ? formatWithLeadingSpace(charBeforeAnchor, text)
          : text;

      // Check if we can cleanly replace just the trailing divergence
      const patch = computeTextPatch(currentFull, targetFull);
      const deleteFromEnd = currentFull.length - patch.start;
      const insertTail = targetFull.slice(patch.start);

      const ok = replaceBackwardChars(this.el, deleteFromEnd, insertTail);
      if (!ok) {
        this.promoteToFloatingPreview();
        return this.applyFinalFloatingPreview(text, mode, spokenFormattingInVerbatim);
      }

      this.committedText = targetFull;
      this.interimText = '';
      this.lastInsertedChar = targetFull.slice(-1);
      return {
        strategy: 'inline',
        previewFinal: this.committedText,
        previewInterim: '',
      };
    }

    // VERBATIM mode
    const processed = spokenFormattingInVerbatim
      ? applyVerbatimSpokenFormatting(text)
      : text;
    const charBefore =
      this.interimText.length > 0
        ? this.lastInsertedChar || getCharBeforeSelection(this.el)
        : getCharBeforeSelection(this.el);
    const formatted = formatWithLeadingSpace(charBefore, processed);

    const ok = replaceBackwardChars(this.el, this.interimText.length, formatted);
    if (!ok) {
      this.promoteToFloatingPreview();
      return this.applyFinalFloatingPreview(text, mode, spokenFormattingInVerbatim);
    }

    this.interimText = '';
    this.committedText += formatted;
    this.lastInsertedChar = formatted.slice(-1);
    return {
      strategy: 'inline',
      previewFinal: this.committedText,
      previewInterim: '',
    };
  }

  private applyFinalFloatingPreview(
    text: string,
    mode: TranscriptionMode,
    spokenFormattingInVerbatim: boolean
  ): AdapterUpdateResult {
    let delta: string;
    if (mode === 'SMART') {
      delta = extractAppendDelta(this.committedText, text);
      this.committedText = text;
    } else {
      delta = spokenFormattingInVerbatim
        ? applyVerbatimSpokenFormatting(text)
        : text;
      this.committedText += delta;
    }

    if (delta) {
      const charBefore = this.lastInsertedChar || getCharBeforeSelection(this.el);
      const formatted = formatWithLeadingSpace(charBefore, delta);
      replaceBackwardChars(this.el, 0, formatted);
      this.lastInsertedChar = formatted.slice(-1);
    }

    return {
      strategy: 'floating-preview',
      previewFinal: this.committedText,
      previewInterim: '',
    };
  }
}
