/**
 * AudioWorkletProcessor that downsamples native browser microphone audio
 * (typically 44.1 kHz or 48 kHz Float32) to 16 kHz mono signed 16-bit PCM
 * and emits ~100 ms frames (1,600 samples) with RMS energy level.
 */

declare const sampleRate: number;

declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
  abstract process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}

declare function registerProcessor(
  name: string,
  processorCtor: new () => AudioWorkletProcessor
): void;

const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 1600; // 100 ms at 16 kHz

class Pcm16kProcessor extends AudioWorkletProcessor {
  private readonly ratio: number;
  private outBuffer: Int16Array;
  private outOffset = 0;
  private sumSquares = 0;
  private sampleCount = 0;
  private srcPhase = 0;
  private prevSample = 0;
  private hasPrevSample = false;

  constructor() {
    super();
    this.ratio = sampleRate / TARGET_SAMPLE_RATE;
    this.outBuffer = new Int16Array(CHUNK_SAMPLES);
  }

  override process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (!input || input.length === 0) return true;

    const channel0 = input[0];
    if (!channel0 || channel0.length === 0) return true;

    const channel1 = input[1];
    const frameLen = channel0.length;

    // Build mono view (downmix stereo to mono if a second channel exists)
    let mono: Float32Array;
    if (channel1 && channel1.length === frameLen) {
      mono = new Float32Array(frameLen);
      for (let i = 0; i < frameLen; i++) {
        mono[i] = ((channel0[i] ?? 0) + (channel1[i] ?? 0)) * 0.5;
      }
    } else {
      mono = channel0;
    }

    // Resample via linear interpolation across continuous source phase
    while (this.srcPhase < frameLen) {
      const idx = Math.floor(this.srcPhase);
      const frac = this.srcPhase - idx;

      let s0: number;
      let s1: number;
      if (idx < 0) {
        s0 = this.hasPrevSample ? this.prevSample : (mono[0] ?? 0);
        s1 = mono[0] ?? 0;
      } else {
        s0 = mono[idx] ?? 0;
        s1 = idx + 1 < frameLen ? (mono[idx + 1] ?? s0) : s0;
      }

      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      this.sumSquares += clamped * clamped;
      this.sampleCount++;

      // Convert Float32 [-1, 1] -> signed Int16 little-endian
      this.outBuffer[this.outOffset++] =
        clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);

      if (this.outOffset >= CHUNK_SAMPLES) {
        const rms =
          this.sampleCount > 0 ? Math.sqrt(this.sumSquares / this.sampleCount) : 0;
        const payload = this.outBuffer;
        this.port.postMessage(
          { pcmBuffer: payload.buffer, rms },
          [payload.buffer]
        );
        this.outBuffer = new Int16Array(CHUNK_SAMPLES);
        this.outOffset = 0;
        this.sumSquares = 0;
        this.sampleCount = 0;
      }

      this.srcPhase += this.ratio;
    }

    this.prevSample = mono[frameLen - 1] ?? 0;
    this.hasPrevSample = true;
    this.srcPhase -= frameLen;

    return true;
  }
}

registerProcessor('pcm-16k-processor', Pcm16kProcessor);
