import { describe, it, expect, vi } from "vitest";
import { createEventBus } from "../src/core/eventBus.js";
import {
  Command,
  Events,
  Exercise,
  SessionStatus,
  emptyPoseResult,
} from "../src/core/types.js";
import { createAudioFeedback, createSessionManager } from "../src/logic/index.js";

function makeSquatPose(angle, ts) {
  const p = emptyPoseResult(ts);
  p.valid = true;
  p.angles.kneeL = angle;
  p.angles.kneeR = angle;
  return p;
}

function makePushupPose(noseY, ts, shoulderWidth = 100) {
  const p = emptyPoseResult(ts);
  p.valid = true;
  p.features.noseY = noseY;
  p.features.shoulderWidth = shoulderWidth;
  return p;
}

describe("SessionManager & AudioFeedback (B12)", () => {
  it("mengelola status IDLE/ACTIVE/PAUSED (PAUSE vs STOP), melanjutkan dengan START, dan emit Events", () => {
    const bus = createEventBus();
    const feedback = {
      playBeep: vi.fn(() => true),
      speak: vi.fn(() => true),
      dispose: vi.fn(),
    };
    const sessionEvents = [];
    const repEvents = [];
    bus.on(Events.SESSION, (s) => sessionEvents.push(s));
    bus.on(Events.REP, (r) => repEvents.push(r));

    const manager = createSessionManager({ eventBus: bus, feedback });

    // Saat IDLE, frame pose diabaikan
    manager.handlePose(makeSquatPose(170, 0));
    manager.handlePose(makeSquatPose(90, 300));
    manager.handlePose(makeSquatPose(170, 600));
    expect(manager.getState().reps).toBe(0);
    expect(feedback.playBeep).not.toHaveBeenCalled();

    // Start -> ACTIVE
    manager.handleCommand({ command: Command.START, transcript: "start", ts: 700 });
    expect(manager.getState().status).toBe(SessionStatus.ACTIVE);
    expect(feedback.speak).toHaveBeenCalledWith("Started");

    // Gerakan setengah jalan -> notice incomplete, reps tetap 0
    manager.handlePose(makeSquatPose(170, 750));
    manager.handlePose(makeSquatPose(135, 800));
    manager.handlePose(makeSquatPose(170, 850));
    expect(manager.getState().reps).toBe(0);
    expect(manager.getState().notice).toContain("kurang penuh");

    // 1 repetisi penuh saat ACTIVE -> +1 rep, beep, notice bersih, dan Events.REP
    manager.handlePose(makeSquatPose(170, 900));
    manager.handlePose(makeSquatPose(90, 1200));
    manager.handlePose(makeSquatPose(170, 1650));
    expect(manager.getState().reps).toBe(1);
    expect(manager.getState().notice).toBeNull();
    expect(feedback.playBeep).toHaveBeenCalledTimes(1);
    expect(repEvents).toEqual([{ exercise: Exercise.SQUAT, count: 1, ts: 1650 }]);

    // Pause -> PAUSED, pose diabaikan tetapi reps tetap 1
    manager.handleCommand(Command.PAUSE);
    expect(manager.getState().status).toBe(SessionStatus.PAUSED);
    expect(manager.getState().reps).toBe(1);
    expect(feedback.speak).toHaveBeenLastCalledWith("Paused");
    manager.handlePose(makeSquatPose(90, 1800));
    manager.handlePose(makeSquatPose(170, 2250));
    expect(manager.getState().reps).toBe(1);

    // Mengucapkan START ("mulai") dari PAUSED melanjutkan sesi tanpa reset reps
    manager.handleCommand(Command.START);
    expect(manager.getState().status).toBe(SessionStatus.ACTIVE);
    expect(manager.getState().reps).toBe(1);
    expect(feedback.speak).toHaveBeenLastCalledWith("Resumed");

    // Pause lalu Resume juga melanjutkan sesi
    manager.handleCommand(Command.PAUSE);
    manager.handleCommand(Command.RESUME);
    expect(manager.getState().status).toBe(SessionStatus.ACTIVE);
    manager.handleCommand(Command.HOW_MANY);
    expect(feedback.speak).toHaveBeenLastCalledWith("1 repetition");

    // Reset mengembalikan repetisi ke 0 tanpa mengubah status ACTIVE
    manager.handleCommand(Command.RESET);
    expect(manager.getState().reps).toBe(0);
    expect(manager.getState().status).toBe(SessionStatus.ACTIVE);
    expect(feedback.speak).toHaveBeenLastCalledWith("Reset to zero");

    // Stop berhenti total -> IDLE dan reps kembali 0
    manager.handlePose(makeSquatPose(90, 2400));
    manager.handlePose(makeSquatPose(170, 2900));
    expect(manager.getState().reps).toBe(1);
    manager.handleCommand(Command.STOP);
    expect(manager.getState().status).toBe(SessionStatus.IDLE);
    expect(manager.getState().reps).toBe(0);
    expect(feedback.speak).toHaveBeenLastCalledWith("Stopped");
    expect(sessionEvents.length).toBeGreaterThan(0);
  });

  it("mengganti olahraga dan menjalankan kalibrasi Push-up tampak depan", () => {
    const bus = createEventBus();
    const feedback = { playBeep: vi.fn(), speak: vi.fn() };
    const manager = createSessionManager({ eventBus: bus, feedback });

    manager.handleCommand(Command.START);
    manager.handlePose(makeSquatPose(170, 0));
    manager.handlePose(makeSquatPose(90, 300));
    manager.handlePose(makeSquatPose(170, 750));
    expect(manager.getState().reps).toBe(1);

    manager.handleCommand(Command.SWITCH_PUSHUP);
    expect(manager.getState().exercise).toBe(Exercise.PUSHUP);
    expect(manager.getState().reps).toBe(0);
    expect(manager.getState().phase).toBe("CALIBRATING");
    expect(manager.getState().calibrating).toBe(true);
    expect(feedback.speak).toHaveBeenLastCalledWith("Switched to push up");

    // 20 frame kalibrasi posisi atas (noseY=120, shoulderWidth=100)
    for (let i = 0; i < 20; i += 1) {
      manager.handlePose(makePushupPose(120, 1000 + i * 33));
    }
    expect(manager.getState().calibrating).toBe(false);
    expect(manager.getState().phase).toBe("UP");

    // Turun hidung ke 175 px -> naik kembali ke 120 px (perlu beberapa frame EMA)
    for (let i = 0; i < 6; i += 1) {
      manager.handlePose(makePushupPose(175, 2000 + i * 33));
    }
    for (let i = 0; i < 8; i += 1) {
      manager.handlePose(makePushupPose(120, 2500 + i * 33));
    }
    expect(manager.getState().reps).toBe(1);

    manager.handleCommand(Command.SWITCH_JUMPING_JACK);
    expect(manager.getState().exercise).toBe(Exercise.JUMPING_JACK);
    expect(manager.getState().phase).toBe("CLOSED");
    expect(feedback.speak).toHaveBeenLastCalledWith("Switched to jumping jack");

    manager.handleCommand(Command.SWITCH_SQUAT);
    expect(manager.getState().exercise).toBe(Exercise.SQUAT);
    expect(manager.getState().phase).toBe("UP");
  });

  it("createAudioFeedback memutar beep Web Audio dan speechSynthesis dengan aman", async () => {
    const osc = {
      type: "",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const gain = {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    };
    const fakeCtx = {
      state: "suspended",
      currentTime: 1,
      destination: {},
      resume: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      createOscillator: vi.fn(() => osc),
      createGain: vi.fn(() => gain),
    };
    const fakeSpeech = {
      cancel: vi.fn(),
      speak: vi.fn(),
    };
    class FakeUtterance {
      constructor(text) {
        this.text = text;
      }
    }

    const fb = createAudioFeedback({
      audioCtxFactory: () => fakeCtx,
      speechSynth: fakeSpeech,
      UtteranceClass: FakeUtterance,
    });

    expect(fb.playBeep()).toBe(true);
    expect(fakeCtx.resume).toHaveBeenCalledTimes(1);
    expect(osc.start).toHaveBeenCalledWith(1);

    expect(fb.speak("3 repetitions")).toBe(true);
    expect(fakeSpeech.cancel).toHaveBeenCalledTimes(1);
    expect(fakeSpeech.speak).toHaveBeenCalledTimes(1);

    await fb.dispose();
    expect(fakeCtx.close).toHaveBeenCalledTimes(1);
  });
});
