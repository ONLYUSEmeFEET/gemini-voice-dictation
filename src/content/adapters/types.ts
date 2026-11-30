import type { InsertionStrategy, TranscriptionMode } from '../../shared/types';

export interface AdapterUpdateResult {
  strategy: InsertionStrategy;
  previewFinal?: string;
  previewInterim?: string;
  notice?: string;
}

export interface EditorAdapter {
  readonly strategy: InsertionStrategy;
  applyInterim(text: string, mode: TranscriptionMode): AdapterUpdateResult;
  applyFinal(
    text: string,
    mode: TranscriptionMode,
    spokenFormattingInVerbatim: boolean
  ): AdapterUpdateResult;
  resetSession(): void;
}
