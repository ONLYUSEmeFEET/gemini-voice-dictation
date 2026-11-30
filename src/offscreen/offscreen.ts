import {
  ExtensionSettings,
  OFFSCREEN_PORT_NAME,
  OffscreenToSwMessage,
  SessionErrorCode,
  SessionStatus,
  SwToOffscreenMessage,
} from '../shared/types';
import { GeminiLiveClient } from './gemini-live-client';
import { HybridVad } from './vad';

let port: chrome.runtime.Port | null = null;
let mediaStream: MediaStream | null = null;
let audioContext: AudioContext | null = null;
let workletNode: AudioWorkletNode | null = null;
let sourceNode: MediaStreamAudioSourceNode | null = null;
let silentGainNode: GainNode | null = null;
let liveClient: GeminiLiveClient | null = null;
let vad: HybridVad | null = null;
let activeSettings: ExtensionSettings | null = null;
let isPaused = false;
let sessionId = 0;
let lastAudioLevelSentAt = 0;

function postToSw(msg: OffscreenToSwMessage): void {
  try {
    port?.postMessage(msg);
  } catch {
    // Port disconnected; reconnect handler will restore
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x4000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function classifyMicError(err: unknown): { code: SessionErrorCode; message: string } {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      code: 'MIC_PERMISSION_DENIED',
      message: 'Microphone permission is required. Please allow microphone access once.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'MIC_NOT_FOUND',
      message: 'No microphone was found. Check your audio input device in Options.',
    };
  }
  return {
    code: 'MIC_ERROR',
    message:
      err instanceof Error
        ? `Microphone error: ${err.message}`
        : 'Unable to access microphone.',
  };
}

async function stopAll(emitIdle = true): Promise<void> {
  isPaused = false;

  if (liveClient) {
    liveClient.disconnect();
    liveClient = null;
  }

  if (workletNode) {
    workletNode.port.onmessage = null;
    workletNode.disconnect();
    workletNode = null;
  }

  if (sourceNode) {
    sourceNode.disconnect();
    sourceNode = null;
  }

  if (silentGainNode) {
    silentGainNode.disconnect();
    silentGainNode = null;
  }

  if (audioContext) {
    try {
      await audioContext.close();
    } catch {
      // Ignore close errors
    }
    audioContext = null;
  }

  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      track.stop();
    }
    mediaStream = null;
  }

  vad = null;

  if (emitIdle) {
    postToSw({ type: 'STATE_CHANGED', status: 'idle' });
  }
}

function createLiveClient(settings: ExtensionSettings, currentSessionId: number): GeminiLiveClient {
  return new GeminiLiveClient(
    {
      apiKey: settings.apiKey,
      mode: settings.mode,
      languageCode: settings.languageCode,
      customVocabulary: settings.customVocabulary,
    },
    {
      onStatus: (status: SessionStatus, errorMessage?: string, errorCode?: SessionErrorCode) => {
        if (currentSessionId !== sessionId) return;
        if (isPaused && status === 'listening') {
          postToSw({ type: 'STATE_CHANGED', status: 'paused' });
          return;
        }
        postToSw({ type: 'STATE_CHANGED', status, errorMessage, errorCode });
        if (status === 'error') {
          void stopAll(false);
        }
      },
      onInterim: (text: string) => {
        if (currentSessionId !== sessionId || isPaused) return;
        postToSw({ type: 'TRANSCRIPT_INTERIM', text, sessionId: currentSessionId });
      },
      onFinal: (text: string) => {
        if (currentSessionId !== sessionId) return;
        postToSw({
          type: 'TRANSCRIPT_FINAL',
          text,
          mode: activeSettings?.mode ?? settings.mode,
          sessionId: currentSessionId,
        });
      },
      onTurnComplete: () => {
        if (currentSessionId !== sessionId) return;
        postToSw({ type: 'TURN_COMPLETE', sessionId: currentSessionId });
      },
    }
  );
}

