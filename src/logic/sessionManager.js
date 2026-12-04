import { bus as defaultBus } from "../core/eventBus.js";
import {
  Command,
  Events,
  Exercise,
  SessionStatus,
  initialSessionState,
} from "../core/types.js";
import { createAudioFeedback } from "./audioFeedback.js";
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
  let counter = counterFactory(state.exercise);
  state.phase = counter.phase;

  function getState() {
    return { ...state };
  }

  function emitSession() {
    eventBus.emit(Events.SESSION, getState());
  }

  function switchExercise(nextExercise) {
    state.exercise = nextExercise;
    counter = counterFactory(nextExercise);
    state.reps = 0;
    state.phase = counter.phase;
    emitSession();
    feedback.speak(`Switched to ${EXERCISE_SPOKEN_NAME[nextExercise] ?? nextExercise}`);
  }

  /**
   * Tangani perintah suara (baik objek payload Events.COMMAND maupun string Command langsung).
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
          state.reps = 0;
          state.phase = counter.phase;
          state.status = SessionStatus.ACTIVE;
          emitSession();
          feedback.speak("Started");
        } else if (state.status === SessionStatus.PAUSED) {
          state.status = SessionStatus.ACTIVE;
          emitSession();
          feedback.speak("Resumed");
        } else {
          emitSession();
        }
        break;

      case Command.STOP:
        if (state.status === SessionStatus.ACTIVE) {
          state.status = SessionStatus.PAUSED;
          emitSession();
          feedback.speak("Paused");
        } else {
          emitSession();
        }
        break;

      case Command.RESUME:
        if (state.status !== SessionStatus.ACTIVE) {
          state.status = SessionStatus.ACTIVE;
          emitSession();
          feedback.speak("Resumed");
        } else {
          emitSession();
        }
        break;

      case Command.RESET:
        counter.reset();
        state.reps = 0;
        state.phase = counter.phase;
        emitSession();
        feedback.speak("Reset to zero");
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
    if (res.phaseChanged || res.repAdded) {
      state.phase = res.phase;
      state.reps = res.reps;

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
    state.reps = initial.reps;
    state.lastCommand = initial.lastCommand;
    counter = counterFactory(state.exercise);
    state.phase = counter.phase;
    emitSession();
  }

  async function dispose() {
    await feedback.dispose?.();
  }

  return {
    handleCommand,
    handlePose,
    getState,
    reset,
    dispose,
  };
}
