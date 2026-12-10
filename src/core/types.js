// KONTRAK DATA antar modul (job 0.4). Ubah file ini hanya setelah disepakati berdua.

/** @readonly @enum {string} */
export const Exercise = Object.freeze({
  SQUAT: "squat",
  PUSHUP: "pushup",
  JUMPING_JACK: "jumpingJack",
});

/** @readonly @enum {string} */
export const SessionStatus = Object.freeze({
  IDLE: "IDLE",
  ACTIVE: "ACTIVE",
  PAUSED: "PAUSED",
});

/**
 * Perintah suara (bahasa Inggris):
 * start, pause, stop, resume, reset, "how many", "switch squat|push up|jumping jack"
 * @readonly @enum {string}
 */
export const Command = Object.freeze({
  START: "start",
  PAUSE: "pause",
  STOP: "stop",
  RESUME: "resume",
  RESET: "reset",
  HOW_MANY: "howMany",
  SWITCH_SQUAT: "switchSquat",
  SWITCH_PUSHUP: "switchPushup",
  SWITCH_JUMPING_JACK: "switchJumpingJack",
});

/** @readonly @enum {string} */
export const FlowDirection = Object.freeze({
  NONE: "none",
  UP: "up",
  DOWN: "down",
  OUT: "out",
  IN: "in",
});

/** Nama event di eventBus. */
export const Events = Object.freeze({
  POSE: "pose", // payload: PoseResult
  FLOW: "flow", // payload: FlowResult
  COMMAND: "command", // payload: { command: Command, transcript: string, ts: number }
  SESSION: "session", // payload: SessionState
  REP: "rep", // payload: { exercise: Exercise, count: number, ts: number }
});

/**
 * @typedef {Object} PoseResult
 * @property {boolean} valid          false jika landmark tidak terdeteksi / visibility rendah
 * @property {{kneeL:number|null, kneeR:number|null, elbowL:number|null, elbowR:number|null}} angles  derajat
 * @property {{
 *   handsToHead:number|null,
 *   feetApart:number|null,
 *   jumpingJackProgress:number|null,
 *   noseY:number|null,
 *   shoulderWidth:number|null
 * }} features  fitur pose ternormalisasi & metrik kalibrasi
 * @property {Array<{x:number,y:number,z:number,visibility:number}>|null} landmarks  (opsional, untuk overlay)
 * @property {number} ts              timestamp ms (performance.now())
 */
export function emptyPoseResult(ts = 0) {
  return {
    valid: false,
    angles: { kneeL: null, kneeR: null, elbowL: null, elbowR: null },
    features: {
      handsToHead: null,
      feetApart: null,
      jumpingJackProgress: null,
      noseY: null,
      shoulderWidth: null,
    },
    landmarks: null,
    ts,
  };
}

/**
 * @typedef {Object} FlowResult
 * @property {boolean} valid
 * @property {number} dx          rata-rata perpindahan horizontal (piksel/frame)
 * @property {number} dy          rata-rata perpindahan vertikal (positif = turun di layar)
 * @property {number} magnitude   rata-rata besar gerak
 * @property {FlowDirection} direction
 * @property {number} ts
 */
export function emptyFlowResult(ts = 0) {
  return { valid: false, dx: 0, dy: 0, magnitude: 0, direction: FlowDirection.NONE, ts };
}

/**
 * @typedef {Object} SessionState
 * @property {Exercise} exercise
 * @property {SessionStatus} status
 * @property {number} reps
 * @property {string} phase          fase gerakan saat ini, mis. "UP", "GOING_DOWN", "BOTTOM", "GOING_UP"
 * @property {Command|null} lastCommand
 * @property {boolean} calibrating
 * @property {number} calibrationProgress
 * @property {string|null} notice
 */
export function initialSessionState() {
  return {
    exercise: Exercise.SQUAT,
    status: SessionStatus.IDLE,
    reps: 0,
    phase: "UP",
    lastCommand: null,
    calibrating: false,
    calibrationProgress: 0,
    notice: null,
  };
}
