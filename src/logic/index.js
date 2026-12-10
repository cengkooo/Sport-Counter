import { CONFIG } from "../core/config.js";
import { Exercise } from "../core/types.js";
import { validateTransitionWithFlow } from "./flowValidator.js";
import { JumpingJackCounter } from "./jumpingJackCounter.js";
import { PushupCounter } from "./pushupCounter.js";
import { SquatCounter } from "./squatCounter.js";

/**
 * Buat instance counter sesuai enum Exercise.
 * Secara bawaan memasang validator gabungan Pose + Optical Flow (I3)
 * yang otomatis fallback ke Pose saja bila FlowResult tidak tersedia/tidak valid.
 *
 * @param {string} exercise
 * @param {Object} [options]
 */
export function createExerciseCounter(exercise, options = {}) {
  const useFlow = options.useFlowValidation ?? CONFIG.exercises.useFlowValidation ?? true;
  const counterOptions = { ...options };
  if (!counterOptions.canTransition && useFlow) {
    counterOptions.canTransition = (fromPhase, toPhase, poseResult, flowResult) =>
      validateTransitionWithFlow(exercise, fromPhase, toPhase, poseResult, flowResult);
  }

  switch (exercise) {
    case Exercise.SQUAT:
      return new SquatCounter(counterOptions);
    case Exercise.PUSHUP:
      return new PushupCounter(counterOptions);
    case Exercise.JUMPING_JACK:
      return new JumpingJackCounter(counterOptions);
    default:
      throw new RangeError(`Olahraga tidak dikenal: ${exercise}`);
  }
}

export { RepCounter } from "./repCounter.js";
export { SquatCounter } from "./squatCounter.js";
export { PushupCounter } from "./pushupCounter.js";
export { JumpingJackCounter } from "./jumpingJackCounter.js";
export { validateTransitionWithFlow } from "./flowValidator.js";
export { createAudioFeedback } from "./audioFeedback.js";
export { createSessionManager } from "./sessionManager.js";
export { wireSessionBus } from "./sessionBridge.js";
