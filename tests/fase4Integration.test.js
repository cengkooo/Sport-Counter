import { describe, it, expect, vi } from "vitest";
import { createEventBus } from "../src/core/eventBus.js";
import {
  Command,
  Events,
  Exercise,
  FlowDirection,
  emptyFlowResult,
  emptyPoseResult,
} from "../src/core/types.js";
import {
  createSessionManager,
  validateTransitionWithFlow,
  wireSessionBus,
} from "../src/logic/index.js";
import { createMicStream } from "../src/modules/audio/micStream.js";
import { createPoseModule, startCamera, stopCamera } from "../src/modules/pose/index.js";
import {
  computeEvaluationMetrics,
  safeVideoBasename,
  validateVideoFile,
} from "../src/ui/videoUploadHelper.js";

function makeSquatPose(angle, ts) {
  const p = emptyPoseResult(ts);
  p.valid = true;
  p.angles.kneeL = angle;
  p.angles.kneeR = angle;
  return p;
}

function makeFlow(direction, ts, valid = true) {
  const f = emptyFlowResult(ts);
  f.valid = valid;
  f.direction = direction;
  f.magnitude = valid && direction !== FlowDirection.NONE ? 2.0 : 0;
  return f;
}

describe("Validasi gabungan Pose + Optical Flow (I3)", () => {
  it("memvalidasi arah gerak per olahraga dan tetap fallback aman saat flow tidak valid/kedaluwarsa", () => {
    const pose = makeSquatPose(140, 1000);

    // Squat / Push-up: turun butuh DOWN, naik butuh UP
    expect(
      validateTransitionWithFlow(Exercise.SQUAT, "UP", "GOING_DOWN", pose, makeFlow(FlowDirection.DOWN, 950)),
    ).toBe(true);
    expect(
      validateTransitionWithFlow(Exercise.SQUAT, "UP", "GOING_DOWN", pose, makeFlow(FlowDirection.NONE, 950)),
    ).toBe(false);
    expect(
      validateTransitionWithFlow(Exercise.SQUAT, "UP", "GOING_DOWN", pose, makeFlow(FlowDirection.UP, 950)),
    ).toBe(false);
    expect(
      validateTransitionWithFlow(Exercise.PUSHUP, "BOTTOM", "GOING_UP", pose, makeFlow(FlowDirection.UP, 950)),
    ).toBe(true);

    // Pembatalan incomplete (GOING_DOWN -> UP) tetap diizinkan saat diam atau naik
    expect(
      validateTransitionWithFlow(Exercise.SQUAT, "GOING_DOWN", "UP", pose, makeFlow(FlowDirection.NONE, 950)),
    ).toBe(true);
    expect(
      validateTransitionWithFlow(Exercise.SQUAT, "GOING_DOWN", "UP", pose, makeFlow(FlowDirection.DOWN, 950)),
    ).toBe(false);

    // Jumping Jack: buka butuh OUT/UP, tutup butuh IN/DOWN
    expect(
      validateTransitionWithFlow(Exercise.JUMPING_JACK, "CLOSED", "OPENING", pose, makeFlow(FlowDirection.OUT, 950)),
    ).toBe(true);
    expect(
      validateTransitionWithFlow(Exercise.JUMPING_JACK, "CLOSED", "OPENING", pose, makeFlow(FlowDirection.UP, 950)),
    ).toBe(true);
    expect(
      validateTransitionWithFlow(Exercise.JUMPING_JACK, "OPEN", "CLOSING", pose, makeFlow(FlowDirection.IN, 950)),
    ).toBe(true);
    expect(
      validateTransitionWithFlow(Exercise.JUMPING_JACK, "OPEN", "CLOSING", pose, makeFlow(FlowDirection.OUT, 950)),
    ).toBe(false);

    // Fallback aman: null, valid=false, kedaluwarsa (> 400 ms), atau disabled -> true
    expect(validateTransitionWithFlow(Exercise.SQUAT, "UP", "GOING_DOWN", pose, null)).toBe(true);
    expect(
      validateTransitionWithFlow(Exercise.SQUAT, "UP", "GOING_DOWN", pose, makeFlow(FlowDirection.NONE, 950, false)),
    ).toBe(true);
    expect(
      validateTransitionWithFlow(Exercise.SQUAT, "UP", "GOING_DOWN", pose, makeFlow(FlowDirection.NONE, 200, true)),
    ).toBe(true);
    expect(
      validateTransitionWithFlow(
        Exercise.SQUAT,
        "UP",
        "GOING_DOWN",
        pose,
        makeFlow(FlowDirection.NONE, 950, true),
        { enabled: false },
      ),
    ).toBe(true);
  });

  it("SessionManager + wireSessionBus menahan jitter saat Flow NONE dan menghitung rep saat Flow cocok", () => {
    const bus = createEventBus();
    const feedback = { playBeep: vi.fn(), speak: vi.fn(), dispose: vi.fn() };
    const session = createSessionManager({ eventBus: bus, feedback });
    const bridge = wireSessionBus({ eventBus: bus, sessionManager: session });

    session.handleCommand(Command.START);

    // Flow diam (NONE) menahan transisi meski sudut Squat turun-naik (simulasi jitter)
    bus.emit(Events.FLOW, makeFlow(FlowDirection.NONE, 100));
    bus.emit(Events.POSE, makeSquatPose(170, 110));
    bus.emit(Events.FLOW, makeFlow(FlowDirection.NONE, 200));
    bus.emit(Events.POSE, makeSquatPose(90, 210));
    bus.emit(Events.FLOW, makeFlow(FlowDirection.NONE, 650));
    bus.emit(Events.POSE, makeSquatPose(170, 660));
    expect(session.getState().reps).toBe(0);

    // Dengan arah Flow DOWN lalu UP -> rep dihitung +1
    bus.emit(Events.FLOW, makeFlow(FlowDirection.DOWN, 1000));
    bus.emit(Events.POSE, makeSquatPose(90, 1010));
    bus.emit(Events.FLOW, makeFlow(FlowDirection.UP, 1500));
    bus.emit(Events.POSE, makeSquatPose(170, 1510));
    expect(session.getState().reps).toBe(1);

    // Mematikan validasi Flow membuat transisi Pose-only tetap berjalan walau Flow NONE
    session.setFlowValidation(false);
    bus.emit(Events.FLOW, makeFlow(FlowDirection.NONE, 2000));
    bus.emit(Events.POSE, makeSquatPose(90, 2010));
    bus.emit(Events.FLOW, makeFlow(FlowDirection.NONE, 2500));
    bus.emit(Events.POSE, makeSquatPose(170, 2510));
    expect(session.getState().reps).toBe(2);

    bridge.dispose();
  });
});

