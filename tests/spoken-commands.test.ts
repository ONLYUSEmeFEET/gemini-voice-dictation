import { describe, expect, it } from 'vitest';
import {
  applyVerbatimSpokenFormatting,
  computeTextPatch,
  extractAppendDelta,
  formatWithLeadingSpace,
  needsLeadingSpace,
} from '../src/shared/spoken-commands';
import { normalizeCustomVocabulary } from '../src/shared/storage';

describe('computeTextPatch', () => {
  it('returns empty patch for identical strings', () => {
    expect(computeTextPatch('Hello world', 'Hello world')).toEqual({
      start: 11,
      deleteCount: 0,
      insertText: '',
    });
  });

  it('computes pure append patch', () => {
    expect(computeTextPatch('Hello', 'Hello world.')).toEqual({
      start: 5,
      deleteCount: 0,
      insertText: ' world.',
    });
  });

  it('computes minimal mid-sentence self-correction patch', () => {
    const prev = "Let's meet Tuesday at 3.";
    const next = "Let's meet Wednesday at 3.";
    const patch = computeTextPatch(prev, next);
    // "Tuesday" and "Wednesday" share the "esday" suffix, so minimal diff replaces "Tu" -> "Wedn"
    expect(patch).toEqual({
      start: 11,
      deleteCount: 2,
      insertText: 'Wedn',
    });
    const applied =
      prev.slice(0, patch.start) +
      patch.insertText +
      prev.slice(patch.start + patch.deleteCount);
    expect(applied).toBe(next);
  });

  it('handles clearing entire buffer (e.g. voice delete)', () => {
    expect(computeTextPatch('Temporary text', '')).toEqual({
      start: 0,
      deleteCount: 14,
      insertText: '',
    });
  });
});

describe('extractAppendDelta', () => {
  it('extracts pure appended suffix', () => {
    expect(
      extractAppendDelta('First sentence.', 'First sentence. Second sentence.')
    ).toBe(' Second sentence.');
  });

  it('handles minor punctuation revision at boundary', () => {
    expect(
      extractAppendDelta('Hello world.', 'Hello world, how are you?')
    ).toBe('how are you?');
  });
});

describe('applyVerbatimSpokenFormatting', () => {
  it('converts spoken new line and new paragraph into line breaks', () => {
    expect(
      applyVerbatimSpokenFormatting('Hello team new paragraph Here is the update new line Thanks')
    ).toBe('Hello team\n\nHere is the update\nThanks');
  });

  it('preserves trailing sentence punctuation before spoken commands', () => {
    expect(applyVerbatimSpokenFormatting('Line one. New line. Line two')).toBe(
      'Line one.\nLine two'
    );
  });
});

describe('leading space helpers', () => {
  it('inserts space between words but not before punctuation or after whitespace', () => {
    expect(needsLeadingSpace('o', 'world')).toBe(true);
    expect(needsLeadingSpace('.', 'Next')).toBe(true);
    expect(needsLeadingSpace(' ', 'world')).toBe(false);
    expect(needsLeadingSpace('o', ',')).toBe(false);
    expect(needsLeadingSpace('(', 'hello')).toBe(false);
    expect(formatWithLeadingSpace('a', 'b')).toBe(' b');
    expect(formatWithLeadingSpace('a ', 'b')).toBe('b');
  });
});

describe('normalizeCustomVocabulary', () => {
  it('splits newlines/commas, trims, deduplicates case-insensitively, and caps at 1000', () => {
    const terms = normalizeCustomVocabulary('Gemini, kubernetes\nKubernetes\n  BigQuery  ');
    expect(terms).toEqual(['Gemini', 'kubernetes', 'BigQuery']);

    const huge = Array.from({ length: 1200 }, (_, i) => `term_${i}`);
    expect(normalizeCustomVocabulary(huge)).toHaveLength(1000);
  });
});
