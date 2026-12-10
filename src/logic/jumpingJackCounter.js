import { CONFIG } from "../core/config.js";
import { RepCounter } from "./repCounter.js";

export const JUMPING_JACK_PHASES = Object.freeze({
  rest: "CLOSED",
  goingActive: "OPENING",
  active: "OPEN",
  goingRest: "CLOSING",
});

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/**
 * Counter repetisi Jumping Jack berbasis progres gabungan 0..1 (bukaan kaki + ketinggian tangan).
 */
export class JumpingJackCounter extends RepCounter {
  constructor(options = {}) {
    const cfg = CONFIG.exercises.jumpingJack;
    super({
      restThreshold: options.restBelow ?? cfg.restBelow,
      leaveRestThreshold: options.startAbove ?? cfg.startAbove,
      activeThreshold: options.peakAbove ?? cfg.peakAbove,
      leaveActiveThreshold: options.returnBelow ?? cfg.returnBelow,
      activeWhen: "above",
      phases: JUMPING_JACK_PHASES,
      minRepIntervalMs: options.minRepIntervalMs,
      canTransition: options.canTransition,
    });
    this._cfg = { ...cfg, ...options };
  }

  extractMetric(poseResult) {
    const features = poseResult?.features;
    if (!features) return null;

    if (Number.isFinite(features.jumpingJackProgress)) {
      return clamp01(features.jumpingJackProgress);
    }

    const { legLo, legHi, armLo, armHi } = this._cfg;
    const hasFeet = Number.isFinite(features.feetApart);
    const hasHands = Number.isFinite(features.handsToHead);

    if (hasFeet && hasHands) {
      const legP = clamp01((features.feetApart - legLo) / (legHi - legLo));
      const armP = clamp01((features.handsToHead - armLo) / (armHi - armLo));
      return (legP + armP) / 2;
    }
    if (hasFeet) {
      return clamp01((features.feetApart - legLo) / (legHi - legLo));
    }
    if (hasHands) {
      return clamp01((features.handsToHead - armLo) / (armHi - armLo));
    }
    return null;
  }
}
