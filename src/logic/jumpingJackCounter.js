import { CONFIG } from "../core/config.js";
import { RepCounter } from "./repCounter.js";

export const JUMPING_JACK_PHASES = Object.freeze({
  rest: "CLOSED",
  goingActive: "OPENING",
  active: "OPEN",
  goingRest: "CLOSING",
});

/**
 * Counter repetisi Jumping Jack berbasis fitur ternormalisasi lebar bahu
 * (features.feetApart sebagai rasio buka/tutup utama, serta features.handsToHead jika tersedia).
 */
export class JumpingJackCounter extends RepCounter {
  constructor(options = {}) {
    const cfg = CONFIG.exercises.jumpingJack;
    super({
      restThreshold: options.closedThreshold ?? cfg.closedThreshold,
      activeThreshold: options.openThreshold ?? cfg.openThreshold,
      activeWhen: "above",
      phases: JUMPING_JACK_PHASES,
      minRepIntervalMs: options.minRepIntervalMs,
      canTransition: options.canTransition,
    });
  }

  extractMetric(poseResult) {
    const features = poseResult?.features;
    if (!features) return null;
    if (Number.isFinite(features.feetApart)) return features.feetApart;
    if (Number.isFinite(features.handsToHead)) return features.handsToHead;
    return null;
  }
}
