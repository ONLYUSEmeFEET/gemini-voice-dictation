import { describe, expect, it, vi } from 'vitest';
import {
  GEMINI_TRANSCRIBE_LIVE_MODEL,
  GeminiLiveClient,
  testGeminiApiKey,
  WebSocketLike,
} from '../src/offscreen/gemini-live-client';
import type { SessionStatus } from '../src/shared/types';

class MockWebSocket implements WebSocketLike {
  readyState = 0; // CONNECTING
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;

  readonly url: string;
  readonly sent: string[] = [];

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  simulateOpen(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  simulateMessage(data: unknown): void {
    this.onmessage?.({ data });
  }

  simulateClose(code: number, reason: string): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

describe('GeminiLiveClient', () => {
  it('sends valid BidiGenerateContentSetup and buffers audio until setupComplete', async () => {
    const sockets: MockWebSocket[] = [];
    const statuses: SessionStatus[] = [];
    const interims: string[] = [];
    const finals: string[] = [];

    const client = new GeminiLiveClient(
      {
        apiKey: 'test-key-123',
        mode: 'SMART',
        languageCode: 'en-US',
        customVocabulary: ['Antigravity', 'BigQuery'],
      },
      {
        onStatus: (s) => statuses.push(s),
        onInterim: (t) => interims.push(t),
        onFinal: (t) => finals.push(t),
      },
      (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws;
      }
    );

    client.connect();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.url).toContain('key=test-key-123');

    // Audio sent before setupComplete must be buffered, not sent immediately
    client.sendAudioChunk('AAAA');
    sockets[0]!.simulateOpen();

    expect(sockets[0]!.sent).toHaveLength(1);
    const setupMsg = JSON.parse(sockets[0]!.sent[0]!);
    expect(setupMsg.setup.model).toBe(`models/${GEMINI_TRANSCRIBE_LIVE_MODEL}`);
    expect(setupMsg.setup.generationConfig.responseModalities).toEqual(['TEXT']);
    expect(setupMsg.setup.inputAudioTranscription).toEqual({
      mode: 'SMART',
      languageCodes: ['en-US'],
      customVocabulary: ['Antigravity', 'BigQuery'],
    });
    expect(setupMsg.setup.contextWindowCompression).toEqual({ slidingWindow: {} });
    expect(setupMsg.setup.sessionResumption).toEqual({});

    // Simulate Blob-encoded setupComplete (matches real browser WebSocket behavior)
    sockets[0]!.simulateMessage(new Blob([JSON.stringify({ setupComplete: {} })]));
    await new Promise((r) => setTimeout(r, 10));

    expect(statuses).toContain('listening');
    // Buffered PCM chunk should now have been flushed
    expect(sockets[0]!.sent).toHaveLength(2);
    expect(JSON.parse(sockets[0]!.sent[1]!)).toEqual({
      realtimeInput: {
        audio: { data: 'AAAA', mimeType: 'audio/pcm;rate=16000' },
      },
    });

    // Interim + Final messages
    sockets[0]!.simulateMessage(
      JSON.stringify({
        serverContent: { interimInputTranscription: { text: 'hello wor' } },
      })
    );
    sockets[0]!.simulateMessage(
      JSON.stringify({
        serverContent: { inputTranscription: { text: 'Hello world.' } },
      })
    );
    await new Promise((r) => setTimeout(r, 10));

    expect(interims).toEqual(['hello wor']);
    expect(finals).toEqual(['Hello world.']);

    client.disconnect();
  });

  it('stores sessionResumption handle and reconnects proactively on goAway', async () => {
    const sockets: MockWebSocket[] = [];
    const client = new GeminiLiveClient(
      {
        apiKey: 'key',
        mode: 'VERBATIM',
        languageCode: '',
        customVocabulary: [],
      },
      {
        onStatus: () => {},
        onInterim: () => {},
        onFinal: () => {},
      },
      (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws;
      }
    );

    client.connect();
    sockets[0]!.simulateOpen();
    sockets[0]!.simulateMessage(JSON.stringify({ setupComplete: {} }));
    sockets[0]!.simulateMessage(
      JSON.stringify({
        sessionResumptionUpdate: { newHandle: 'resume-handle-xyz', resumable: true },
      })
    );
    await new Promise((r) => setTimeout(r, 10));

    // Server sends GoAway -> client opens second socket with saved handle
    sockets[0]!.simulateMessage(JSON.stringify({ goAway: { timeLeft: '30s' } }));
    await new Promise((r) => setTimeout(r, 10));

    expect(sockets).toHaveLength(2);
    sockets[1]!.simulateOpen();
    const secondSetup = JSON.parse(sockets[1]!.sent[0]!);
    expect(secondSetup.setup.sessionResumption).toEqual({
      handle: 'resume-handle-xyz',
    });

    client.disconnect();
  });

  it('surfaces INVALID_API_KEY without retrying on auth rejection', async () => {
    const onStatus = vi.fn();
    let ws!: MockWebSocket;

    const client = new GeminiLiveClient(
      {
        apiKey: 'bad-key',
        mode: 'SMART',
        languageCode: '',
        customVocabulary: [],
      },
      {
        onStatus,
        onInterim: () => {},
        onFinal: () => {},
      },
      (url) => {
        ws = new MockWebSocket(url);
        return ws;
      }
    );

    client.connect();
    ws.simulateClose(1008, 'API_KEY_INVALID');

    expect(onStatus).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('API_KEY_INVALID'),
      'INVALID_API_KEY'
    );
  });

  it('testGeminiApiKey resolves ok=true once setupComplete arrives', async () => {
    let ws!: MockWebSocket;
    const promise = testGeminiApiKey('valid-key', 2000, (url) => {
      ws = new MockWebSocket(url);
      return ws;
    });

    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ setupComplete: {} }));

    const result = await promise;
    expect(result.ok).toBe(true);
  });

  it('queues audioStreamEnd called before setupComplete and flushes after buffered PCM', async () => {
    let ws!: MockWebSocket;
    const client = new GeminiLiveClient(
      {
        apiKey: 'key',
        mode: 'SMART',
        languageCode: '',
        customVocabulary: [],
      },
      {
        onStatus: () => {},
        onInterim: () => {},
        onFinal: () => {},
      },
      (url) => {
        ws = new MockWebSocket(url);
        return ws;
      }
    );

    client.connect();
    // Simulate quick PTT hold & release before handshake finishes
    client.sendAudioChunk('PCM1');
    client.sendAudioStreamEnd();

    ws.simulateOpen();
    ws.simulateMessage(JSON.stringify({ setupComplete: {} }));
    await new Promise((r) => setTimeout(r, 10));

    expect(ws.sent).toHaveLength(3);
    expect(JSON.parse(ws.sent[1]!)).toEqual({
      realtimeInput: { audio: { data: 'PCM1', mimeType: 'audio/pcm;rate=16000' } },
    });
    expect(JSON.parse(ws.sent[2]!)).toEqual({
      realtimeInput: { audioStreamEnd: true },
    });

    client.disconnect();
  });
});