describe("Mode Upload Video & Evaluasi T3 (I4)", () => {
  it("memvalidasi MIME, ekstensi, traversal nama file, dan metrik Akurasi/MAE", () => {
    expect(safeVideoBasename("../../evil/squat_01.mp4")).toBe("squat_01.mp4");
    expect(safeVideoBasename("C:\\fakepath\\pushup.mov")).toBe("pushup.mov");

    expect(validateVideoFile({ name: "C:\\videos\\squat.mp4", type: "video/mp4", size: 1024 })).toEqual({
      ok: true,
      name: "squat.mp4",
    });
    expect(validateVideoFile({ name: "clip.webm", type: "video/webm", size: 512 })).toEqual({
      ok: true,
      name: "clip.webm",
    });
    expect(validateVideoFile({ name: "clip.mov", type: "", size: 512 })).toEqual({
      ok: true,
      name: "clip.mov",
    });

    expect(validateVideoFile({ name: "payload.html", type: "text/html", size: 100 }).ok).toBe(false);
    expect(validateVideoFile({ name: "script.js", type: "", size: 100 }).ok).toBe(false);
    expect(validateVideoFile({ name: "empty.mp4", type: "video/mp4", size: 0 }).ok).toBe(false);

    const m = computeEvaluationMetrics(9, 10);
    expect(m).toEqual({ predicted: 9, groundTruth: 10, absError: 1, accuracyPct: 90 });
  });
});

