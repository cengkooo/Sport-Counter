import { describe, it, expect, vi } from "vitest";
import { createEventBus } from "../src/core/eventBus.js";
import {
  Command,
  Events,
  Exercise,
  FlowDirection,
  SessionStatus,
  emptyFlowResult,
  emptyPoseResult,
} from "../src/core/types.js";
import { createSessionManager, wireSessionBus } from "../src/logic/index.js";
import { createAudioModule } from "../src/modules/audio/audioModule.js";

function emitSquatRep(bus, startTs) {
  const seq = [
    { angle: 170, ts: startTs },
    { angle: 90, ts: startTs + 300 },
    { angle: 170, ts: startTs + 700 },
  ];
  for (const item of seq) {
    const pose = emptyPoseResult(item.ts);
    pose.valid = true;
    pose.angles.kneeL = item.angle;
    pose.angles.kneeR = item.angle;
    bus.emit(Events.POSE, pose);
  }
}

describe("Integrasi AudioModule + SessionManager via event bus (I2)", () => {
  it("mengontrol start, pause, resume, stop, reset, how many, dan switch exercise secara end-to-end", () => {
    const bus = createEventBus();
    let clockMs = 1000;

    const feedback = {
      playBeep: vi.fn(() => true),
      speak: vi.fn(() => true),
      dispose: vi.fn(),
    };

    const audio = createAudioModule({
      eventBus: bus,
      micFactory: async () => ({ stop: async () => {} }),
      engineFactory: () => ({
        load: async () => ({ loadTimeMs: 1, grammarActive: true }),
        acceptWaveformFloat: () => {},
        retrieveFinalResult: () => {},
        onResult: () => () => {},
        onPartialResult: () => () => {},
        dispose: () => {},
        getStats: () => ({ ready: true }),
      }),
      now: () => clockMs,
    });

    const session = createSessionManager({
      eventBus: bus,
      feedback,
      now: () => clockMs,
    });

    const bridge = wireSessionBus({ eventBus: bus, sessionManager: session });

    const sessionUpdates = [];
    const repUpdates = [];
    bus.on(Events.SESSION, (s) => sessionUpdates.push(s));
    bus.on(Events.REP, (r) => repUpdates.push(r));

    // Pose saat IDLE tidak dihitung
    emitSquatRep(bus, 100);
    expect(session.getState().reps).toBe(0);

    // "start" -> ACTIVE -> hitung 1 squat
    audio.handleTranscript("start");
    expect(session.getState().status).toBe(SessionStatus.ACTIVE);
    emitSquatRep(bus, 1000);
    expect(session.getState().reps).toBe(1);
    expect(repUpdates).toHaveLength(1);
    expect(feedback.playBeep).toHaveBeenCalledTimes(1);

    // "pause" -> PAUSED -> pose tidak menambah hitungan
    clockMs += 1000;
    audio.handleTranscript("pause");
    expect(session.getState().status).toBe(SessionStatus.PAUSED);
    emitSquatRep(bus, 2000);
    expect(session.getState().reps).toBe(1);

    // "start" dari PAUSED -> ACTIVE -> hitung squat ke-2
    clockMs += 1000;
    audio.handleTranscript("start");
    expect(session.getState().status).toBe(SessionStatus.ACTIVE);
    emitSquatRep(bus, 3000);
    expect(session.getState().reps).toBe(2);

    // "how many" -> TTS mengumumkan 2 repetitions
    clockMs += 1000;
    audio.handleTranscript("how many");
    expect(feedback.speak).toHaveBeenLastCalledWith("2 repetitions");

    // "pause" lalu "resume" -> tetap ACTIVE dan reps tetap 2
    clockMs += 1000;
    audio.handleTranscript("pause");
    clockMs += 1000;
    audio.handleTranscript("resume");
    expect(session.getState().status).toBe(SessionStatus.ACTIVE);
    expect(session.getState().reps).toBe(2);

    // "stop" -> berhenti total -> IDLE dan reps menjadi 0
    clockMs += 1000;
    audio.handleTranscript("stop");
    expect(session.getState().status).toBe(SessionStatus.IDLE);
    expect(session.getState().reps).toBe(0);

    // "start" lagi -> ACTIVE, lalu "switch push up", "switch jumping jack", "switch squat", & "reset"
    clockMs += 1000;
    audio.handleTranscript("start");
    clockMs += 1000;
    audio.handleTranscript("switch push up");
    expect(session.getState().exercise).toBe(Exercise.PUSHUP);
    expect(session.getState().reps).toBe(0);
    expect(session.getState().lastCommand).toBe(Command.SWITCH_PUSHUP);

    clockMs += 1000;
    audio.handleTranscript("switch jumping jack");
    expect(session.getState().exercise).toBe(Exercise.JUMPING_JACK);

    clockMs += 1000;
    audio.handleTranscript("switch squat");
    expect(session.getState().exercise).toBe(Exercise.SQUAT);

    emitSquatRep(bus, 5000);
    expect(session.getState().reps).toBe(1);

    clockMs += 1000;
    audio.handleTranscript("reset");
    expect(session.getState().reps).toBe(0);
    expect(session.getState().status).toBe(SessionStatus.ACTIVE);

    // FlowResult terbaru ikut tercatat oleh bridge untuk koordinasi I3
    const flow = emptyFlowResult(6000);
    flow.valid = true;
    flow.direction = FlowDirection.UP;
    bus.emit(Events.FLOW, flow);
    expect(bridge.getLatestFlow()).toEqual(flow);

    // Ucapan tidak dikenal tidak memicu perubahan state
    const beforeCount = sessionUpdates.length;
    audio.handleTranscript("unrelated random phrase");
    expect(sessionUpdates.length).toBe(beforeCount);

    bridge.dispose();
  });
});
