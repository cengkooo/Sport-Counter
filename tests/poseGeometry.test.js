import { describe, it, expect, vi } from "vitest";
import { createEventBus } from "../src/core/eventBus.js";
import { Events } from "../src/core/types.js";
import {
  LM,
  Smoother,
  angleDeg,
  cameraErrorMessage,
  computeJumpingJackFeatures,
  computePushupFeatures,
  createPoseModule,
  createPoseSmoother,
  extractRawPoseMetrics,
  jointAngle,
} from "../src/modules/pose/index.js";

function makeBlankLandmarks(overrides = {}) {
  const pts = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0,
  }));
  for (const [idx, val] of Object.entries(overrides)) {
    pts[Number(idx)] = { z: 0, visibility: 1, ...val };
  }
  return pts;
}

describe("Geometri Pose & Fitur (A3, A4, A6)", () => {
  it("menghitung sudut 90° dan 180° dengan koreksi aspek frame non-persegi", () => {
    // Dalam piksel 640x480: b=(320,240), a=(320,144) (delta y=-96), c=(416,240) (delta x=+96) -> tepat 90°
    const a = { x: 0.5, y: 0.3 };
    const b = { x: 0.5, y: 0.5 };
    const c = { x: 0.65, y: 0.5 };
    expect(angleDeg(a, b, c, 640, 480)).toBeCloseTo(90, 5);

    // Garis lurus vertikal -> 180°
    expect(angleDeg({ x: 0.5, y: 0.2 }, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0.8 }, 640, 480)).toBeCloseTo(180, 5);

    // Panjang vektor nol -> null
    expect(angleDeg({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5 }, 640, 480)).toBeNull();
  });

  it("jointAngle mengembalikan null jika visibility di bawah batas atau titik hilang", () => {
    const lm = makeBlankLandmarks({
      [LM.L_HIP]: { x: 0.5, y: 0.2, visibility: 0.9 },
      [LM.L_KNEE]: { x: 0.5, y: 0.5, visibility: 0.9 },
      [LM.L_ANKLE]: { x: 0.5, y: 0.8, visibility: 0.49 },
    });

    expect(jointAngle(lm, LM.L_HIP, LM.L_KNEE, LM.L_ANKLE, 640, 480, 0.5)).toBeNull();

    lm[LM.L_ANKLE].visibility = 0.8;
    expect(jointAngle(lm, LM.L_HIP, LM.L_KNEE, LM.L_ANKLE, 640, 480, 0.5)).toBeCloseTo(180, 5);
    expect(jointAngle(null, LM.L_HIP, LM.L_KNEE, LM.L_ANKLE, 640, 480)).toBeNull();
  });

  it("computePushupFeatures mengekstrak noseY dan shoulderWidth dalam piksel", () => {
    const lm = makeBlankLandmarks({
      [LM.NOSE]: { x: 0.5, y: 0.25, visibility: 0.95 },
      [LM.L_SHOULDER]: { x: 0.6, y: 0.4, visibility: 0.9 },
      [LM.R_SHOULDER]: { x: 0.4, y: 0.4, visibility: 0.9 },
    });

    const f = computePushupFeatures(lm, 640, 480);
    expect(f.noseY).toBeCloseTo(120, 5);
    expect(f.shoulderWidth).toBeCloseTo(128, 5);

    lm[LM.NOSE].visibility = 0.2;
    expect(computePushupFeatures(lm, 640, 480)).toEqual({ noseY: null, shoulderWidth: null });
  });

  it("computeJumpingJackFeatures membedakan posisi diam, hanya kaki, dan gerak penuh", () => {
    const baseCfg = { legLo: 0.7, legHi: 1.8, armLo: -0.7, armHi: 0.6 };

    // Posisi istirahat: kaki rapat (0.5x bahu), pergelangan tangan di bawah bahu
    const restLm = makeBlankLandmarks({
      [LM.L_SHOULDER]: { x: 0.6, y: 0.3 },
      [LM.R_SHOULDER]: { x: 0.4, y: 0.3 },
      [LM.L_HIP]: { x: 0.56, y: 0.6 },
      [LM.R_HIP]: { x: 0.44, y: 0.6 },
      [LM.L_WRIST]: { x: 0.62, y: 0.55 },
      [LM.R_WRIST]: { x: 0.38, y: 0.55 },
      [LM.L_ANKLE]: { x: 0.55, y: 0.9 },
      [LM.R_ANKLE]: { x: 0.45, y: 0.9 },
    });
    const restFeat = computeJumpingJackFeatures(restLm, 640, 480, baseCfg);
    expect(restFeat.jumpingJackProgress).toBeLessThan(0.15);

    // Kaki terbuka lebar (2.0x bahu), tapi tangan masih di bawah -> progres sekitar 0.5 (belum puncak)
    const legsOnlyLm = makeBlankLandmarks({
      [LM.L_SHOULDER]: { x: 0.6, y: 0.3 },
      [LM.R_SHOULDER]: { x: 0.4, y: 0.3 },
      [LM.L_HIP]: { x: 0.56, y: 0.6 },
      [LM.R_HIP]: { x: 0.44, y: 0.6 },
      [LM.L_WRIST]: { x: 0.62, y: 0.55 },
      [LM.R_WRIST]: { x: 0.38, y: 0.55 },
      [LM.L_ANKLE]: { x: 0.7, y: 0.9 },
      [LM.R_ANKLE]: { x: 0.3, y: 0.9 },
    });
    const legsOnlyFeat = computeJumpingJackFeatures(legsOnlyLm, 640, 480, baseCfg);
    expect(legsOnlyFeat.jumpingJackProgress).toBeGreaterThan(0.45);
    expect(legsOnlyFeat.jumpingJackProgress).toBeLessThan(0.6);

    // Kaki terbuka lebar + tangan di atas kepala -> progres ~1.0
    const openLm = makeBlankLandmarks({
      [LM.L_SHOULDER]: { x: 0.6, y: 0.3 },
      [LM.R_SHOULDER]: { x: 0.4, y: 0.3 },
      [LM.L_HIP]: { x: 0.56, y: 0.6 },
      [LM.R_HIP]: { x: 0.44, y: 0.6 },
      [LM.L_WRIST]: { x: 0.58, y: 0.08 },
      [LM.R_WRIST]: { x: 0.42, y: 0.08 },
      [LM.L_ANKLE]: { x: 0.7, y: 0.9 },
      [LM.R_ANKLE]: { x: 0.3, y: 0.9 },
    });
    const openFeat = computeJumpingJackFeatures(openLm, 640, 480, baseCfg);
    expect(openFeat.jumpingJackProgress).toBeGreaterThan(0.9);
  });
});

