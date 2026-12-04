import { Exercise } from "../core/types.js";
import { JumpingJackCounter } from "./jumpingJackCounter.js";
import { PushupCounter } from "./pushupCounter.js";
import { SquatCounter } from "./squatCounter.js";

/**
 * Buat instance counter sesuai enum Exercise.
 * @param {string} exercise
 * @param {Object} [options]
 */
export function createExerciseCounter(exercise, options = {}) {
  switch (exercise) {
    case Exercise.SQUAT:
      return new SquatCounter(options);
    case Exercise.PUSHUP:
      return new PushupCounter(options);
    case Exercise.JUMPING_JACK:
      return new JumpingJackCounter(options);
    default:
      throw new RangeError(`Olahraga tidak dikenal: ${exercise}`);
  }
}

export { RepCounter } from "./repCounter.js";
export { SquatCounter } from "./squatCounter.js";
export { PushupCounter } from "./pushupCounter.js";
export { JumpingJackCounter } from "./jumpingJackCounter.js";
export { createAudioFeedback } from "./audioFeedback.js";
export { createSessionManager } from "./sessionManager.js";
export { wireSessionBus } from "./sessionBridge.js";
