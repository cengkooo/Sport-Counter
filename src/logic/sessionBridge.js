import { bus as defaultBus } from "../core/eventBus.js";
import { Events } from "../core/types.js";

/**
 * Hubungkan event bus ke SessionManager (I2):
 * - Events.COMMAND -> sessionManager.handleCommand
 * - Events.FLOW -> simpan FlowResult terbaru untuk koordinasi validasi I3
 * - Events.POSE -> sessionManager.handlePose(poseResult, latestFlow)
 *
 * @param {Object} options
 * @param {{ on: Function }} [options.eventBus]
 * @param {{ handleCommand: Function, handlePose: Function }} options.sessionManager
 * @returns {{ dispose: () => void, getLatestFlow: () => any }}
 */
export function wireSessionBus(options) {
  const eventBus = options?.eventBus ?? defaultBus;
  const sessionManager = options?.sessionManager;
  if (!sessionManager) {
    throw new TypeError("wireSessionBus memerlukan instance sessionManager.");
  }

  let latestFlow = null;

  const unsubCommand = eventBus.on(Events.COMMAND, (payload) => {
    sessionManager.handleCommand(payload);
  });

  const unsubFlow = eventBus.on(Events.FLOW, (flowResult) => {
    latestFlow = flowResult ?? null;
  });

  const unsubPose = eventBus.on(Events.POSE, (poseResult) => {
    sessionManager.handlePose(poseResult, latestFlow);
  });

  function dispose() {
    unsubCommand();
    unsubFlow();
    unsubPose();
    latestFlow = null;
  }

  return {
    dispose,
    getLatestFlow: () => latestFlow,
  };
}
