export interface HybridVadOptions {
  /** Frame duration in milliseconds (default 100 ms matching PCM chunks) */
  frameDurationMs?: number;
  /** Silence duration after speech before emitting audioStreamEnd */
  vadSilenceMs: number;
  /** Continuous silence in seconds before idle auto-stop (0 = disabled) */
  idleAutoStopSec: number;
  /** Minimum absolute RMS floor to count as speech */
  minSpeechRms?: number;
  /** Consecutive above-threshold frames required to trigger speech onset */
  onsetFrames?: number;
}

export interface VadStepResult {
  isSpeaking: boolean;
  speechStarted: boolean;
  shouldSendAudioStreamEnd: boolean;
  idleTimedOut: boolean;
}

/**
 * Lightweight client-side Hybrid VAD state machine.
 * Pairs with Gemini Live API's automatic server-side VAD:
 * - Server handles robust speech-start detection with prefix padding.
 * - Client detects end-of-speech pause and triggers `audioStreamEnd: true`
 *   for minimal finalization latency.
 * - Also tracks extended idle silence for automatic cost-saving stop.
 */
export class HybridVad {
  private readonly frameDurationMs: number;
  private vadSilenceMs: number;
  private idleAutoStopSec: number;
  private readonly minSpeechRms: number;
  private readonly onsetFrames: number;

  private noiseFloor = 0.006;
  private consecutiveSpeechFrames = 0;
  private speaking = false;
  private hasSpokenSinceStreamEnd = false;
  private silenceAfterSpeechMs = 0;
  private totalIdleSilenceMs = 0;

  constructor(options: HybridVadOptions) {
    this.frameDurationMs = options.frameDurationMs ?? 100;
    this.vadSilenceMs = options.vadSilenceMs;
    this.idleAutoStopSec = options.idleAutoStopSec;
    this.minSpeechRms = options.minSpeechRms ?? 0.015;
    this.onsetFrames = options.onsetFrames ?? 2;
  }

  updateConfig(vadSilenceMs: number, idleAutoStopSec: number): void {
    this.vadSilenceMs = vadSilenceMs;
    this.idleAutoStopSec = idleAutoStopSec;
  }

  reset(): void {
    this.consecutiveSpeechFrames = 0;
    this.speaking = false;
    this.hasSpokenSinceStreamEnd = false;
    this.silenceAfterSpeechMs = 0;
    this.totalIdleSilenceMs = 0;
  }

  processFrame(rms: number): VadStepResult {
    const threshold = Math.max(this.minSpeechRms, this.noiseFloor * 2.6);
    const frameHasEnergy = rms >= threshold;

    let speechStarted = false;
    let shouldSendAudioStreamEnd = false;
    let idleTimedOut = false;

    if (frameHasEnergy) {
      this.consecutiveSpeechFrames++;
      this.silenceAfterSpeechMs = 0;
      this.totalIdleSilenceMs = 0;

      if (!this.speaking && this.consecutiveSpeechFrames >= this.onsetFrames) {
        this.speaking = true;
        this.hasSpokenSinceStreamEnd = true;
        speechStarted = true;
      }
    } else {
      this.consecutiveSpeechFrames = 0;
      // Gently adapt noise floor during quiet frames
      this.noiseFloor = this.noiseFloor * 0.94 + Math.min(rms, 0.04) * 0.06;

      this.totalIdleSilenceMs += this.frameDurationMs;

      if (this.speaking || this.hasSpokenSinceStreamEnd) {
        this.silenceAfterSpeechMs += this.frameDurationMs;
        if (this.silenceAfterSpeechMs >= this.vadSilenceMs) {
          this.speaking = false;
          this.hasSpokenSinceStreamEnd = false;
          this.silenceAfterSpeechMs = 0;
          shouldSendAudioStreamEnd = true;
        }
      }

      if (
        this.idleAutoStopSec > 0 &&
        this.totalIdleSilenceMs >= this.idleAutoStopSec * 1000
      ) {
        idleTimedOut = true;
      }
    }

    return {
      isSpeaking: this.speaking,
      speechStarted,
      shouldSendAudioStreamEnd,
      idleTimedOut,
    };
  }
}
