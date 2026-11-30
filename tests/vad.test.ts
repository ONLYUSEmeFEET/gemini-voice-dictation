import { describe, expect, it } from 'vitest';
import { HybridVad } from '../src/offscreen/vad';

describe('HybridVad', () => {
  it('emits speechStarted after onset frames and audioStreamEnd after vadSilenceMs', () => {
    const vad = new HybridVad({
      frameDurationMs: 100,
      vadSilenceMs: 500,
      idleAutoStopSec: 60,
      minSpeechRms: 0.02,
      onsetFrames: 2,
    });

    // Quiet frames
    expect(vad.processFrame(0.002).isSpeaking).toBe(false);
    expect(vad.processFrame(0.003).shouldSendAudioStreamEnd).toBe(false);

    // First speech frame (not yet past onsetFrames = 2)
    const f1 = vad.processFrame(0.08);
    expect(f1.speechStarted).toBe(false);
    expect(f1.isSpeaking).toBe(false);

    // Second speech frame -> triggers speaking
    const f2 = vad.processFrame(0.09);
    expect(f2.speechStarted).toBe(true);
    expect(f2.isSpeaking).toBe(true);

    // 400 ms of silence -> not yet finalized
    for (let i = 0; i < 4; i++) {
      const s = vad.processFrame(0.002);
      expect(s.shouldSendAudioStreamEnd).toBe(false);
    }

    // 500 ms of silence -> triggers audioStreamEnd exactly once
    const endStep = vad.processFrame(0.002);
    expect(endStep.shouldSendAudioStreamEnd).toBe(true);
    expect(endStep.isSpeaking).toBe(false);

    // Subsequent silence does NOT re-fire audioStreamEnd
    expect(vad.processFrame(0.002).shouldSendAudioStreamEnd).toBe(false);
  });

  it('triggers idleTimedOut after idleAutoStopSec of continuous silence', () => {
    const vad = new HybridVad({
      frameDurationMs: 100,
      vadSilenceMs: 800,
      idleAutoStopSec: 1, // 10 frames
    });

    for (let i = 0; i < 9; i++) {
      expect(vad.processFrame(0.001).idleTimedOut).toBe(false);
    }
    expect(vad.processFrame(0.001).idleTimedOut).toBe(true);
  });

  it('never triggers idleTimedOut when idleAutoStopSec is 0', () => {
    const vad = new HybridVad({
      frameDurationMs: 100,
      vadSilenceMs: 800,
      idleAutoStopSec: 0,
    });

    for (let i = 0; i < 100; i++) {
      expect(vad.processFrame(0.001).idleTimedOut).toBe(false);
    }
  });
});
