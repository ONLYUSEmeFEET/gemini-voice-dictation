import {
  applyVerbatimSpokenFormatting,
  formatWithLeadingSpace,
} from '../../shared/spoken-commands';
import type { InsertionStrategy, TranscriptionMode } from '../../shared/types';
import type { AdapterUpdateResult, EditorAdapter } from './types';

/**
 * Fallback adapter when no editable target is focused (e.g. PDF viewers,
 * read-only pages, Figma, or cross-origin sandboxed canvases).
 * Streams live and finalized text into the Shadow DOM HUD with one-click Copy.
 */
export class ClipboardFallbackAdapter implements EditorAdapter {
  readonly strategy: InsertionStrategy = 'clipboard-fallback';

  private committedText = '';

  resetSession(): void {
    this.committedText = '';
  }

  getCommittedText(): string {
    return this.committedText;
  }

  applyInterim(text: string, _mode: TranscriptionMode): AdapterUpdateResult {
    return {
      strategy: 'clipboard-fallback',
      previewFinal: this.committedText,
      previewInterim: text,
      notice: 'No text box focused – click Copy to paste anywhere',
    };
  }

  applyFinal(
    text: string,
    mode: TranscriptionMode,
    spokenFormattingInVerbatim: boolean
  ): AdapterUpdateResult {
    if (mode === 'SMART') {
      this.committedText = text;
    } else {
      const processed = spokenFormattingInVerbatim
        ? applyVerbatimSpokenFormatting(text)
        : text;
      const charBefore = this.committedText.slice(-1);
      this.committedText += formatWithLeadingSpace(charBefore, processed);
    }

    return {
      strategy: 'clipboard-fallback',
      previewFinal: this.committedText,
      previewInterim: '',
      notice: 'No text box focused – click Copy to paste anywhere',
    };
  }
}
