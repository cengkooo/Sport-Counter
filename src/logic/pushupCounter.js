import { CONFIG } from "../core/config.js";
import { RepCounter, pickValidAverage } from "./repCounter.js";

/**
 * Counter repetisi Push-up berbasis sudut siku (kamera dari samping, derajat).
 */
export class PushupCounter extends RepCounter {
  constructor(options = {}) {
    const cfg = CONFIG.exercises.pushup;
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
    return pickValidAverage(angles.elbowL, angles.elbowR);
  }
}
