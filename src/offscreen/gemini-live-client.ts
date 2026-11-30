import type {
  SessionErrorCode,
  SessionStatus,
  TranscriptionMode,
} from '../shared/types';

export const GEMINI_TRANSCRIBE_LIVE_MODEL = 'gemini-3.5-transcribe-live';
export const GEMINI_LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

export interface GeminiLiveConfig {
  apiKey: string;
  mode: TranscriptionMode;
  languageCode: string;
  customVocabulary: string[];
}

export interface GeminiLiveCallbacks {
  onStatus: (
    status: SessionStatus,
    errorMessage?: string,
    errorCode?: SessionErrorCode
  ) => void;
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onTurnComplete?: () => void;
}

export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

interface LiveServerMessage {
  setupComplete?: Record<string, unknown>;
  serverContent?: {
    interimInputTranscription?: { text?: string };
    inputTranscription?: { text?: string };
    turnComplete?: boolean;
    generationComplete?: boolean;
  };
  sessionResumptionUpdate?: {
    newHandle?: string;
    resumable?: boolean;
  };
  goAway?: {
    timeLeft?: string;
  };
}

const WS_OPEN = 1;
const MAX_PENDING_AUDIO_CHUNKS = 50; // ~5 seconds buffer during handshake/rotation
const MAX_RECONNECT_ATTEMPTS = 4;

function defaultWsFactory(url: string): WebSocketLike {
  return new WebSocket(url) as unknown as WebSocketLike;
}

function classifyCloseError(
  code: number | undefined,
  reason: string | undefined
): { fatal: boolean; code: SessionErrorCode; message: string } {
  const lower = (reason ?? '').toLowerCase();
  if (
    lower.includes('api key') ||
    lower.includes('api_key') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission denied') ||
    code === 1008 ||
    code === 4001 ||
    code === 4003
  ) {
    return {
      fatal: true,
      code: 'INVALID_API_KEY',
      message:
        reason && reason.trim().length > 0
          ? `Gemini rejected the API key: ${reason}`
          : 'Gemini rejected the API key. Check your key in Options.',
    };
  }

  if (code === 1003 || code === 1007 || lower.includes('invalid argument')) {
    return {
      fatal: true,
      code: 'CONNECTION_ERROR',
      message: reason ? `Gemini configuration error: ${reason}` : 'Gemini configuration error.',
    };
  }

  return {
    fatal: false,
    code: 'CONNECTION_ERROR',
    message: reason || 'Connection to Gemini Live API closed unexpectedly.',
  };
}

