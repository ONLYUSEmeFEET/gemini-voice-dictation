import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getPrefs,
  getSettings,
  LEGACY_STORAGE_KEY,
  PREFS_STORAGE_KEY,
  savePrefs,
  saveSettings,
  SECRETS_STORAGE_KEY,
} from '../src/shared/storage';

function createMockChromeStorage(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial };
  const getSpy = vi.fn(async (keys: string | string[]) => {
    const keyList = Array.isArray(keys) ? keys : [keys];
    const out: Record<string, unknown> = {};
    for (const k of keyList) {
      if (k in store) out[k] = store[k];
    }
    return out;
  });
  const setSpy = vi.fn(async (items: Record<string, unknown>) => {
    Object.assign(store, items);
  });
  const removeSpy = vi.fn(async (keys: string | string[]) => {
    const keyList = Array.isArray(keys) ? keys : [keys];
    for (const k of keyList) delete store[k];
  });

  vi.stubGlobal('chrome', {
    storage: {
      local: { get: getSpy, set: setSpy, remove: removeSpy },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });

  return { store, getSpy, setSpy, removeSpy };
}

describe('split storage & legacy migration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps apiKey isolated in SECRETS_STORAGE_KEY and never reads it from getPrefs()', async () => {
    const { store, getSpy } = createMockChromeStorage();

    await saveSettings({
      apiKey: 'AIza-secret-key',
      mode: 'VERBATIM',
      pushToTalkKey: 'Control+Space',
    });

    expect(store[SECRETS_STORAGE_KEY]).toEqual({ apiKey: 'AIza-secret-key' });
    expect((store[PREFS_STORAGE_KEY] as Record<string, unknown>).apiKey).toBeUndefined();

    getSpy.mockClear();
    const prefs = await getPrefs();

    // getPrefs must ONLY read PREFS_STORAGE_KEY, never SECRETS_STORAGE_KEY
    expect(getSpy).toHaveBeenCalledWith(PREFS_STORAGE_KEY);
    expect((prefs as unknown as Record<string, unknown>).apiKey).toBeUndefined();
    expect(prefs.mode).toBe('VERBATIM');
    expect(prefs.pushToTalkKey).toBe('Control+Space');
  });

  it('automatically migrates legacy unified storage into split secrets and prefs keys', async () => {
    const { store, removeSpy } = createMockChromeStorage({
      [LEGACY_STORAGE_KEY]: {
        apiKey: 'AIza-legacy-key',
        mode: 'SMART',
        languageCode: 'fr-FR',
        customVocabulary: ['Antigravity'],
      },
    });

    const settings = await getSettings();
    expect(settings.apiKey).toBe('AIza-legacy-key');
    expect(settings.languageCode).toBe('fr-FR');
    expect(settings.customVocabulary).toEqual(['Antigravity']);

    expect(store[SECRETS_STORAGE_KEY]).toEqual({ apiKey: 'AIza-legacy-key' });
    expect((store[PREFS_STORAGE_KEY] as Record<string, unknown>).languageCode).toBe('fr-FR');
    expect(removeSpy).toHaveBeenCalledWith(LEGACY_STORAGE_KEY);
    expect(store[LEGACY_STORAGE_KEY]).toBeUndefined();
  });

  it('savePrefs updates only preferences without touching stored apiKey', async () => {
    const { store } = createMockChromeStorage({
      [SECRETS_STORAGE_KEY]: { apiKey: 'AIza-keep-me' },
    });

    await savePrefs({ soundCues: false, onboardingDismissed: true });

    expect(store[SECRETS_STORAGE_KEY]).toEqual({ apiKey: 'AIza-keep-me' });
    const full = await getSettings();
    expect(full.apiKey).toBe('AIza-keep-me');
    expect(full.soundCues).toBe(false);
    expect(full.onboardingDismissed).toBe(true);
  });
});
