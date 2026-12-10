import { describe, it, expect, vi } from "vitest";
import { createEventBus } from "../src/core/eventBus.js";
import { Command, Events } from "../src/core/types.js";
import { createAudioModule } from "../src/modules/audio/audioModule.js";

function makeSineFrame(amplitude, length = 480) {
  const frame = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    frame[i] = amplitude * Math.sin((2 * Math.PI * 300 * i) / 16000);
  }
  return frame;
}

function createFakeHarness(options = {}) {
  const resultHandlers = new Set();
  const acceptedFrames = [];
  let retrieveFinalCalls = 0;
  let micFrameCallback = null;
  let clockMs = 1000;

  const engine = {
    load: vi.fn(async () => {
      if (options.failModel) throw new Error("Model 404 tidak ditemukan");
      return { loadTimeMs: 42, grammarActive: true };
    }),
    acceptWaveformFloat: vi.fn((frame) => {
      acceptedFrames.push(frame);
    }),
    retrieveFinalResult: vi.fn(() => {
      retrieveFinalCalls += 1;
    }),
    onResult: vi.fn((cb) => {
      resultHandlers.add(cb);
      return () => resultHandlers.delete(cb);
    }),
    onPartialResult: vi.fn(() => () => {}),
    dispose: vi.fn(),
    getStats: vi.fn(() => ({ ready: true, loadTimeMs: 42, grammarActive: true })),
  };

  const mic = {
    stop: vi.fn(async () => {}),
  };

  const micFactory = vi.fn(async ({ onFrame }) => {
    if (options.failMic) throw new Error("Izin mikrofon ditolak.");
    micFrameCallback = onFrame;
    return mic;
  });

  const bus = createEventBus();
  const statuses = [];

  const audio = createAudioModule({
    eventBus: bus,
    micFactory,
    engineFactory: () => engine,
    vadOptions: {
      calibrationFrames: 3,
      minRms: 0.02,
      multiplier: 2.5,
      frameMs: 30,
      hangoverMs: 60, // 2 frame hangover
    },
    preRollFrames: 2,
    commandCooldownMs: 500,
    now: () => clockMs,
    onStatus: (s) => statuses.push(s),
  });

  return {
    audio,
    bus,
    engine,
    mic,
    statuses,
    acceptedFrames,
    getRetrieveFinalCalls: () => retrieveFinalCalls,
    emitMicFrame: (frame) => micFrameCallback(frame, clockMs),
    emitAsrResult: (text) => {
      for (const fn of resultHandlers) fn(text);
    },
    advanceTime: (ms) => {
      clockMs += ms;
    },
  };
}

describe("AudioModule & event bus integration (B6)", () => {
  it("menggunakan VAD sebagai gerbang dan memancarkan Events.COMMAND untuk perintah valid", async () => {
    const h = createFakeHarness();
    const received = [];
    h.bus.on(Events.COMMAND, (payload) => received.push(payload));

    await h.audio.start();

    // 3 frame kalibrasi + 2 frame bising rendah -> tidak boleh masuk ke recognizer
    const quiet = makeSineFrame(0.005);
    for (let i = 0; i < 5; i += 1) h.emitMicFrame(quiet);
    expect(h.acceptedFrames).toHaveLength(0);

    // Ucapan keras -> pre-roll (2 frame) + frame aktif masuk ke recognizer
    const speech = makeSineFrame(0.2);
    h.emitMicFrame(speech);
    expect(h.acceptedFrames).toHaveLength(3);

    // Diam setelah bicara (2 frame hangover + 1 frame speech_end)
    h.emitMicFrame(quiet);
    h.emitMicFrame(quiet);
    h.emitMicFrame(quiet);
    expect(h.getRetrieveFinalCalls()).toBe(1);

    h.emitAsrResult("switch push up");
    expect(received).toHaveLength(1);
    expect(received[0]).toEqual({
      command: Command.SWITCH_PUSHUP,
      transcript: "switch push up",
      ts: 1000,
    });
  });

  it("mengabaikan perintah tak dikenal dan noise [unk] tanpa error", async () => {
    const h = createFakeHarness();
    const received = [];
    h.bus.on(Events.COMMAND, (payload) => received.push(payload));

    await h.audio.start();
    h.emitAsrResult("[unk]");
    h.emitAsrResult("random background chatter");
    expect(received).toHaveLength(0);
  });

  it("menahan noise ruangan berisik setelah kalibrasi sambil tetap meneruskan ucapan", async () => {
    const h = createFakeHarness();
    await h.audio.start();

    // Kalibrasi ruangan berisik (RMS ~0.04 -> threshold ~0.10)
    const roomNoise = makeSineFrame(0.056); // RMS ≈ 0.04
    for (let i = 0; i < 3; i += 1) h.emitMicFrame(roomNoise);

    // Fluktuasi bising di bawah threshold harus tertahan gerbang VAD
    h.emitMicFrame(makeSineFrame(0.08)); // RMS ≈ 0.056 < 0.10
    expect(h.acceptedFrames).toHaveLength(0);

    // Suara pengguna jelas di atas threshold (RMS ≈ 0.21)
    h.emitMicFrame(makeSineFrame(0.3));
    expect(h.acceptedFrames.length).toBeGreaterThan(0);
  });

  it("menerapkan cooldown agar perintah identik beruntun tidak terhitung ganda", async () => {
    const h = createFakeHarness();
    const received = [];
    h.bus.on(Events.COMMAND, (payload) => received.push(payload));

    await h.audio.start();
    h.emitAsrResult("start");
    h.advanceTime(200);
    h.emitAsrResult("start");
    expect(received).toHaveLength(1);

    h.advanceTime(600);
    h.emitAsrResult("start");
    expect(received).toHaveLength(2);
  });

  it("melaporkan status error secara aman saat izin mikrofon atau model gagal", async () => {
    const micErr = createFakeHarness({ failMic: true });
    await expect(micErr.audio.start()).rejects.toThrow(/Izin mikrofon ditolak/);
    expect(micErr.statuses.at(-1)?.state).toBe("error");

    const modelErr = createFakeHarness({ failModel: true });
    await expect(modelErr.audio.start()).rejects.toThrow(/Model 404/);
    expect(modelErr.statuses.at(-1)?.state).toBe("error");
  });

  it("mendukung preload background tanpa memuat ulang dan mempertahankan engine saat stop", async () => {
    const h = createFakeHarness();

    await Promise.all([h.audio.preload(), h.audio.preload()]);
    expect(h.engine.load).toHaveBeenCalledTimes(1);

    await h.audio.start();
    expect(h.engine.load).toHaveBeenCalledTimes(1);

    await h.audio.stop();
    expect(h.engine.dispose).not.toHaveBeenCalled();

    await h.audio.start();
    expect(h.engine.load).toHaveBeenCalledTimes(1);
  });
});
