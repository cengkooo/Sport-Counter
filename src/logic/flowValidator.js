import { CONFIG } from "../core/config.js";
import { Exercise, FlowDirection } from "../core/types.js";

const VERTICAL_FLOW_RULES = Object.freeze({
  activeTargets: new Set(["GOING_DOWN", "BOTTOM"]),
  restTargets: new Set(["GOING_UP", "UP"]),
  incompleteCancelFrom: "GOING_DOWN",
  incompleteCancelTo: "UP",
  towardActiveDirs: new Set([FlowDirection.DOWN]),
  towardRestDirs: new Set([FlowDirection.UP]),
});

const JUMPING_JACK_FLOW_RULES = Object.freeze({
  activeTargets: new Set(["OPENING", "OPEN"]),
  restTargets: new Set(["CLOSING", "CLOSED"]),
  incompleteCancelFrom: "OPENING",
  incompleteCancelTo: "CLOSED",
  towardActiveDirs: new Set([FlowDirection.OUT, FlowDirection.UP]),
  towardRestDirs: new Set([FlowDirection.IN, FlowDirection.DOWN]),
});

const FLOW_RULES_BY_EXERCISE = Object.freeze({
  [Exercise.SQUAT]: VERTICAL_FLOW_RULES,
  [Exercise.PUSHUP]: VERTICAL_FLOW_RULES,
  [Exercise.JUMPING_JACK]: JUMPING_JACK_FLOW_RULES,
});

/**
 * Validasi transisi fase RepCounter menggunakan arah Optical Flow (I3).
 * Mengembalikan `true` (fallback aman ke Pose saja) apabila:
 * - validasi flow dimatikan,
 * - `flowResult` tidak ada atau `flowResult.valid !== true`, atau
 * - `flowResult` sudah kedaluwarsa melebihi `maxAgeMs`.
 *
 * @param {string} exercise
 * @param {string} fromPhase
 * @param {string} toPhase
 * @param {any} poseResult
 * @param {any} flowResult
 * @param {Object} [options]
 * @param {boolean} [options.enabled=true]
 * @param {number} [options.maxAgeMs]
 * @returns {boolean}
 */
export function validateTransitionWithFlow(
  exercise,
  fromPhase,
  toPhase,
  poseResult,
  flowResult,
  options = {},
) {
  if (options.enabled === false) return true;
  if (!flowResult || flowResult.valid !== true) return true;

  const maxAgeMs = options.maxAgeMs ?? CONFIG.flow.maxFlowAgeMs ?? 400;
  if (
    Number.isFinite(poseResult?.ts) &&
    Number.isFinite(flowResult.ts) &&
    poseResult.ts - flowResult.ts > maxAgeMs
  ) {
    return true;
  }

  const rules = FLOW_RULES_BY_EXERCISE[exercise];
  if (!rules) return true;

  const dir = flowResult.direction ?? FlowDirection.NONE;

  if (fromPhase === rules.incompleteCancelFrom && toPhase === rules.incompleteCancelTo) {
    return !rules.towardActiveDirs.has(dir);
  }
  if (rules.activeTargets.has(toPhase)) {
    return rules.towardActiveDirs.has(dir);
  }
  if (rules.restTargets.has(toPhase)) {
    return rules.towardRestDirs.has(dir);
  }
  return true;
}