describe("Smoother & PoseModule (A1, A5, A7)", () => {
  it("Smoother menghaluskan nilai EMA dan menahan gap singkat hingga maxMissing", () => {
    const s = new Smoother(0.5, 2);
    expect(s.update(100)).toBe(100);
    expect(s.update(120)).toBe(110);
    expect(s.update(null)).toBe(110); // missing=1 <= 2
    expect(s.update(null)).toBe(110); // missing=2 <= 2
    expect(s.update(null)).toBeNull(); // missing=3 > 2 -> reset
    s.reset();
    expect(s.value).toBeNull();
  });

  it("createPoseSmoother membiarkan noseY mentah dan menghaluskan sudut serta progres JJ", () => {
    const lm = makeBlankLandmarks({
      [LM.NOSE]: { x: 0.5, y: 0.25 },
      [LM.L_SHOULDER]: { x: 0.6, y: 0.3 },
      [LM.R_SHOULDER]: { x: 0.4, y: 0.3 },
      [LM.L_HIP]: { x: 0.5, y: 0.4 },
      [LM.L_KNEE]: { x: 0.5, y: 0.6 },
      [LM.L_ANKLE]: { x: 0.5, y: 0.8 },
    });
    const raw = extractRawPoseMetrics(lm, 640, 480);
    const smoother = createPoseSmoother({ alpha: 0.5 });
    const out = smoother.smooth(raw);
    expect(out.valid).toBe(true);
    expect(out.angles.kneeL).toBeCloseTo(180, 5);
    expect(out.features.noseY).toBeCloseTo(120, 5);
  });

  it("cameraErrorMessage memetakan error browser ke pesan aman bahasa Indonesia", () => {
    expect(cameraErrorMessage({ name: "NotAllowedError" })).toContain("Izin kamera ditolak");
    expect(cameraErrorMessage({ name: "NotFoundError" })).toContain("tidak ditemukan");
    expect(cameraErrorMessage({ name: "NotReadableError" })).toContain("dipakai aplikasi lain");
  });

  it("createPoseModule memancarkan Events.POSE ke bus dan merekam log JSON A7", async () => {
    const bus = createEventBus();
    const emitted = [];
    bus.on(Events.POSE, (p) => emitted.push(p));

    const lm = makeBlankLandmarks({
      [LM.L_HIP]: { x: 0.5, y: 0.3 },
      [LM.L_KNEE]: { x: 0.5, y: 0.5 },
      [LM.L_ANKLE]: { x: 0.65, y: 0.5 },
    });

    let frameTime = 0;
    const fakeVideo = { videoWidth: 640, videoHeight: 480, currentTime: 0 };
    const fakeTrack = { stop: vi.fn() };
    let clock = 100;
    let rafQueue = [];

    const pose = createPoseModule({
      video: fakeVideo,
      canvas: null,
      eventBus: bus,
      landmarkerFactory: async () => ({
        detectForVideo: () => ({ landmarks: frameTime > 0.2 ? [] : [lm] }),
        close: vi.fn(),
      }),
      cameraStarter: async () => ({ stream: fakeTrack, width: 640, height: 480 }),
      cameraStopper: () => fakeTrack.stop(),
      requestFrame: (cb) => {
        rafQueue.push(cb);
        return rafQueue.length;
      },
      cancelFrame: () => {
        rafQueue = [];
      },
      now: () => clock,
    });

    await pose.start();
    expect(pose.isRunning()).toBe(true);

    pose.startRecording();
    frameTime = 0.1;
    fakeVideo.currentTime = frameTime;
    clock = 133;
    pose.processFrame(clock);

    frameTime = 0.3;
    fakeVideo.currentTime = frameTime;
    clock = 166;
    pose.processFrame(clock);

    const log = pose.stopRecording();
    expect(emitted).toHaveLength(2);
    expect(emitted[0].valid).toBe(true);
    expect(emitted[0].angles.kneeL).toBeCloseTo(90, 5);
    expect(emitted[1].valid).toBe(false);

    const parsed = JSON.parse(pose.buildPoseLogJson());
    expect(parsed).toHaveLength(2);
    expect(parsed[0].landmarks).toBeNull();
    expect(parsed[0].ts).toBe(133);

    pose.dispose();
    expect(pose.isRunning()).toBe(false);
    expect(fakeTrack.stop).toHaveBeenCalled();
  });

  it("membatasi buffer rekaman A7 pada maxRecordedFrames dan melaporkan delegate landmarker", async () => {
    const fakeVideo = { videoWidth: 640, videoHeight: 480, currentTime: 0 };
    const statuses = [];
    const pose = createPoseModule({
      video: fakeVideo,
      config: {
        pose: {
          smoothingAlpha: 0.4,
          angleMaxMissingFrames: 5,
          minVisibility: 0.5,
          maxRecordedFrames: 2,
        },
        exercises: { jumpingJack: { alpha: 0.5, legLo: 0.7, legHi: 1.8, armLo: -0.7, armHi: 0.6 } },
        camera: { width: 640, height: 480 },
      },
      landmarkerFactory: async () => ({
        __delegate: "GPU",
        detectForVideo: () => ({ landmarks: [] }),
        close: vi.fn(),
      }),
      cameraStarter: async () => ({ stream: null, width: 640, height: 480 }),
      cameraStopper: vi.fn(),
      requestFrame: () => 1,
      cancelFrame: vi.fn(),
      onStatus: (s) => statuses.push(s),
    });

    await pose.start();
    expect(pose.getDelegate()).toBe("GPU");
    expect(statuses.find((s) => s.state === "running")?.detail?.delegate).toBe("GPU");

    pose.startRecording();
    for (let i = 1; i <= 4; i += 1) {
      fakeVideo.currentTime = i * 0.1;
      pose.processFrame(i * 100);
    }

    expect(pose.getRecordedFrames()).toHaveLength(2);
    expect(pose.isRecording()).toBe(false);
    pose.dispose();
  });
});
