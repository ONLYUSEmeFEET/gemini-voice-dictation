import {
  DEFAULT_SETTINGS,
  ExtensionSettings,
  MAX_CUSTOM_VOCABULARY,
  TranscriptionMode,
} from './types';

const STORAGE_KEY = 'gemini_dictation_settings_v1';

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

export function sanitizeSettings(partial: Partial<ExtensionSettings> | undefined): ExtensionSettings {
  const merged: ExtensionSettings = {
    ...DEFAULT_SETTINGS,
    ...(partial ?? {}),
  };

  const mode: TranscriptionMode = merged.mode === 'VERBATIM' ? 'VERBATIM' : 'SMART';
  const vadSilenceMs = Number.isFinite(merged.vadSilenceMs)
    ? Math.max(300, Math.min(3000, Math.round(merged.vadSilenceMs)))
    : DEFAULT_SETTINGS.vadSilenceMs;
  const idleAutoStopSec = Number.isFinite(merged.idleAutoStopSec)
    ? Math.max(0, Math.min(3600, Math.round(merged.idleAutoStopSec)))
    : DEFAULT_SETTINGS.idleAutoStopSec;

  return {
    apiKey: typeof merged.apiKey === 'string' ? merged.apiKey.trim() : '',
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
        : DEFAULT_SETTINGS.preferInlineInsertion,
    spokenFormattingInVerbatim:
      typeof merged.spokenFormattingInVerbatim === 'boolean'
        ? merged.spokenFormattingInVerbatim
        : DEFAULT_SETTINGS.spokenFormattingInVerbatim,
    pushToTalkKey: typeof merged.pushToTalkKey === 'string' ? merged.pushToTalkKey.trim() : '',
    soundCues:
      typeof merged.soundCues === 'boolean'
        ? merged.soundCues
        : DEFAULT_SETTINGS.soundCues,
    hudPosition:
      merged.hudPosition &&
      typeof merged.hudPosition.x === 'number' &&
      typeof merged.hudPosition.y === 'number'
        ? { x: merged.hudPosition.x, y: merged.hudPosition.y }
        : null,
  };
}

export async function getSettings(): Promise<ExtensionSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return sanitizeSettings(result[STORAGE_KEY] as Partial<ExtensionSettings> | undefined);
}

export async function saveSettings(
  updates: Partial<ExtensionSettings>
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next = sanitizeSettings({ ...current, ...updates });
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export function onSettingsChanged(
  callback: (settings: ExtensionSettings) => void
): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ) => {
    if (areaName !== 'local') return;
    const change = changes[STORAGE_KEY];
    if (!change) return;
    callback(sanitizeSettings(change.newValue as Partial<ExtensionSettings> | undefined));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
