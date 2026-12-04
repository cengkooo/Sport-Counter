import { CONFIG } from "../core/config.js";
import { RepCounter, pickValidAverage } from "./repCounter.js";

/**
 * Counter repetisi Squat berbasis sudut lutut (derajat).
 */
export class SquatCounter extends RepCounter {
  constructor(options = {}) {
    const cfg = CONFIG.exercises.squat;
    super({
      restThreshold: options.upAngle ?? cfg.upAngle,
      activeThreshold: options.downAngle ?? cfg.downAngle,
      activeWhen: "below",
      minRepIntervalMs: options.minRepIntervalMs,
      canTransition: options.canTransition,
    });
  }

  extractMetric(poseResult) {
    const angles = poseResult?.angles;
    if (!angles) return null;
    return pickValidAverage(angles.kneeL, angles.kneeR);
  }
}
