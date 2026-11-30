export type ModifierName = 'Control' | 'Alt' | 'Shift' | 'Meta';

export interface ParsedPttHotkey {
  /** Normalized storage string, e.g. 'ControlRight' or 'Control+Space' */
  raw: string;
  /** Primary KeyboardEvent.code (e.g. 'Space', 'KeyV', 'F9', 'ControlRight') */
  code: string;
  /** Required modifiers when this is a combo (empty for standalone single keys) */
  modifiers: ModifierName[];
  /** True if the binding itself is a standalone modifier key (e.g. 'ControlRight', 'AltRight') */
  isStandaloneModifier: boolean;
}

const MODIFIER_CODE_TO_NAME: Record<string, ModifierName> = {
  ControlLeft: 'Control',
  ControlRight: 'Control',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  MetaLeft: 'Meta',
  MetaRight: 'Meta',
};

const MODIFIER_ORDER: ModifierName[] = ['Control', 'Alt', 'Shift', 'Meta'];

const FRIENDLY_CODE_LABELS: Record<string, string> = {
  ControlLeft: 'Left Ctrl',
  ControlRight: 'Right Ctrl',
  AltLeft: 'Left Alt',
  AltRight: 'Right Alt',
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  MetaLeft: 'Left Win/Cmd',
  MetaRight: 'Right Win/Cmd',
  Space: 'Space',
  Backquote: '`',
  CapsLock: 'Caps Lock',
  ScrollLock: 'Scroll Lock',
  Pause: 'Pause',
  Insert: 'Insert',
};

export function isModifierCode(code: string): boolean {
  return code in MODIFIER_CODE_TO_NAME;
}

/**
 * Returns true for bare typing keys (letters, digits, Space, Enter, etc.) that
 * would interfere with normal typing if bound as a standalone single-key PTT hotkey.
 */
export function isUnsafeSingleTypingKey(code: string): boolean {
  if (isModifierCode(code)) return false;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return false;
  if (['Pause', 'ScrollLock', 'Insert', 'CapsLock', 'ContextMenu', 'Backquote'].includes(code)) {
    return false;
  }
  return true;
}

export function parsePttHotkey(spec: string): ParsedPttHotkey | null {
  const trimmed = spec.trim();
  if (!trimmed) return null;

  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  const primaryCode = parts[parts.length - 1]!;
  const rawMods = parts.slice(0, -1);
  const modifiers: ModifierName[] = [];

  for (const mod of rawMods) {
    if (MODIFIER_ORDER.includes(mod as ModifierName) && !modifiers.includes(mod as ModifierName)) {
      modifiers.push(mod as ModifierName);
    }
  }

  modifiers.sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b));

  return {
    raw: modifiers.length > 0 ? `${modifiers.join('+')}+${primaryCode}` : primaryCode,
    code: primaryCode,
    modifiers,
    isStandaloneModifier: modifiers.length === 0 && isModifierCode(primaryCode),
  };
}

export function formatCodeLabel(code: string): string {
  if (code in FRIENDLY_CODE_LABELS) {
    return FRIENDLY_CODE_LABELS[code]!;
  }
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3);
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  return code;
}

export function formatPttHotkey(spec: string): string {
  const parsed = parsePttHotkey(spec);
  if (!parsed) return '';

  const modLabels = parsed.modifiers.map((m) => (m === 'Control' ? 'Ctrl' : m));
  const keyLabel = formatCodeLabel(parsed.code);
  return modLabels.length > 0 ? `${modLabels.join(' + ')} + ${keyLabel}` : keyLabel;
}

export function buildHotkeySpecFromKeyDown(e: {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string {
  if (isModifierCode(e.code)) {
    return e.code;
  }

  const mods: ModifierName[] = [];
  if (e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Meta');

  return mods.length > 0 ? `${mods.join('+')}+${e.code}` : e.code;
}

function hasRequiredModifiers(
  e: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean },
  modifiers: ModifierName[]
): boolean {
  const needCtrl = modifiers.includes('Control');
  const needAlt = modifiers.includes('Alt');
  const needShift = modifiers.includes('Shift');
  const needMeta = modifiers.includes('Meta');

  return (
    e.ctrlKey === needCtrl &&
    e.altKey === needAlt &&
    e.shiftKey === needShift &&
    e.metaKey === needMeta
  );
}

/**
 * Checks whether a `keydown` event starts Push-to-Talk for the parsed hotkey.
 */
export function matchesPttKeyDown(
  e: {
    code: string;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    metaKey: boolean;
  },
  parsed: ParsedPttHotkey
): boolean {
  if (e.code !== parsed.code) return false;
  if (parsed.isStandaloneModifier) {
    // Allow standalone modifier (also tolerate AltGr where Windows sets ctrlKey+altKey for AltRight)
    if (parsed.code === 'AltRight') return true;
    const modName = MODIFIER_CODE_TO_NAME[parsed.code];
    const extraCtrl = modName !== 'Control' && e.ctrlKey;
    const extraAlt = modName !== 'Alt' && e.altKey;
    const extraShift = modName !== 'Shift' && e.shiftKey;
    const extraMeta = modName !== 'Meta' && e.metaKey;
    return !extraCtrl && !extraAlt && !extraShift && !extraMeta;
  }
  return hasRequiredModifiers(e, parsed.modifiers);
}

/**
 * Checks whether a `keyup` event should release an active Push-to-Talk hold.
 * For combos (e.g. `Control+Space`), releasing EITHER `Space` OR `Control` ends the hold.
 */
export function matchesPttKeyUp(
  e: { code: string },
  parsed: ParsedPttHotkey
): boolean {
  if (e.code === parsed.code) return true;
  if (parsed.modifiers.length > 0) {
    const releasedMod = MODIFIER_CODE_TO_NAME[e.code];
    if (releasedMod && parsed.modifiers.includes(releasedMod)) {
      return true;
    }
  }
  return false;
}
