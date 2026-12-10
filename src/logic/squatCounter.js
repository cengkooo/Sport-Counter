import { CONFIG } from "../core/config.js";
import { RepCounter, pickValidAverage } from "./repCounter.js";

/**
 * Counter repetisi Squat berbasis sudut lutut (derajat) dengan hysteresis 4-titik.
 */
export class SquatCounter extends RepCounter {
  constructor(options = {}) {
    const cfg = CONFIG.exercises.squat;
    const upAngle = options.upAngle ?? cfg.upAngle;
    const downAngle = options.downAngle ?? cfg.downAngle;
    super({
      restThreshold: upAngle,
      leaveRestThreshold: options.leaveUpAngle ?? cfg.leaveUpAngle ?? upAngle,
      activeThreshold: downAngle,
      leaveActiveThreshold: options.leaveDownAngle ?? cfg.leaveDownAngle ?? downAngle,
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