describe("Error Handling Perangkat Terputus di Tengah Sesi (I5)", () => {
  it("startCamera dan PoseModule menangani track kamera ended secara non-blocking", async () => {
    const listeners = {};
    const fakeTrack = {
      stop: vi.fn(),
      addEventListener: vi.fn((evt, fn) => {
        listeners[evt] = fn;
      }),
      removeEventListener: vi.fn(),
    };
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getVideoTracks: () => [fakeTrack],
    };
    const fakeVideo = { srcObject: null, play: vi.fn(async () => {}), videoWidth: 640, videoHeight: 480 };
    const fakeMediaDevices = { getUserMedia: vi.fn(async () => fakeStream) };

    const onEnded = vi.fn();
    await startCamera(fakeVideo, { width: 640, height: 480 }, fakeMediaDevices, onEnded);
    expect(listeners.ended).toBeTypeOf("function");

    // Simulasikan kamera terputus
    listeners.ended();
    expect(onEnded).toHaveBeenCalledTimes(1);
    stopCamera(fakeVideo);
    expect(fakeTrack.removeEventListener).toHaveBeenCalled();

    // Uji integrasi di PoseModule
    const unexpectedStops = [];
    const statuses = [];
    let disconnectTrigger = null;
    const pose = createPoseModule({
      video: { videoWidth: 640, videoHeight: 480, currentTime: 0 },
      landmarkerFactory: async () => ({ detectForVideo: () => ({ landmarks: [] }), close: vi.fn() }),
      cameraStarter: async (_v, _cfg, _md, onDisconnect) => {
        disconnectTrigger = onDisconnect;
        return { stream: fakeStream, width: 640, height: 480 };
      },
      cameraStopper: vi.fn(),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      onStatus: (s) => statuses.push(s),
      onUnexpectedStop: (msg) => unexpectedStops.push(msg),
    });

    await pose.start();
    expect(pose.isRunning()).toBe(true);
    disconnectTrigger();
    expect(pose.isRunning()).toBe(false);
    expect(unexpectedStops).toHaveLength(1);
    expect(statuses[statuses.length - 1].state).toBe("error");
  });

  it("createMicStream menangani track mikrofon ended tanpa crash", async () => {
    const audioTrackListeners = {};
    const fakeAudioTrack = {
      stop: vi.fn(),
      addEventListener: vi.fn((evt, fn) => {
        audioTrackListeners[evt] = fn;
      }),
      removeEventListener: vi.fn(),
    };
    const origNav = globalThis.navigator;
    const origAudioCtx = globalThis.AudioContext;
    const origWorkletNode = globalThis.AudioWorkletNode;

    try {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
          mediaDevices: {
            getUserMedia: vi.fn(async () => ({
              getTracks: () => [fakeAudioTrack],
              getAudioTracks: () => [fakeAudioTrack],
            })),
          },
        },
      });
      globalThis.AudioContext = class {
        constructor() {
          this.state = "running";
          this.sampleRate = 16000;
          this.destination = {};
          this.audioWorklet = { addModule: vi.fn(async () => {}) };
        }
        createMediaStreamSource() {
          return { connect: vi.fn(), disconnect: vi.fn() };
        }
        createGain() {
          return { gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() };
        }
        close() {
          return Promise.resolve();
        }
      };
      globalThis.AudioWorkletNode = class {
        constructor() {
          this.port = { onmessage: null };
        }
        connect() {}
        disconnect() {}
      };

      const errors = [];
      const mic = await createMicStream({
        onFrame: () => {},
        onError: (msg) => errors.push(msg),
      });

      expect(audioTrackListeners.ended).toBeTypeOf("function");
      await audioTrackListeners.ended();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain("Mikrofon terputus");
      await mic.stop();
    } finally {
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: origNav });
      globalThis.AudioContext = origAudioCtx;
      globalThis.AudioWorkletNode = origWorkletNode;
    }
  });
});
