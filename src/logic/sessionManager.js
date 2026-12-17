import { CONFIG } from "../core/config.js";
import { bus as defaultBus } from "../core/eventBus.js";
import {
  Command,
  Events,
  Exercise,
  SessionStatus,
  initialSessionState,
} from "../core/types.js";
import { createAudioFeedback } from "./audioFeedback.js";
import { validateTransitionWithFlow } from "./flowValidator.js";
import { createExerciseCounter } from "./index.js";

const EXERCISE_SPOKEN_NAME = Object.freeze({
  [Exercise.SQUAT]: "squat",
  [Exercise.PUSHUP]: "push up",
  [Exercise.JUMPING_JACK]: "jumping jack",
});

const SWITCH_COMMAND_TO_EXERCISE = Object.freeze({
  [Command.SWITCH_SQUAT]: Exercise.SQUAT,
  [Command.SWITCH_PUSHUP]: Exercise.PUSHUP,
  [Command.SWITCH_JUMPING_JACK]: Exercise.JUMPING_JACK,
});

const CALIBRATION_NOTICE = "Tahan posisi atas (lengan lurus) untuk kalibrasi.";

/**
 * Pengelola sesi latihan (IDLE / ACTIVE / PAUSED), perpindahan olahraga,
 * pembaruan repetisi via counter aktif, serta feedback audio (beep + speechSynthesis).
 *
 * @param {Object} [options]
 * @param {{ emit: (event: string, payload: any) => void }} [options.eventBus]
 * @param {{ playBeep: Function, speak: Function, dispose?: Function }} [options.feedback]
 * @param {(exercise: string) => any} [options.counterFactory]
 * @param {() => number} [options.now]
 */
