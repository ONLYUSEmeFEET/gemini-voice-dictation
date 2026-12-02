export type TranscriptionMode = 'SMART' | 'VERBATIM';

export type SessionStatus =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'finalizing'
  | 'paused'
  | 'reconnecting'
  | 'error';

export type InsertionStrategy =
  | 'inline'
  | 'floating-preview'
  | 'clipboard-fallback';

export type TargetKind =
  | 'input-textarea'
  | 'contenteditable'
  | 'google-docs'
  | 'none';

export interface HudPosition {
  x: number;
  y: number;
}

export interface ExtensionPrefs {
  mode: TranscriptionMode;
  languageCode: string; // Empty string '' means automatic language detection
  customVocabulary: string[]; // Up to 1,000 terms
  microphoneDeviceId: string; // Empty string '' means default device
  vadSilenceMs: number; // Post-speech silence duration before audioStreamEnd
  idleAutoStopSec: number; // 0 disables idle auto-stop
  preferInlineInsertion: boolean;
  spokenFormattingInVerbatim: boolean;
  pushToTalkKey: string; // Single KeyboardEvent.code or combo like 'Control+Space' ('' = disabled)
  soundCues: boolean; // Subtle Web Audio chime on start listening & finalize complete
  hudPosition: HudPosition | null;
  onboardingDismissed: boolean;
}

export interface ExtensionSettings extends ExtensionPrefs {
  apiKey: string;
}

export const DEFAULT_PREFS: ExtensionPrefs = {
  mode: 'SMART',
  languageCode: '',
  customVocabulary: [],
  microphoneDeviceId: '',
  vadSilenceMs: 800,
  idleAutoStopSec: 60,
  preferInlineInsertion: true,
  spokenFormattingInVerbatim: true,
  pushToTalkKey: '',
  soundCues: true,
  hudPosition: null,
  onboardingDismissed: false,
};

export const DEFAULT_SETTINGS: ExtensionSettings = {
  apiKey: '',
  ...DEFAULT_PREFS,
};

export const MAX_CUSTOM_VOCABULARY = 1000;

export const COMMON_LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: '', label: 'Auto-detect (70+ languages)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-AU', label: 'English (Australia)' },
  { code: 'es-ES', label: 'Spanish (Spain)' },
  { code: 'es-MX', label: 'Spanish (Mexico)' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
  { code: 'it-IT', label: 'Italian' },
  { code: 'pt-BR', label: 'Portuguese (Brazil)' },
  { code: 'pt-PT', label: 'Portuguese (Portugal)' },
  { code: 'nl-NL', label: 'Dutch' },
  { code: 'pl-PL', label: 'Polish' },
  { code: 'ru-RU', label: 'Russian' },
  { code: 'uk-UA', label: 'Ukrainian' },
  { code: 'ja-JP', label: 'Japanese' },
  { code: 'ko-KR', label: 'Korean' },
  { code: 'zh-CN', label: 'Chinese (Mandarin, Simplified)' },
  { code: 'zh-TW', label: 'Chinese (Mandarin, Traditional)' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'ar-SA', label: 'Arabic' },
  { code: 'tr-TR', label: 'Turkish' },
  { code: 'vi-VN', label: 'Vietnamese' },
  { code: 'sv-SE', label: 'Swedish' },
];

export interface SessionSnapshot {
  status: SessionStatus;
  mode: TranscriptionMode;
  languageCode: string;
  errorMessage: string | null;
  errorCode: SessionErrorCode | null;
}

export type SessionErrorCode =
  | 'NO_API_KEY'
  | 'INVALID_API_KEY'
  | 'MIC_PERMISSION_DENIED'
  | 'MIC_NOT_FOUND'
  | 'MIC_ERROR'
  | 'CONNECTION_ERROR'
  | 'IDLE_TIMEOUT';

// ---------------------------------------------------------------------------
// Service Worker <-> Offscreen Document Port Messages
// ---------------------------------------------------------------------------

export const OFFSCREEN_PORT_NAME = 'gemini-dictation-offscreen';