async function decodeWsData(data: unknown): Promise<string | null> {
  if (typeof data === 'string') return data;
  if (data instanceof Blob) {
    return await data.text();
  }
  if (data instanceof ArrayBuffer) {
    return new TextDecoder().decode(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(data);
  }
  return null;
}

/**
 * Lightweight, resilient WebSocket client for `gemini-3.5-transcribe-live`.
 * Supports:
 * - Pre-setupComplete PCM chunk buffering (zero dropped syllables)
 * - Automatic session resumption & proactive GoAway reconnection
 * - Context window compression for unlimited dictation sessions
 * - Clean session rotation when switching focus between fields in SMART mode
 */
export class GeminiLiveClient {
  private readonly wsFactory: WebSocketFactory;
  private readonly callbacks: GeminiLiveCallbacks;

  private config: GeminiLiveConfig;
  private ws: WebSocketLike | null = null;
  private setupComplete = false;
  private closedByUser = false;
  private pendingAudioChunks: string[] = [];
  private pendingAudioStreamEnd = false;
  private resumeHandle: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private rotating = false;
  private activeConnectionId = 0;

  constructor(
    config: GeminiLiveConfig,
    callbacks: GeminiLiveCallbacks,
    wsFactory: WebSocketFactory = defaultWsFactory
  ) {
    this.config = { ...config };
    this.callbacks = callbacks;
    this.wsFactory = wsFactory;
  }

  get isReady(): boolean {
    return this.setupComplete && this.ws?.readyState === WS_OPEN;
  }

  connect(): void {
    this.closedByUser = false;
    this.reconnectAttempts = 0;
    this.openSocket(false);
  }

  /**
   * Opens a brand-new session (discarding any resumption handle) while buffering
   * live audio chunks during the ~150 ms handshake. Used when focus switches
   * between fields in SMART mode or when mode/language settings change.
   */
  rotateSession(nextConfig?: Partial<GeminiLiveConfig>): void {
    if (nextConfig) {
      this.config = { ...this.config, ...nextConfig };
    }
    this.resumeHandle = null;
    this.pendingAudioStreamEnd = false;
    this.rotating = true;
    this.clearReconnectTimer();

    if (this.ws && this.ws.readyState === WS_OPEN && this.setupComplete) {
      try {
        this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
      } catch {
        // Ignore send errors while rotating
      }
    }

    this.closeCurrentSocket();
    this.rotating = false;
    this.openSocket(false);
  }

  sendAudioChunk(base64Pcm16k: string): void {
    if (this.closedByUser) return;

    if (!this.setupComplete || !this.ws || this.ws.readyState !== WS_OPEN) {
      this.pendingAudioChunks.push(base64Pcm16k);
      if (this.pendingAudioChunks.length > MAX_PENDING_AUDIO_CHUNKS) {
        this.pendingAudioChunks.shift();
      }
      return;
    }

    this.sendRawAudio(base64Pcm16k);
  }

  sendAudioStreamEnd(): void {
    if (this.closedByUser) return;
    if (!this.setupComplete || !this.ws || this.ws.readyState !== WS_OPEN) {
      // Queue audioStreamEnd so quick PTT holds flush buffered PCM + end signal once setupComplete arrives
      this.pendingAudioStreamEnd = true;
      return;
    }
    this.pendingAudioStreamEnd = false;
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          audioStreamEnd: true,
        },
      })
    );
  }

  disconnect(): void {
    this.closedByUser = true;
    this.clearReconnectTimer();
    this.pendingAudioChunks = [];
    this.pendingAudioStreamEnd = false;
    this.resumeHandle = null;

    if (this.ws && this.ws.readyState === WS_OPEN && this.setupComplete) {
      try {
        this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
      } catch {
        // Ignore
      }
    }
    this.closeCurrentSocket();
  }

  private openSocket(isReconnect: boolean): void {
    this.clearReconnectTimer();
    this.setupComplete = false;
    this.callbacks.onStatus(isReconnect ? 'reconnecting' : 'connecting');

    const connectionId = ++this.activeConnectionId;
    const url = `${GEMINI_LIVE_WS_BASE}?key=${encodeURIComponent(this.config.apiKey)}`;
    const ws = this.wsFactory(url);
    this.ws = ws;

    ws.onopen = () => {
      if (connectionId !== this.activeConnectionId || this.closedByUser) return;
      const setupPayload = this.buildSetupMessage();
      ws.send(JSON.stringify(setupPayload));
    };

    ws.onmessage = (event) => {
      if (connectionId !== this.activeConnectionId || this.closedByUser) return;
      void this.handleMessage(event.data, connectionId);
    };

    ws.onerror = () => {
      // onclose always follows onerror and handles retry/fatal classification
    };

    ws.onclose = (event) => {
      if (connectionId !== this.activeConnectionId) return;
      this.ws = null;
      this.setupComplete = false;

      if (this.closedByUser || this.rotating) return;

      const classified = classifyCloseError(event.code, event.reason);
      if (classified.fatal) {
        this.callbacks.onStatus('error', classified.message, classified.code);
        return;
      }

      if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        this.callbacks.onStatus(
          'error',
          'Lost connection to Gemini Live API after multiple retries.',
          'CONNECTION_ERROR'
        );
        return;
      }

      const delayMs = 300 * Math.pow(2, this.reconnectAttempts);
      this.reconnectAttempts++;
      this.callbacks.onStatus('reconnecting');
      this.reconnectTimer = setTimeout(() => {
        if (!this.closedByUser) {
          this.openSocket(true);
        }
      }, delayMs);
    };
  }

  private buildSetupMessage(): Record<string, unknown> {
    const transcriptionConfig: Record<string, unknown> = {
      mode: this.config.mode,
      languageCodes: this.config.languageCode ? [this.config.languageCode] : [],
    };

    if (this.config.customVocabulary.length > 0) {
      transcriptionConfig.customVocabulary = this.config.customVocabulary;
    }

    return {
      setup: {
        model: `models/${GEMINI_TRANSCRIBE_LIVE_MODEL}`,
        generationConfig: {
          responseModalities: ['TEXT'],
        },
        inputAudioTranscription: transcriptionConfig,
        sessionResumption: this.resumeHandle ? { handle: this.resumeHandle } : {},
        contextWindowCompression: {
          slidingWindow: {},
        },
      },
    };
  }

  private async handleMessage(rawData: unknown, connectionId: number): Promise<void> {
    const text = await decodeWsData(rawData);
    if (!text || connectionId !== this.activeConnectionId || this.closedByUser) return;

    let msg: LiveServerMessage;
    try {
      msg = JSON.parse(text) as LiveServerMessage;
    } catch {
      return;
    }

    if (msg.setupComplete !== undefined) {
      this.setupComplete = true;
      this.reconnectAttempts = 0;
      this.callbacks.onStatus('listening');
      this.flushPendingAudio();
      return;
    }

    if (msg.sessionResumptionUpdate) {
      if (msg.sessionResumptionUpdate.resumable && msg.sessionResumptionUpdate.newHandle) {
        this.resumeHandle = msg.sessionResumptionUpdate.newHandle;
      }
    }

    if (msg.goAway) {
      // Server notified imminent disconnect – proactively reconnect using resumeHandle
      this.rotating = true;
      this.closeCurrentSocket();
      this.rotating = false;
      this.openSocket(true);
      return;
    }

    const sc = msg.serverContent;
    if (!sc) return;

    if (sc.interimInputTranscription && typeof sc.interimInputTranscription.text === 'string') {
      this.callbacks.onInterim(sc.interimInputTranscription.text);
    }

    if (sc.inputTranscription !== undefined) {
      this.callbacks.onFinal(sc.inputTranscription.text ?? '');
    }

    if (sc.turnComplete || sc.generationComplete) {
      this.callbacks.onTurnComplete?.();
    }
  }

  private flushPendingAudio(): void {
    if (!this.ws || this.ws.readyState !== WS_OPEN || !this.setupComplete) return;
    while (this.pendingAudioChunks.length > 0) {
      const chunk = this.pendingAudioChunks.shift();
      if (chunk) {
        this.sendRawAudio(chunk);
      }
    }
    if (this.pendingAudioStreamEnd) {
      this.pendingAudioStreamEnd = false;
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            audioStreamEnd: true,
          },
        })
      );
    }
  }

  private sendRawAudio(base64Pcm16k: string): void {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return;
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          audio: {
            data: base64Pcm16k,
            mimeType: 'audio/pcm;rate=16000',
          },
        },
      })
    );
  }

  private closeCurrentSocket(): void {
    this.activeConnectionId++;
    this.setupComplete = false;
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close(1000, 'client_closed');
      } catch {
        // Ignore close errors
      }
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

/**
 * Lightweight handshake test used by the Options page to verify a Gemini API key
 * against `gemini-3.5-transcribe-live` without sending audio.
 */
export function testGeminiApiKey(
  apiKey: string,
  timeoutMs = 8000,
  wsFactory: WebSocketFactory = defaultWsFactory
): Promise<{ ok: boolean; message: string }> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return Promise.resolve({ ok: false, message: 'Please enter a Gemini API key.' });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean, message: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.disconnect();
      resolve({ ok, message });
    };

    const client = new GeminiLiveClient(
      {
        apiKey: trimmed,
        mode: 'SMART',
        languageCode: '',
        customVocabulary: [],
      },
      {
        onStatus: (status, errMsg) => {
          if (status === 'listening') {
            finish(true, 'Connected to Gemini 3.5 Live Transcribe successfully.');
          } else if (status === 'error') {
            finish(false, errMsg ?? 'Connection failed.');
          }
        },
        onInterim: () => {},
        onFinal: () => {},
      },
      wsFactory
    );

    const timer = setTimeout(() => {
      finish(false, 'Connection timed out while contacting Gemini Live API.');
    }, timeoutMs);

    client.connect();
  });
}
