import { describe, it, expect, vi, beforeEach } from "vitest";
import { createEventBus } from "../src/core/eventBus.js";
import { Events, FlowDirection } from "../src/core/types.js";
import {
  classifyFlowDirection,
  createFlowModule,
  loadOpenCv,
  resetOpenCvLoaderCache,
  summarizeOpticalFlow,
} from "../src/modules/flow/index.js";

function makeFlowField(width, height, fillFn) {
  const data = new Float32Array(width * height * 2);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [vx, vy] = fillFn(x, y);
      const idx = (y * width + x) * 2;
      data[idx] = vx;
      data[idx + 1] = vy;
    }
  }
  return data;
}

function createFakeCvHarness(flowFillFn, opts = {}) {
  let createdMats = 0;
  let deletedMats = 0;
  const width = opts.width ?? 16;
  const height = opts.height ?? 12;

  class FakeMat {
    constructor(data = null) {
      this.id = ++createdMats;
      this.deleted = false;
      this.data32F = data;
    }
    delete() {
      if (!this.deleted) {
        this.deleted = true;
        deletedMats += 1;
      }
    }
  }

  const fakeCv = {
    COLOR_RGBA2GRAY: 1,
    Mat: FakeMat,
    matFromImageData: vi.fn(() => new FakeMat()),
    cvtColor: vi.fn(),
    calcOpticalFlowFarneback: vi.fn((_prev, _curr, outMat) => {
      if (opts.throwOnFarneback) {
        throw new Error("Simulasi error Farneback");
      }
      outMat.data32F = makeFlowField(width, height, flowFillFn);
    }),
  };

  return {
    fakeCv,
    getStats: () => ({ createdMats, deletedMats }),
  };
}

describe("FlowAnalyzer (A9, A10)", () => {
  it("mengabaikan kondisi diam, noise rendah, dan cahaya berubah tipis", () => {
    const quiet = makeFlowField(20, 20, () => [0.08, -0.05]);
    const resQuiet = summarizeOpticalFlow(quiet, 20, 20, { magnitudeThreshold: 0.3 });
    expect(resQuiet.direction).toBe(FlowDirection.NONE);
    expect(resQuiet.magnitude).toBe(0);

    // Hanya 1 piksel ber-noise (0.25% < minActiveRatio 1.5%) -> tetap NONE
    const sparseNoise = makeFlowField(20, 20, (x, y) => (x === 0 && y === 0 ? [3.0, 3.0] : [0, 0]));
    const resNoise = summarizeOpticalFlow(sparseNoise, 20, 20, {
      magnitudeThreshold: 0.3,
      minActiveRatio: 0.015,
    });
    expect(resNoise.direction).toBe(FlowDirection.NONE);
  });

  it("mendeteksi arah vertikal DOWN dan UP untuk Squat/Push-up", () => {
    const downField = makeFlowField(20, 20, () => [0.05, 1.8]);
    const resDown = summarizeOpticalFlow(downField, 20, 20);
    expect(resDown.direction).toBe(FlowDirection.DOWN);
    expect(resDown.dy).toBeCloseTo(1.8, 4);

    const upField = makeFlowField(20, 20, () => [-0.04, -2.1]);
    const resUp = summarizeOpticalFlow(upField, 20, 20);
    expect(resUp.direction).toBe(FlowDirection.UP);
    expect(resUp.dy).toBeCloseTo(-2.1, 4);
  });

  it("mendeteksi arah radial OUT dan IN untuk Jumping Jack serta menolak geser kamera horizontal", () => {
    // Kiri bergerak ke kiri (-2.0), kanan bergerak ke kanan (+2.0) -> OUT
    const outField = makeFlowField(20, 20, (x) => [x < 10 ? -2.0 : 2.0, -0.3]);
    expect(summarizeOpticalFlow(outField, 20, 20).direction).toBe(FlowDirection.OUT);

    // Kiri bergerak ke kanan (+2.0), kanan bergerak ke kiri (-2.0) -> IN
    const inField = makeFlowField(20, 20, (x) => [x < 10 ? 2.0 : -2.0, 0.3]);
    expect(summarizeOpticalFlow(inField, 20, 20).direction).toBe(FlowDirection.IN);

    // Kamera bergoyang horizontal seragam (+2.0 semua) -> radialX = 0, dy = 0 -> NONE
    const shakeField = makeFlowField(20, 20, () => [2.0, 0.0]);
    expect(summarizeOpticalFlow(shakeField, 20, 20).direction).toBe(FlowDirection.NONE);

    expect(classifyFlowDirection({ dx: 0, dy: 0, radialX: 0, magnitude: 0.1 }, 0.3)).toBe(
      FlowDirection.NONE,
    );
  });
});