export type SwToOffscreenMessage =
  | { type: 'START_CAPTURE'; settings: ExtensionSettings }
  | { type: 'FINISH_CAPTURE' }
  | { type: 'STOP_CAPTURE' }
  | { type: 'PAUSE_CAPTURE' }
  | { type: 'RESUME_CAPTURE' }
  | { type: 'ROTATE_SESSION'; settings: ExtensionSettings }
  | { type: 'UPDATE_SETTINGS'; settings: ExtensionSettings };

export type OffscreenToSwMessage =
  | { type: 'OFFSCREEN_READY' }
  | { type: 'STATE_CHANGED'; status: SessionStatus; errorMessage?: string; errorCode?: SessionErrorCode }
  | { type: 'TRANSCRIPT_INTERIM'; text: string; sessionId: number }
  | { type: 'TRANSCRIPT_FINAL'; text: string; mode: TranscriptionMode; sessionId: number }
  | { type: 'TURN_COMPLETE'; sessionId: number }
  | { type: 'AUDIO_LEVEL'; rms: number }
  | { type: 'IDLE_AUTO_STOP' };

// ---------------------------------------------------------------------------
// Service Worker <-> Content Script Messages
// ---------------------------------------------------------------------------

export type SwToContentMessage =
  | {
      type: 'SESSION_STATE';
      snapshot: SessionSnapshot;
      preferInlineInsertion: boolean;
      spokenFormattingInVerbatim: boolean;
      hudPosition: HudPosition | null;
      isActiveTargetFrame: boolean;
    }
  | { type: 'TRANSCRIPT_INTERIM'; text: string; sessionId: number }
  | { type: 'TRANSCRIPT_FINAL'; text: string; mode: TranscriptionMode; sessionId: number }
  | { type: 'TURN_COMPLETE'; sessionId: number }
  | { type: 'AUDIO_LEVEL'; rms: number }
  | { type: 'SESSION_ROTATED'; sessionId: number }
  | { type: 'QUERY_ACTIVE_TARGET' };

export type ContentToSwMessage =
  | { type: 'TARGET_FOCUS_CHANGED'; targetId: string | null; targetKind: TargetKind; hasEditableTarget: boolean }
  | { type: 'HUD_TOGGLE_PAUSE' }
  | { type: 'HUD_STOP' }
  | { type: 'HUD_TOGGLE_MODE'; mode: TranscriptionMode }
  | { type: 'HUD_POSITION_CHANGED'; position: HudPosition | null }
  | { type: 'PTT_START' }
  | { type: 'PTT_STOP' }
  | { type: 'OPEN_OPTIONS'; query?: string };

// ---------------------------------------------------------------------------
// Popup / Options / Permissions / Side Panel UI <-> Service Worker Messages
// ---------------------------------------------------------------------------

export type UiToSwMessage =
  | { type: 'GET_SESSION_STATE' }
  | { type: 'TOGGLE_DICTATION' }
  | { type: 'START_DICTATION' }
  | { type: 'STOP_DICTATION' }
  | { type: 'SET_MODE'; mode: TranscriptionMode }
  | { type: 'SET_LANGUAGE'; languageCode: string }
  | { type: 'MIC_PERMISSION_GRANTED'; autoStart?: boolean }
  | { type: 'SEARCH_GOOGLE_IN_ACTIVE_TAB'; query: string }
  | { type: 'OPEN_GOOGLE_SEARCH_TAB' }
  | { type: 'SIDEPANEL_FOCUS'; focused: boolean }
  | { type: 'SIDEPANEL_CLEAR_SESSION' };

export type SwToUiBroadcastMessage =
  | { type: 'SESSION_STATE_BROADCAST'; snapshot: SessionSnapshot; isRestrictedTab: boolean }
  | { type: 'SIDEPANEL_TRANSCRIPT_INTERIM'; text: string; sessionId: number }
  | { type: 'SIDEPANEL_TRANSCRIPT_FINAL'; text: string; mode: TranscriptionMode; sessionId: number }
  | { type: 'SIDEPANEL_AUDIO_LEVEL'; rms: number }
  | { type: 'SIDEPANEL_SESSION_ROTATED'; sessionId: number };
