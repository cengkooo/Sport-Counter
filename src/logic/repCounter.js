import { CONFIG } from "../core/config.js";

export const DEFAULT_PHASES = Object.freeze({
  rest: "UP",
  goingActive: "GOING_DOWN",
  active: "BOTTOM",
  goingRest: "GOING_UP",
});

/**
 * Ambil rata-rata dari nilai kiri/kanan yang valid (finite).
 * Jika salah satu sisi null (mis. kamera dari samping pada push-up), gunakan sisi yang tersedia.
 * @param {number|null|undefined} left
 * @param {number|null|undefined} right
 * @returns {number|null}
 */
export function pickValidAverage(left, right) {
  const hasLeft = Number.isFinite(left);
  const hasRight = Number.isFinite(right);
  if (hasLeft && hasRight) return (left + right) / 2;
  if (hasLeft) return left;
  if (hasRight) return right;
  return null;
}

/**
 * Base class penghitung repetisi dengan state machine 4 fase,
 * dua threshold (hysteresis), dan guard jeda minimum anti hitung ganda.
 */
export class RepCounter {
  /**
   * @param {Object} options
   * @param {number} options.restThreshold
   * @param {number} options.activeThreshold
   * @param {number} [options.leaveRestThreshold]
   * @param {number} [options.leaveActiveThreshold]
   * @param {"below"|"above"} [options.activeWhen="below"]
   * @param {number} [options.minRepIntervalMs]
   * @param {{ rest: string, goingActive: string, active: string, goingRest: string }} [options.phases]
   * @param {(poseResult: any, flowResult?: any) => number|null} [options.extractMetric]
   * @param {(fromPhase: string, toPhase: string, poseResult: any, flowResult?: any) => boolean} [options.canTransition]
   */
  constructor(options) {
    if (!Number.isFinite(options?.restThreshold) || !Number.isFinite(options?.activeThreshold)) {
      throw new TypeError("RepCounter memerlukan restThreshold dan activeThreshold numerik.");
    }

    this.restThreshold = options.restThreshold;
    this.activeThreshold = options.activeThreshold;
    this.leaveRestThreshold = Number.isFinite(options.leaveRestThreshold)
      ? options.leaveRestThreshold
      : this.restThreshold;
    this.leaveActiveThreshold = Number.isFinite(options.leaveActiveThreshold)
      ? options.leaveActiveThreshold
      : this.activeThreshold;
    this.activeWhen = options.activeWhen ?? "below";
    this.minRepIntervalMs = options.minRepIntervalMs ?? CONFIG.exercises.minRepIntervalMs;
    this.phases = { ...DEFAULT_PHASES, ...(options.phases ?? {}) };
    this._extractMetric = options.extractMetric ?? null;
    this._canTransition = options.canTransition ?? null;

    this.reps = 0;
    this.phase = this.phases.rest;
    this.lastRepTs = -Infinity;
    this.lastMetric = null;
  }

  /**
   * Ekstrak nilai fitur/sudut dari PoseResult. Di-override oleh subclass atau lewat options.
   * @param {any} poseResult
   * @param {any} [flowResult]
   * @returns {number|null}
   */
  extractMetric(poseResult, flowResult) {
    if (this._extractMetric) return this._extractMetric(poseResult, flowResult);
    return null;
  }

  isRest(value) {
    return this.activeWhen === "below"
      ? value >= this.restThreshold
      : value <= this.restThreshold;
  }

  isActive(value) {
    return this.activeWhen === "below"
      ? value <= this.activeThreshold
      : value >= this.activeThreshold;
  }

  isMovingTowardActive(value) {
    return this.activeWhen === "below"
      ? value < this.leaveRestThreshold
      : value > this.leaveRestThreshold;
  }

  isMovingTowardRest(value) {
    return this.activeWhen === "below"
      ? value > this.leaveActiveThreshold
      : value < this.leaveActiveThreshold;
  }

  _allowTransition(toPhase, poseResult, flowResult) {
    if (!this._canTransition) return true;
    return this._canTransition(this.phase, toPhase, poseResult, flowResult);
  }

  _tryMoveTo(nextPhase, poseResult, flowResult) {
    if (nextPhase === this.phase) return false;
    if (!this._allowTransition(nextPhase, poseResult, flowResult)) return false;
    this.phase = nextPhase;
    return true;
  }

  reset() {
    this.reps = 0;
    this.phase = this.phases.rest;
    this.lastRepTs = -Infinity;
    this.lastMetric = null;
  }

  getState() {
    return {
      reps: this.reps,
      phase: this.phase,
      lastMetric: this.lastMetric,
    };
  }

  /**
   * Proses satu frame PoseResult (dan FlowResult opsional untuk integrasi I3).
   * @param {any} poseResult
   * @param {any} [flowResult=null]
   * @returns {{ reps: number, phase: string, repAdded: boolean, phaseChanged: boolean, incomplete: boolean, metric: number|null }}
   */
  update(poseResult, flowResult = null) {
    if (!poseResult || poseResult.valid === false) {
      return {
        reps: this.reps,
        phase: this.phase,
        repAdded: false,
        phaseChanged: false,
        incomplete: false,
        metric: null,
      };
    }

    const metric = this.extractMetric(poseResult, flowResult);
    if (!Number.isFinite(metric)) {
      return {
        reps: this.reps,
        phase: this.phase,
        repAdded: false,
        phaseChanged: false,
        incomplete: false,
        metric: null,
      };
    }

    this.lastMetric = metric;
    const ts = Number.isFinite(poseResult.ts) ? poseResult.ts : 0;
    const { rest, goingActive, active, goingRest } = this.phases;

    let phaseChanged = false;
    let repAdded = false;
    let incomplete = false;

    if (this.phase === rest) {
      if (this.isActive(metric)) {
        phaseChanged = this._tryMoveTo(active, poseResult, flowResult);
      } else if (this.isMovingTowardActive(metric)) {
        phaseChanged = this._tryMoveTo(goingActive, poseResult, flowResult);
      }
    } else if (this.phase === goingActive) {
      if (this.isActive(metric)) {
        phaseChanged = this._tryMoveTo(active, poseResult, flowResult);
      } else if (this.isRest(metric)) {
        // Gerakan setengah jalan kembali ke posisi awal: jangan hitung repetisi, beri tanda incomplete.
        phaseChanged = this._tryMoveTo(rest, poseResult, flowResult);
        incomplete = phaseChanged;
      }
    } else if (this.phase === active) {
      if (this.isRest(metric)) {
        phaseChanged = this._tryMoveTo(rest, poseResult, flowResult);
        if (phaseChanged && ts - this.lastRepTs >= this.minRepIntervalMs) {
          this.reps += 1;
          this.lastRepTs = ts;
          repAdded = true;
        }
      } else if (this.isMovingTowardRest(metric)) {
        phaseChanged = this._tryMoveTo(goingRest, poseResult, flowResult);
      }
    } else if (this.phase === goingRest) {
      if (this.isRest(metric)) {
        phaseChanged = this._tryMoveTo(rest, poseResult, flowResult);
        if (phaseChanged && ts - this.lastRepTs >= this.minRepIntervalMs) {
          this.reps += 1;
          this.lastRepTs = ts;
          repAdded = true;
        }
      } else if (this.isActive(metric)) {
        // Kembali turun/membuka lagi sebelum selesai penuh: tetap di fase active tanpa hitung ganda.
        phaseChanged = this._tryMoveTo(active, poseResult, flowResult);
      }
    }

    return {
      reps: this.reps,
      phase: this.phase,
      repAdded,
      phaseChanged,
      incomplete,
      metric,
    };
  }
}