export function createSessionManager(options = {}) {
  const eventBus = options.eventBus ?? defaultBus;
  const feedback = options.feedback ?? createAudioFeedback();
  const counterFactory = options.counterFactory ?? createExerciseCounter;
  const now = options.now ?? (() => performance.now());

  const state = initialSessionState();
  let flowValidationEnabled =
    options.flowValidationEnabled ?? CONFIG.exercises.useFlowValidation ?? true;

  function buildCounter(exercise) {
    return counterFactory(exercise, {
      canTransition: (fromPhase, toPhase, poseResult, flowResult) =>
        validateTransitionWithFlow(exercise, fromPhase, toPhase, poseResult, flowResult, {
          enabled: flowValidationEnabled,
        }),
    });
  }

  let counter = buildCounter(state.exercise);

  function syncFromCounter(nextNotice) {
    state.reps = counter.reps;
    state.phase = counter.phase;
    state.calibrating = counter.isCalibrating?.() ?? false;
    state.calibrationProgress =
      counter.getCalibrationProgress?.() ?? (state.calibrating ? 0 : 100);
    if (nextNotice !== undefined) {
      state.notice = nextNotice;
    }
  }

  syncFromCounter(null);

  function getState() {
    return { ...state };
  }

  function emitSession() {
    eventBus.emit(Events.SESSION, getState());
  }

  function switchExercise(nextExercise) {
    state.exercise = nextExercise;
    counter = buildCounter(nextExercise);
    const calibratingNow = counter.isCalibrating?.() ?? false;
    const nextNotice =
      calibratingNow && state.status === SessionStatus.ACTIVE ? CALIBRATION_NOTICE : null;
    syncFromCounter(nextNotice);
    // Nama olahraga hanya ditampilkan di layar, TIDAK diucapkan: kalimat berisi
    // nama olahraga ("switched to push up") mudah tertangkap kembali oleh mikrofon
    // dan memicu perintah switch berulang tanpa henti.
    if (!nextNotice) {
      state.notice = `Olahraga aktif: ${EXERCISE_SPOKEN_NAME[nextExercise] ?? nextExercise}.`;
    }
    emitSession();
    feedback.speak("Mode changed");
  }

  /**
   * Tangani perintah suara maupun tombol UI lewat satu pintu.
   * @param {{ command: string, transcript?: string, ts?: number } | string} payload
   */
  function handleCommand(payload) {
    const command = typeof payload === "string" ? payload : payload?.command;
    if (!command) return getState();

    state.lastCommand = command;

    if (command in SWITCH_COMMAND_TO_EXERCISE) {
      switchExercise(SWITCH_COMMAND_TO_EXERCISE[command]);
      return getState();
    }

    switch (command) {
      case Command.START:
        if (state.status === SessionStatus.IDLE) {
          counter.reset();
          state.status = SessionStatus.ACTIVE;
          const calibratingNow = counter.isCalibrating?.() ?? false;
          syncFromCounter(calibratingNow ? CALIBRATION_NOTICE : null);
          emitSession();
          feedback.speak("Counting");
        } else if (state.status === SessionStatus.PAUSED) {
          state.status = SessionStatus.ACTIVE;
          state.notice = null;
          emitSession();
          feedback.speak("Active");
        } else {
          emitSession();
        }
        break;

      case Command.PAUSE:
        if (state.status === SessionStatus.ACTIVE) {
          state.status = SessionStatus.PAUSED;
          state.notice = "Sesi dijeda. Ucapkan 'start' atau 'resume' untuk lanjut.";
          emitSession();
          feedback.speak("Waiting");
        } else {
          state.notice = "Tidak ada sesi yang sedang berjalan.";
          emitSession();
        }
        break;

      case Command.RESUME:
        if (state.status === SessionStatus.PAUSED) {
          state.status = SessionStatus.ACTIVE;
          state.notice = null;
          emitSession();
          feedback.speak("Active");
        } else if (state.status === SessionStatus.IDLE) {
          state.notice = "Sesi belum dimulai. Ucapkan 'start' untuk mulai.";
          emitSession();
        } else {
          emitSession();
        }
        break;

      case Command.STOP:
        if (
          state.status === SessionStatus.ACTIVE ||
          state.status === SessionStatus.PAUSED
        ) {
          counter.reset();
          state.status = SessionStatus.IDLE;
          syncFromCounter("Sesi dihentikan.");
          emitSession();
          feedback.speak("Finished");
        } else {
          state.notice = "Sesi sudah berhenti.";
          emitSession();
        }
        break;

      case Command.RESET:
        counter.reset();
        syncFromCounter("Hitungan di-reset.");
        emitSession();
        feedback.speak("Cleared");
        break;

      case Command.HOW_MANY: {
        emitSession();
        const unit = state.reps === 1 ? "repetition" : "repetitions";
        feedback.speak(`${state.reps} ${unit}`);
        break;
      }

      default:
        break;
    }

    return getState();
  }

  /**
   * Proses frame PoseResult (dan FlowResult opsional) ketika sesi berstatus ACTIVE.
   * @param {any} poseResult
   * @param {any} [flowResult=null]
   * @returns {{ counted: boolean, state: any }}
   */
  function handlePose(poseResult, flowResult = null) {
    if (state.status !== SessionStatus.ACTIVE) {
      return { counted: false, state: getState() };
    }

    const res = counter.update(poseResult, flowResult);
    const nextCalibrating = Boolean(res.calibrating);
    const nextCalibProgress = Number.isFinite(res.calibrationProgress)
      ? res.calibrationProgress
      : nextCalibrating
        ? 0
        : 100;

    let nextNotice = state.notice;
    if (res.repAdded) {
      nextNotice = null;
    } else if (res.incomplete) {
      nextNotice = "Gerakan kurang penuh, tidak dihitung.";
    } else if (nextCalibrating) {
      nextNotice = CALIBRATION_NOTICE;
    } else if (state.calibrating && !nextCalibrating) {
      nextNotice = "Kalibrasi selesai. Silakan mulai gerakan.";
    }

    const changed =
      res.phaseChanged ||
      res.repAdded ||
      res.incomplete ||
      nextCalibrating !== state.calibrating ||
      nextCalibProgress !== state.calibrationProgress ||
      nextNotice !== state.notice;

    if (changed) {
      state.phase = res.phase;
      state.reps = res.reps;
      state.calibrating = nextCalibrating;
      state.calibrationProgress = nextCalibProgress;
      state.notice = nextNotice;

      if (res.repAdded) {
        feedback.playBeep();
        eventBus.emit(Events.REP, {
          exercise: state.exercise,
          count: state.reps,
          ts: Number.isFinite(poseResult?.ts) ? poseResult.ts : now(),
        });
      }

      emitSession();
    }

    return { counted: res.repAdded, state: getState() };
  }

  function reset() {
    const initial = initialSessionState();
    state.exercise = initial.exercise;
    state.status = initial.status;
    state.lastCommand = initial.lastCommand;
    counter = buildCounter(state.exercise);
    syncFromCounter(null);
    emitSession();
  }

  function setFlowValidation(enabled) {
    flowValidationEnabled = Boolean(enabled);
  }

  function isFlowValidationEnabled() {
    return flowValidationEnabled;
  }

  async function dispose() {
    await feedback.dispose?.();
  }

  return {
    handleCommand,
    handlePose,
    getState,
    reset,
    setFlowValidation,
    isFlowValidationEnabled,
    dispose,
  };
}
