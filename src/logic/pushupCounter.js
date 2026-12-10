import { CONFIG } from "../core/config.js";
import { RepCounter } from "./repCounter.js";

export const PUSHUP_CALIBRATING_PHASE = "CALIBRATING";

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/**
 * Counter repetisi Push-up tampak depan berbasis kedalaman turun hidung relatif lebar bahu,
 * dengan kalibrasi posisi atas selama beberapa frame pertama sebelum menghitung progres 0..1.
 */
export class PushupCounter extends RepCounter {
  constructor(options = {}) {
    const cfg = CONFIG.exercises.pushup;
    super({
      restThreshold: options.restBelow ?? cfg.restBelow,
      leaveRestThreshold: options.startAbove ?? cfg.startAbove,
      activeThreshold: options.peakAbove ?? cfg.peakAbove,
      leaveActiveThreshold: options.returnBelow ?? cfg.returnBelow,
      activeWhen: "above",
      minRepIntervalMs: options.minRepIntervalMs,
      canTransition: options.canTransition,
    });

    this.calibFrames = options.calibFrames ?? cfg.calibFrames;
    this.targetDepth = options.targetDepth ?? cfg.targetDepth;
    this.alpha = options.alpha ?? cfg.alpha;
    this._resetCalibrationState();
  }

  _resetCalibrationState() {
    this._base = null;
    this._acc = { n: 0, noseY: 0, shoulderWidth: 0 };
    this._smoothedProgress = null;
    this.phase = this.calibFrames > 0 ? PUSHUP_CALIBRATING_PHASE : this.phases.rest;
  }

  reset() {
    super.reset();
    this._resetCalibrationState();
  }

  isCalibrating() {
    return this.calibFrames > 0 && this._base === null;
  }

  getCalibrationProgress() {
    if (!this.isCalibrating()) return 100;
    return Math.min(100, Math.round((100 * this._acc.n) / Math.max(1, this.calibFrames)));
  }

  extractMetric(poseResult) {
    if (!this._base) return null;
    const noseY = poseResult?.features?.noseY;
    if (!Number.isFinite(noseY) || !Number.isFinite(this._base.shoulderWidth) || this._base.shoulderWidth <= 0) {
      return null;
    }

    const depth = (noseY - this._base.noseY) / this._base.shoulderWidth;
    const rawProgress = clamp01(depth / this.targetDepth);
    this._smoothedProgress =
      this._smoothedProgress === null
        ? rawProgress
        : this.alpha * rawProgress + (1 - this.alpha) * this._smoothedProgress;
    return this._smoothedProgress;
  }

  update(poseResult, flowResult = null) {
    if (!poseResult || poseResult.valid === false) {
      return {
        reps: this.reps,
        phase: this.phase,
        repAdded: false,
        phaseChanged: false,
        incomplete: false,
        calibrating: this.isCalibrating(),
        calibrationProgress: this.getCalibrationProgress(),
        metric: null,
      };
    }

    if (this.isCalibrating()) {
      const noseY = poseResult.features?.noseY;
      const shoulderWidth = poseResult.features?.shoulderWidth;

      if (Number.isFinite(noseY) && Number.isFinite(shoulderWidth) && shoulderWidth > 0) {
        this._acc.n += 1;
        this._acc.noseY += noseY;
        this._acc.shoulderWidth += shoulderWidth;

        if (this._acc.n >= this.calibFrames) {
          this._base = {
            noseY: this._acc.noseY / this._acc.n,
            shoulderWidth: this._acc.shoulderWidth / this._acc.n,
          };
          this.phase = this.phases.rest;
          return {
            reps: this.reps,
            phase: this.phase,
            repAdded: false,
            phaseChanged: true,
            incomplete: false,
            calibrating: false,
            calibrationProgress: 100,
            metric: 0,
          };
        }
      }

      return {
        reps: this.reps,
        phase: this.phase,
        repAdded: false,
        phaseChanged: false,
        incomplete: false,
        calibrating: true,
        calibrationProgress: this.getCalibrationProgress(),
        metric: null,
      };
    }

    const out = super.update(poseResult, flowResult);
    return {
      ...out,
      calibrating: false,
      calibrationProgress: 100,
    };
  }
}