describe("FlowModule & OpenCV Loader (A8, A11, A12)", () => {
  beforeEach(() => {
    resetOpenCvLoaderCache();
  });

  it("memproses tiap N frame, memancarkan Events.FLOW, dan memastikan nol kebocoran Mat", async () => {
    const bus = createEventBus();
    const emitted = [];
    bus.on(Events.FLOW, (f) => emitted.push(f));

    const harness = createFakeCvHarness(() => [0, 2.2], { width: 16, height: 12 });
    const statuses = [];
    let clock = 100;

    const flow = createFlowModule({
      video: { videoWidth: 640, videoHeight: 480 },
      eventBus: bus,
      config: {
        lightMode: false,
        flow: {
          width: 16,
          height: 12,
          lightModeWidth: 8,
          lightModeHeight: 6,
          everyNthFrame: 2,
          lightModeEveryNthFrame: 3,
          magnitudeThreshold: 0.3,
          minActiveRatio: 0.015,
          opencvUrl: "./opencv/opencv.js",
          loadTimeoutMs: 5000,
          farneback: {},
        },
      },
      opencvLoader: async () => harness.fakeCv,
      frameCapturer: (_v, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      onStatus: (s) => statuses.push(s),
      now: () => clock,
    });

    await flow.preload();
    expect(flow.isReady()).toBe(true);
    expect(statuses.map((s) => s.state)).toEqual(["loading", "ready"]);

    // Frame 1 (diproses: inisialisasi prevGrayMat -> valid=false)
    flow.processFrame(100);
    expect(emitted).toHaveLength(1);
    expect(emitted[0].valid).toBe(false);

    // Frame 2 (dilewati karena everyNthFrame = 2)
    expect(flow.processFrame(133)).toBeNull();
    expect(emitted).toHaveLength(1);

    // Frame 3 (diproses -> Farneback DOWN)
    flow.processFrame(166);
    expect(emitted).toHaveLength(2);
    expect(emitted[1].valid).toBe(true);
    expect(emitted[1].direction).toBe(FlowDirection.DOWN);
    expect(emitted[1].dy).toBeCloseTo(2.2, 4);

    // Dispose harus menghapus prevGrayMat yang tersisa sehingga createdMats === deletedMats
    flow.dispose();
    const stats = harness.getStats();
    expect(stats.createdMats).toBeGreaterThan(0);
    expect(stats.deletedMats).toBe(stats.createdMats);
  });

  it("tetap memanggil delete() pada semua Mat saat calcOpticalFlowFarneback melempar error", async () => {
    const bus = createEventBus();
    const harness = createFakeCvHarness(() => [0, 0], {
      width: 16,
      height: 12,
      throwOnFarneback: true,
    });

    const flow = createFlowModule({
      video: { videoWidth: 640, videoHeight: 480 },
      eventBus: bus,
      config: {
        lightMode: false,
        flow: {
          width: 16,
          height: 12,
          everyNthFrame: 1,
          magnitudeThreshold: 0.3,
          farneback: {},
        },
      },
      opencvLoader: async () => harness.fakeCv,
      frameCapturer: (_v, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    });

    await flow.preload();
    flow.processFrame(100); // frame 1 -> simpan prevGrayMat
    const errRes = flow.processFrame(133); // frame 2 -> throw di Farneback
    expect(errRes.valid).toBe(false);

    flow.dispose();
    const stats = harness.getStats();
    expect(stats.deletedMats).toBe(stats.createdMats);
  });

  it("loadOpenCv men-deduplikasi promise, memanggil onRuntimeInitialized, dan bisa retry bila gagal", async () => {
    const fakeScript = {
      attrs: {},
      listeners: {},
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      addEventListener(evt, fn) {
        this.listeners[evt] = fn;
      },
    };
    const fakeDoc = {
      head: { appendChild: vi.fn() },
      querySelector: vi.fn(() => null),
      createElement: vi.fn(() => fakeScript),
    };
    const fakeWin = {};

    const p1 = loadOpenCv({ url: "./opencv/opencv.js", documentRef: fakeDoc, windowRef: fakeWin, timeoutMs: 0 });
    const p2 = loadOpenCv({ url: "./opencv/opencv.js", documentRef: fakeDoc, windowRef: fakeWin, timeoutMs: 0 });
    expect(p1).toBe(p2);
    expect(fakeDoc.head.appendChild).toHaveBeenCalledTimes(1);

    // Simulasikan error skrip gagal muat -> cache dibersihkan agar bisa retry
    fakeScript.listeners.error();
    await expect(p1).rejects.toThrow("Gagal memuat OpenCV.js");

    const p3 = loadOpenCv({ url: "./opencv/opencv.js", documentRef: fakeDoc, windowRef: fakeWin, timeoutMs: 0 });
    // Simulasikan Module.then ala OpenCV 4.10.0 yang mengembalikan dirinya sendiri
    fakeWin.cv = {
      Mat: function Mat() {},
      calcOpticalFlowFarneback: () => {},
      then(cb) {
        cb(this);
        return this;
      },
    };
    fakeWin.Module.onRuntimeInitialized();
    const resolved = await p3;
    expect(resolved).toBe(fakeWin.cv);
    expect(resolved.then).toBeUndefined();
  });

  it("mendukung mode Worker dengan Transferable buffer, guard backpressure workerBusy, dan cleanup", async () => {
    const bus = createEventBus();
    const emitted = [];
    bus.on(Events.FLOW, (f) => emitted.push(f));

    const posted = [];
    const fakeWorker = {
      onmessage: null,
      onerror: null,
      postMessage: vi.fn((msg, transfer) => {
        posted.push({ msg, transfer });
        if (msg.type === "init") {
          queueMicrotask(() => fakeWorker.onmessage?.({ data: { type: "ready" } }));
        }
      }),
      terminate: vi.fn(),
    };

    const flow = createFlowModule({
      video: { videoWidth: 640, videoHeight: 480 },
      eventBus: bus,
      useWorker: true,
      workerFactory: () => fakeWorker,
      config: {
        lightMode: false,
        flow: {
          width: 16,
          height: 12,
          everyNthFrame: 1,
          magnitudeThreshold: 0.3,
          minActiveRatio: 0.015,
          workerUrl: "./opencv/flowWorker.js",
          loadTimeoutMs: 5000,
          farneback: {},
        },
      },
      frameCapturer: (_v, w, h) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
    });

    await flow.preload();
    expect(flow.isReady()).toBe(true);
    expect(flow.isWorkerMode()).toBe(true);

    // Frame 1 dikirim ke worker (mengatur workerBusy = true)
    flow.processFrame(100);
    expect(posted.filter((p) => p.msg.type === "frame")).toHaveLength(1);
    expect(posted[1].transfer).toHaveLength(1);

    // Frame 2 saat worker masih sibuk harus dilewati (backpressure)
    flow.processFrame(133);
    expect(posted.filter((p) => p.msg.type === "frame")).toHaveLength(1);

    // Worker membalas frame 1 -> melepaskan busy dan memancarkan Events.FLOW
    const flowField = makeFlowField(16, 12, () => [0, -2.0]);
    fakeWorker.onmessage({
      data: {
        type: "result",
        valid: true,
        ts: 100,
        gen: posted[1].msg.gen,
        width: 16,
        height: 12,
        flowBuffer: flowField.buffer,
      },
    });
    expect(emitted).toHaveLength(1);
    expect(emitted[0].direction).toBe(FlowDirection.UP);

    // Reset harus mengabaikan hasil frame lama yang masih tersisa di perjalanan
    flow.processFrame(200);
    const oldGen = posted[2].msg.gen;
    flow.reset();
    fakeWorker.onmessage({
      data: {
        type: "result",
        valid: true,
        ts: 200,
        gen: oldGen,
        width: 16,
        height: 12,
        flowBuffer: makeFlowField(16, 12, () => [0, 2.0]).buffer,
      },
    });
    expect(emitted).toHaveLength(1);

    flow.dispose();
    expect(fakeWorker.terminate).toHaveBeenCalledTimes(1);
  });
});
