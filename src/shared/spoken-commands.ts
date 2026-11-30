export interface TextPatch {
  /** Start index (relative to the start of `previous`) where the change begins */
  start: number;
  /** Number of characters to delete from `previous` starting at `start` */
  deleteCount: number;
  /** New characters to insert at `start` */
  insertText: string;
}

/**
 * Computes the minimal single-contiguous replacement patch transforming `previous` into `next`.
 * Used for inline SMART mode cumulative updates and live interim updates so we only touch
 * the minimal changed range rather than rewriting untouched prefixes/suffixes.
 */
export function computeTextPatch(previous: string, next: string): TextPatch {
  if (previous === next) {
    return { start: previous.length, deleteCount: 0, insertText: '' };
  }

  let prefixLen = 0;
  const minLen = Math.min(previous.length, next.length);
  while (prefixLen < minLen && previous.charCodeAt(prefixLen) === next.charCodeAt(prefixLen)) {
    prefixLen++;
  }

  let prevEnd = previous.length;
  let nextEnd = next.length;
  while (
    prevEnd > prefixLen &&
    nextEnd > prefixLen &&
    previous.charCodeAt(prevEnd - 1) === next.charCodeAt(nextEnd - 1)
  ) {
    prevEnd--;
    nextEnd--;
  }

  return {
    start: prefixLen,
    deleteCount: prevEnd - prefixLen,
    insertText: next.slice(prefixLen, nextEnd),
  };
}

/**
 * Extracts only the newly appended suffix when a cumulative transcript extends an earlier
 * committed snapshot. Used by append-only surfaces (such as Google Docs synthetic paste)
 * where backward deletion across canvas nodes is unsafe.
 */
export function extractAppendDelta(previousCommitted: string, nextCumulative: string): string {
  if (!nextCumulative) return '';
  if (!previousCommitted) return nextCumulative;

  if (nextCumulative.startsWith(previousCommitted)) {
    return nextCumulative.slice(previousCommitted.length);
  }

  // Find longest common prefix; if the model only tweaked trailing punctuation on the
  // boundary (e.g. '.' -> ',' or space), advance past the shared prefix cleanly.
  const patch = computeTextPatch(previousCommitted, nextCumulative);
  if (patch.deleteCount === 0) {
    return patch.insertText;
  }

  // If SMART mode heavily rewrote earlier text in an append-only editor, prefer inserting
  // only the new words after the common prefix if the rewrite is small (punctuation),
  // otherwise return the new suffix from the divergence point with a leading space.
  if (patch.deleteCount <= 3 && patch.start >= previousCommitted.length - 3) {
    const trimmedInsert = patch.insertText.replace(/^[.,;:!?]+\s*/, '');
    return trimmedInsert;
  }

  return patch.insertText;
}

/**
 * Applies basic spoken formatting commands ("new paragraph", "new line") for VERBATIM mode.
 * SMART mode handles structured formatting natively via Gemini.
 */
export function applyVerbatimSpokenFormatting(text: string): string {
  if (!text) return text;

  let out = text;

  // Replace standalone spoken "new paragraph" (case-insensitive, optional surrounding punctuation)
  out = out.replace(/(?:^|\s)[,.]?\s*\bnew paragraph\b[.,]?(?=\s|$)/gi, '\n\n');
  // Replace standalone spoken "new line"
  out = out.replace(/(?:^|\s)[,.]?\s*\bnew line\b[.,]?(?=\s|$)/gi, '\n');

  // Clean accidental spaces immediately after newlines while preserving intentional indentation
  out = out.replace(/\n[ \t]+/g, '\n');

  return out;
}

/**
 * Determines whether a single space should be prepended before inserting `incoming`
 * immediately after `charBeforeCaret` so consecutive utterances don't glue together.
 */
export function needsLeadingSpace(charBeforeCaret: string, incoming: string): boolean {
  if (!charBeforeCaret || !incoming) return false;
  if (/^\s/.test(incoming)) return false;
  if (/^[,.;:!?)\]}]/.test(incoming)) return false;
  if (/\s/.test(charBeforeCaret)) return false;
  if (/[([{"'/-]/.test(charBeforeCaret)) return false;
  return true;
}

/**
 * Normalizes a segment before insertion, prepending a space if appropriate.
 */
export function formatWithLeadingSpace(charBeforeCaret: string, incoming: string): string {
  if (!incoming) return '';
  return needsLeadingSpace(charBeforeCaret, incoming) ? ` ${incoming}` : incoming;
}
