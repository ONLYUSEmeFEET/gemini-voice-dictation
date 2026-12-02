import {
  DEFAULT_PREFS,
  ExtensionPrefs,
  ExtensionSettings,
  MAX_CUSTOM_VOCABULARY,
  TranscriptionMode,
} from './types';

export const LEGACY_STORAGE_KEY = 'gemini_dictation_settings_v1';
export const SECRETS_STORAGE_KEY = 'gemini_dictation_secrets_v1';
export const PREFS_STORAGE_KEY = 'gemini_dictation_prefs_v1';

interface StoredSecrets {
  apiKey?: string;
}

export function normalizeCustomVocabulary(raw: string[] | string): string[] {
  const items = Array.isArray(raw) ? raw : raw.split(/[\r\n,]+/);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of items) {
    const cleaned = item.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_CUSTOM_VOCABULARY) break;
  }

  return result;
}

export function sanitizePrefs(partial: Partial<ExtensionPrefs> | undefined): ExtensionPrefs {
  const merged: ExtensionPrefs = {
    ...DEFAULT_PREFS,
    ...(partial ?? {}),
  };

  const mode: TranscriptionMode = merged.mode === 'VERBATIM' ? 'VERBATIM' : 'SMART';
  const vadSilenceMs = Number.isFinite(merged.vadSilenceMs)
    ? Math.max(300, Math.min(3000, Math.round(merged.vadSilenceMs)))
    : DEFAULT_PREFS.vadSilenceMs;
  const idleAutoStopSec = Number.isFinite(merged.idleAutoStopSec)
    ? Math.max(0, Math.min(3600, Math.round(merged.idleAutoStopSec)))
    : DEFAULT_PREFS.idleAutoStopSec;

  return {
    mode,
    languageCode: typeof merged.languageCode === 'string' ? merged.languageCode.trim() : '',
    customVocabulary: normalizeCustomVocabulary(merged.customVocabulary ?? []),
    microphoneDeviceId:
      typeof merged.microphoneDeviceId === 'string' ? merged.microphoneDeviceId : '',
    vadSilenceMs,
    idleAutoStopSec,
    preferInlineInsertion:
      typeof merged.preferInlineInsertion === 'boolean'
        ? merged.preferInlineInsertion
        : DEFAULT_PREFS.preferInlineInsertion,
    spokenFormattingInVerbatim:
      typeof merged.spokenFormattingInVerbatim === 'boolean'
        ? merged.spokenFormattingInVerbatim
        : DEFAULT_PREFS.spokenFormattingInVerbatim,
    pushToTalkKey: typeof merged.pushToTalkKey === 'string' ? merged.pushToTalkKey.trim() : '',
    soundCues:
      typeof merged.soundCues === 'boolean'
        ? merged.soundCues
        : DEFAULT_PREFS.soundCues,
    hudPosition:
      merged.hudPosition &&
      typeof merged.hudPosition.x === 'number' &&
      typeof merged.hudPosition.y === 'number'
        ? { x: merged.hudPosition.x, y: merged.hudPosition.y }
        : null,
    onboardingDismissed:
      typeof merged.onboardingDismissed === 'boolean'
        ? merged.onboardingDismissed
        : DEFAULT_PREFS.onboardingDismissed,
  };
}

export function sanitizeSettings(
  partial: Partial<ExtensionSettings> | undefined
): ExtensionSettings {
  const prefs = sanitizePrefs(partial);
  const apiKey = typeof partial?.apiKey === 'string' ? partial.apiKey.trim() : '';
  return { apiKey, ...prefs };
}

/**
 * Reads only non-sensitive preferences (`PREFS_STORAGE_KEY`).
 * Safe for content scripts – NEVER touches the stored Gemini API key.
 */
export async function getPrefs(): Promise<ExtensionPrefs> {
  const result = await chrome.storage.local.get(PREFS_STORAGE_KEY);
  return sanitizePrefs(result[PREFS_STORAGE_KEY] as Partial<ExtensionPrefs> | undefined);
}

/**
 * Saves only non-sensitive preferences (`PREFS_STORAGE_KEY`).
 */
export async function savePrefs(updates: Partial<ExtensionPrefs>): Promise<ExtensionPrefs> {
  const current = await getPrefs();
  const next = sanitizePrefs({ ...current, ...updates });
  await chrome.storage.local.set({ [PREFS_STORAGE_KEY]: next });
  return next;
}

/**
 * Subscribes only to preference changes (`PREFS_STORAGE_KEY`).
 * Safe for content scripts – never receives API key values.
 */
export function onPrefsChanged(callback: (prefs: ExtensionPrefs) => void): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ) => {
    if (areaName !== 'local') return;
    const change = changes[PREFS_STORAGE_KEY];
    if (!change) return;
    callback(sanitizePrefs(change.newValue as Partial<ExtensionPrefs> | undefined));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

/**
 * Reads full settings (preferences + API key) for privileged extension contexts
 * (Service Worker, Offscreen, Options, Popup). Automatically migrates legacy
 * unified storage (`gemini_dictation_settings_v1`) into split keys on first read.
 */
export async function getSettings(): Promise<ExtensionSettings> {
  const result = await chrome.storage.local.get([
    PREFS_STORAGE_KEY,
    SECRETS_STORAGE_KEY,
    LEGACY_STORAGE_KEY,
  ]);

  const legacy = result[LEGACY_STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
  const rawPrefs = result[PREFS_STORAGE_KEY] as Partial<ExtensionPrefs> | undefined;
  const rawSecrets = result[SECRETS_STORAGE_KEY] as StoredSecrets | undefined;

  if (legacy && (!rawPrefs || !rawSecrets)) {
    const migrated = sanitizeSettings({
      ...legacy,
      ...(rawPrefs ?? {}),
      ...(rawSecrets?.apiKey !== undefined ? { apiKey: rawSecrets.apiKey } : {}),
    });
    const { apiKey, ...prefsOnly } = migrated;
    await chrome.storage.local.set({
      [SECRETS_STORAGE_KEY]: { apiKey },
      [PREFS_STORAGE_KEY]: prefsOnly,
    });
    await chrome.storage.local.remove(LEGACY_STORAGE_KEY);
    return migrated;
  }

  return sanitizeSettings({
    ...(rawPrefs ?? {}),
    apiKey: rawSecrets?.apiKey ?? '',
  });
}

/**
 * Saves settings into split keys (`SECRETS_STORAGE_KEY` for apiKey,
 * `PREFS_STORAGE_KEY` for everything else).
 */
export async function saveSettings(
  updates: Partial<ExtensionSettings>
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next = sanitizeSettings({ ...current, ...updates });
  const { apiKey, ...prefsOnly } = next;

  const toWrite: Record<string, unknown> = {
    [PREFS_STORAGE_KEY]: prefsOnly,
  };
  if ('apiKey' in updates || apiKey !== current.apiKey) {
    toWrite[SECRETS_STORAGE_KEY] = { apiKey };
  }

  await chrome.storage.local.set(toWrite);
  return next;
}

/**
 * Subscribes to changes across both preferences and secrets (privileged contexts only).
 */
export function onSettingsChanged(
  callback: (settings: ExtensionSettings) => void
): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ) => {
    if (areaName !== 'local') return;
    if (!changes[PREFS_STORAGE_KEY] && !changes[SECRETS_STORAGE_KEY]) return;
    void getSettings().then(callback);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