async function startCapture(settings: ExtensionSettings): Promise<void> {
  await stopAll(false);
  activeSettings = settings;
  isPaused = false;
  const currentSessionId = ++sessionId;

  postToSw({ type: 'STATE_CHANGED', status: 'connecting' });

  // 1. Open microphone stream (falls back to default device if saved deviceId is gone)
  const baseAudioConstraints: MediaTrackConstraints = {
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  try {
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: settings.microphoneDeviceId
          ? { ...baseAudioConstraints, deviceId: { exact: settings.microphoneDeviceId } }
          : baseAudioConstraints,
      });
    } catch (deviceErr) {
      if (settings.microphoneDeviceId) {
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: baseAudioConstraints });
      } else {
        throw deviceErr;
      }
    }
  } catch (err) {
    const classified = classifyMicError(err);
    postToSw({
      type: 'STATE_CHANGED',
      status: 'error',
      errorMessage: classified.message,
      errorCode: classified.code,
    });
    return;
  }

  // 2. Setup AudioContext + AudioWorklet resampler
  try {
    audioContext = new AudioContext();
    await audioContext.audioWorklet.addModule(chrome.runtime.getURL('pcm-worklet.js'));

    sourceNode = audioContext.createMediaStreamSource(mediaStream);
    workletNode = new AudioWorkletNode(audioContext, 'pcm-16k-processor');
    silentGainNode = audioContext.createGain();
    silentGainNode.gain.value = 0;

    sourceNode.connect(workletNode);
    workletNode.connect(silentGainNode);
    silentGainNode.connect(audioContext.destination);

    vad = new HybridVad({
      frameDurationMs: 100,
      vadSilenceMs: settings.vadSilenceMs,
      idleAutoStopSec: settings.idleAutoStopSec,
    });

    // 3. Connect Gemini Live Transcribe WebSocket
    liveClient = createLiveClient(settings, currentSessionId);
    liveClient.connect();

    workletNode.port.onmessage = (event: MessageEvent<{ pcmBuffer: ArrayBuffer; rms: number }>) => {
      if (currentSessionId !== sessionId || isPaused || !liveClient) return;

      const { pcmBuffer, rms } = event.data;
      const now = performance.now();
      if (now - lastAudioLevelSentAt >= 80) {
        lastAudioLevelSentAt = now;
        postToSw({ type: 'AUDIO_LEVEL', rms });
      }

      const base64Pcm = arrayBufferToBase64(pcmBuffer);
      liveClient.sendAudioChunk(base64Pcm);

      if (vad) {
        const step = vad.processFrame(rms);
        if (step.shouldSendAudioStreamEnd) {
          liveClient.sendAudioStreamEnd();
        }
        if (step.idleTimedOut) {
          postToSw({ type: 'IDLE_AUTO_STOP' });
          void stopAll(true);
        }
      }
    };
  } catch (err) {
    await stopAll(false);
    postToSw({
      type: 'STATE_CHANGED',
      status: 'error',
      errorMessage:
        err instanceof Error
          ? `Audio pipeline error: ${err.message}`
          : 'Failed to initialize audio capture.',
      errorCode: 'MIC_ERROR',
    });
  }
}

function handleRotateSession(settings: ExtensionSettings): void {
  activeSettings = settings;
  if (!liveClient || !mediaStream) return;

  const nextSessionId = ++sessionId;
  vad?.reset();

  // Replace liveClient while keeping microphone & AudioWorklet hot so zero audio drops
  liveClient.disconnect();
  liveClient = createLiveClient(settings, nextSessionId);
  liveClient.connect();

  if (workletNode) {
    workletNode.port.onmessage = (event: MessageEvent<{ pcmBuffer: ArrayBuffer; rms: number }>) => {
      if (nextSessionId !== sessionId || isPaused || !liveClient) return;

      const { pcmBuffer, rms } = event.data;
      const now = performance.now();
      if (now - lastAudioLevelSentAt >= 80) {
        lastAudioLevelSentAt = now;
        postToSw({ type: 'AUDIO_LEVEL', rms });
      }

      const base64Pcm = arrayBufferToBase64(pcmBuffer);
      liveClient.sendAudioChunk(base64Pcm);

      if (vad) {
        const step = vad.processFrame(rms);
        if (step.shouldSendAudioStreamEnd) {
          liveClient.sendAudioStreamEnd();
        }
        if (step.idleTimedOut) {
          postToSw({ type: 'IDLE_AUTO_STOP' });
          void stopAll(true);
        }
      }
    };
  }
}

function handleMessage(msg: SwToOffscreenMessage): void {
  switch (msg.type) {
    case 'START_CAPTURE':
      void startCapture(msg.settings);
      break;
    case 'STOP_CAPTURE':
      void stopAll(true);
      break;
    case 'PAUSE_CAPTURE':
      if (!isPaused && liveClient) {
        isPaused = true;
        liveClient.sendAudioStreamEnd();
        vad?.reset();
        postToSw({ type: 'STATE_CHANGED', status: 'paused' });
      }
      break;
    case 'RESUME_CAPTURE':
      if (isPaused && liveClient) {
        isPaused = false;
        vad?.reset();
        postToSw({
          type: 'STATE_CHANGED',
          status: liveClient.isReady ? 'listening' : 'connecting',
        });
      }
      break;
    case 'ROTATE_SESSION':
      handleRotateSession(msg.settings);
      break;
    case 'UPDATE_SETTINGS':
      activeSettings = msg.settings;
      vad?.updateConfig(msg.settings.vadSilenceMs, msg.settings.idleAutoStopSec);
      break;
  }
}

function connectPort(): void {
  port = chrome.runtime.connect({ name: OFFSCREEN_PORT_NAME });
  port.onMessage.addListener((raw) => {
    handleMessage(raw as SwToOffscreenMessage);
  });
  port.onDisconnect.addListener(() => {
    port = null;
    // If the service worker briefly restarted while active, reconnect immediately
    setTimeout(connectPort, 250);
  });
  postToSw({ type: 'OFFSCREEN_READY' });
}

connectPort();
