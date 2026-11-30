import { describe, expect, it } from 'vitest';
import {
  buildHotkeySpecFromKeyDown,
  formatPttHotkey,
  isUnsafeSingleTypingKey,
  matchesPttKeyDown,
  matchesPttKeyUp,
  parsePttHotkey,
} from '../src/shared/ptt-hotkey';

describe('ptt-hotkey', () => {
  it('parses and formats standalone modifier, dedicated single key, and modifier combos', () => {
    expect(parsePttHotkey('ControlRight')).toEqual({
      raw: 'ControlRight',
      code: 'ControlRight',
      modifiers: [],
      isStandaloneModifier: true,
    });
    expect(formatPttHotkey('ControlRight')).toBe('Right Ctrl');
    expect(formatPttHotkey('F9')).toBe('F9');
    expect(formatPttHotkey('Control+Space')).toBe('Ctrl + Space');
    expect(formatPttHotkey('Shift+Control+KeyV')).toBe('Ctrl + Shift + V');
  });

  it('matches modifier+key combo on keydown and releases when either key or modifier lifts', () => {
    const parsed = parsePttHotkey('Control+Space')!;
    expect(
      matchesPttKeyDown(
        { code: 'Space', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false },
        parsed
      )
    ).toBe(true);

    // Plain Space without Ctrl must NOT trigger
    expect(
      matchesPttKeyDown(
        { code: 'Space', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },
        parsed
      )
    ).toBe(false);

    // Releasing Space OR releasing ControlLeft/ControlRight ends hold
    expect(matchesPttKeyUp({ code: 'Space' }, parsed)).toBe(true);
    expect(matchesPttKeyUp({ code: 'ControlLeft' }, parsed)).toBe(true);
    expect(matchesPttKeyUp({ code: 'ControlRight' }, parsed)).toBe(true);
    expect(matchesPttKeyUp({ code: 'ShiftLeft' }, parsed)).toBe(false);
  });

  it('matches standalone Right Alt even when Windows AltGr sets ctrlKey+altKey', () => {
    const parsed = parsePttHotkey('AltRight')!;
    expect(
      matchesPttKeyDown(
        { code: 'AltRight', ctrlKey: true, altKey: true, shiftKey: false, metaKey: false },
        parsed
      )
    ).toBe(true);
    expect(matchesPttKeyUp({ code: 'AltRight' }, parsed)).toBe(true);
  });

  it('builds spec strings cleanly from keydown events and flags unsafe single typing keys', () => {
    expect(
      buildHotkeySpecFromKeyDown({
        code: 'Space',
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      })
    ).toBe('Control+Space');

    expect(isUnsafeSingleTypingKey('KeyA')).toBe(true);
    expect(isUnsafeSingleTypingKey('Space')).toBe(true);
    expect(isUnsafeSingleTypingKey('F9')).toBe(false);
    expect(isUnsafeSingleTypingKey('ControlRight')).toBe(false);
    expect(isUnsafeSingleTypingKey('AltRight')).toBe(false);
  });
});
