import { CONFIG } from "../../core/config.js";
import { bus as defaultBus } from "../../core/eventBus.js";
import { Events } from "../../core/types.js";
import { cameraErrorMessage, startCamera, stopCamera } from "./camera.js";
import { extractRawPoseMetrics } from "./geometry.js";
import {
  createPoseDrawingUtils,
  createPoseLandmarker,
  drawPoseOverlay,
} from "./poseLandmarker.js";
import { createPoseSmoother } from "./smoothing.js";

/**
 * Orkestrator modul Pose (A1-A7):
 * Kamera -> MediaPipe PoseLandmarker -> extractRawPoseMetrics -> Smoother -> Events.POSE + perekam log JSON (A7).
 *
 * @param {Object} options
 * @param {HTMLVideoElement} options.video
 * @param {HTMLCanvasElement | null} [options.canvas]
 * @param {{ emit: (event: string, payload: any) => void }} [options.eventBus]
 * @param {Object} [options.config]
 * @param {(status: { state: string, message: string, detail?: any }) => void} [options.onStatus]
 * @param {(fps: number) => void} [options.onFps]
 * @param {(angles: { kneeL: number|null, kneeR: number|null, elbowL: number|null, elbowR: number|null }) => void} [options.onAngles]
 * @param {(detected: boolean) => void} [options.onPoseDetected]
 * @param {(nowMs: number, dims: { width: number, height: number }) => void} [options.onBeforePose]
 * @param {(dims: { width: number, height: number }) => void} [options.onVideoDimensions]
 * @param {(reason: string) => void} [options.onUnexpectedStop]
 * @param {(poseCfg: Object) => Promise<any>} [options.landmarkerFactory]
 * @param {(video: HTMLVideoElement, cameraCfg: Object, mediaDevices?: any, onEnded?: () => void) => Promise<{ stream?: any, width: number, height: number }>} [options.cameraStarter]
 * @param {(video: HTMLVideoElement) => void} [options.cameraStopper]
 * @param {(ctx: CanvasRenderingContext2D) => any} [options.drawingFactory]
 * @param {(ctx: any, drawingUtils: any, landmarks: any, w: number, h: number) => void} [options.overlayDrawer]
 * @param {(cb: FrameRequestCallback) => number} [options.requestFrame]
 * @param {(id: number) => void} [options.cancelFrame]
 * @param {() => number} [options.now]
 */
export function createPoseModule(options) {
  const video = options?.video;
  const canvas = options?.canvas ?? null;
  const eventBus = options?.eventBus ?? defaultBus;
  const cfg = options?.config ?? CONFIG;

  const landmarkerFactory = options?.landmarkerFactory ?? createPoseLandmarker;
  const cameraStarter = options?.cameraStarter ?? startCamera;
  const cameraStopper = options?.cameraStopper ?? stopCamera;
  const drawingFactory = options?.drawingFactory ?? createPoseDrawingUtils;
  const overlayDrawer = options?.overlayDrawer ?? drawPoseOverlay;
  const requestFrame =
    options?.requestFrame ?? ((cb) => globalThis.requestAnimationFrame(cb));
  const cancelFrame =
    options?.cancelFrame ?? ((id) => globalThis.cancelAnimationFrame(id));
  const now = options?.now ?? (() => performance.now());

  const smoother = createPoseSmoother({
    alpha: cfg.pose.smoothingAlpha,
    jjAlpha: cfg.exercises.jumpingJack.alpha,
    maxMissing: cfg.pose.angleMaxMissingFrames,
  });

  const ctx = canvas?.getContext?.("2d") ?? null;
  let drawingUtils = null;
  let landmarker = null;
  let landmarkerPromise = null;
  let running = false;
  let sourceMode = "camera";
  let rafId = null;
  let lastVideoTime = -1;
  let lastFrameAt = null;
  let fps = 0;

  let recording = false;
  let recordedFrames = [];

  function emitStatus(state, message, detail) {
    options?.onStatus?.({ state, message, detail });
  }

  async function ensureLandmarker() {
    if (landmarker) return landmarker;
    if (!landmarkerPromise) {
      landmarkerPromise = Promise.resolve(landmarkerFactory(cfg.pose)).then(
        (instance) => {
          landmarker = instance;
          return instance;
        },
        (err) => {
          landmarkerPromise = null;
          throw err;
        },
      );
    }
    return landmarkerPromise;
  }

  /**
   * Proses satu frame video melalui deteksi pose, smoothing, overlay, dan event bus.
   * Dipisah agar dapat dipanggil dari loop requestAnimationFrame (I1) maupun video upload (I4).
   *
   * @param {number} [nowMs]
   * @param {{ force?: boolean }} [opts]
   */
  function processFrame(nowMs = now(), opts = {}) {
    if (!landmarker || !video) return null;
    if (!opts.force && video.currentTime === lastVideoTime) return null;
    lastVideoTime = video.currentTime;

    if (
      canvas &&
      video.videoWidth > 0 &&
      video.videoHeight > 0 &&
      (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)
    ) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      options?.onVideoDimensions?.({ width: video.videoWidth, height: video.videoHeight });
    }

    const width = canvas?.width || video.videoWidth || cfg.camera.width;
    const height = canvas?.height || video.videoHeight || cfg.camera.height;

    if (lastFrameAt !== null && nowMs > lastFrameAt) {
      const instFps = 1000 / (nowMs - lastFrameAt);
      fps = fps === 0 ? instFps : 0.9 * fps + 0.1 * instFps;
      options?.onFps?.(fps);
    }
    lastFrameAt = nowMs;

    options?.onBeforePose?.(nowMs, { width, height });

    let detection;
    try {
      detection = landmarker.detectForVideo(video, nowMs);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Deteksi pose terhenti karena kesalahan frame video.";
      stop({ reason: "error", message });
      options?.onUnexpectedStop?.(message);
      return null;
    }

    const landmarks =
      detection?.landmarks?.length > 0 ? detection.landmarks[0] : null;

    if (ctx) {
      if (!drawingUtils) {
        drawingUtils = drawingFactory(ctx);
      }
      overlayDrawer(ctx, drawingUtils, landmarks, width, height);
    }

    const raw = extractRawPoseMetrics(landmarks, width, height, {
      minVisibility: cfg.pose.minVisibility,
      jumpingJackConfig: cfg.exercises.jumpingJack,
    });
    const smoothed = smoother.smooth(raw);

    const poseResult = {
      valid: smoothed.valid,
      angles: smoothed.angles,
      features: smoothed.features,
      landmarks,
      ts: nowMs,
    };

    options?.onPoseDetected?.(Boolean(landmarks));
    options?.onAngles?.(poseResult.angles);
    eventBus.emit(Events.POSE, poseResult);

    if (recording) {
      const maxFrames = cfg.pose.maxRecordedFrames ?? 5000;
      if (recordedFrames.length < maxFrames) {
        recordedFrames.push({
          valid: poseResult.valid,
          angles: { ...poseResult.angles },
          features: { ...poseResult.features },
          landmarks: null,
          ts: poseResult.ts,
        });
      } else if (recordedFrames.length === maxFrames) {
        recording = false;
        emitStatus("running", `Rekam pose mencapai batas ${maxFrames} frame dan dihentikan.`);
      }
    }

    return poseResult;
  }

  function loop() {
    if (!running) return;
    processFrame(now());
    if (running) {
      rafId = requestFrame(loop);
    }
  }

  function handleCameraDisconnected() {
    if (!running || sourceMode !== "camera") return;
    const message = "Kamera terputus di tengah sesi. Periksa sambungan kamera lalu nyalakan ulang.";
    stop({ reason: "error", message });
    options?.onUnexpectedStop?.(message);
  }

  async function start() {
    if (running) return;
    if (!video) {
      throw new TypeError("createPoseModule memerlukan elemen <video>.");
    }

    try {
      emitStatus("loading_model", "Memuat model Pose Landmarker...");
      await ensureLandmarker();

      emitStatus("starting_camera", "Meminta izin kamera...");
      const cam = await cameraStarter(
        video,
        cfg.camera,
        undefined,
        handleCameraDisconnected,
      );
      if (canvas) {
        canvas.width = cam.width;
        canvas.height = cam.height;
      }
      options?.onVideoDimensions?.({ width: cam.width, height: cam.height });

      smoother.reset();
      sourceMode = "camera";
      lastVideoTime = -1;
      lastFrameAt = null;
      fps = 0;
      running = true;

      emitStatus("running", "Kamera aktif. Menunggu deteksi badan...", {
        delegate: landmarker?.__delegate ?? null,
      });
      rafId = requestFrame(loop);
    } catch (err) {
      running = false;
      const message = !landmarker
        ? "Model gagal dimuat. Cek folder public/mediapipe/wasm/ dan public/models/."
        : cameraErrorMessage(err);
      emitStatus("error", message, err);
      throw err;
    }
  }

  /**
   * Jalankan loop Pose + Flow menggunakan elemen <video> dari file upload lokal (I4).
   */
  async function startVideoSource() {
    if (!video) {
      throw new TypeError("createPoseModule memerlukan elemen <video>.");
    }

    try {
      if (running) {
        stop();
      }
      emitStatus("loading_model", "Memuat model Pose Landmarker...");
      await ensureLandmarker();

      cameraStopper(video);
      const width = video.videoWidth || cfg.camera.width;
      const height = video.videoHeight || cfg.camera.height;
      if (canvas) {
        canvas.width = width;
        canvas.height = height;
      }
      options?.onVideoDimensions?.({ width, height });

      smoother.reset();
      sourceMode = "video";
      lastVideoTime = -1;
      lastFrameAt = null;
      fps = 0;
      running = true;

      emitStatus("running", "Mode uji video siap. Tekan Putar untuk memproses frame.", {
        delegate: landmarker?.__delegate ?? null,
      });
      rafId = requestFrame(loop);
    } catch (err) {
      running = false;
      const message = !landmarker
        ? "Model gagal dimuat. Cek folder public/mediapipe/wasm/ dan public/models/."
        : err instanceof Error
          ? err.message
          : "Gagal memulai mode video.";
      emitStatus("error", message, err);
      throw err;
    }
  }

  function resetVideoFrameClock() {
    lastVideoTime = -1;
    lastFrameAt = null;
    smoother.reset();
  }

  function stop(stopOptions = {}) {
    running = false;
    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
    if (sourceMode === "camera") {
      cameraStopper(video);
    } else if (video && typeof video.pause === "function") {
      video.pause();
    }
    if (ctx && canvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    smoother.reset();
    lastVideoTime = -1;
    lastFrameAt = null;
    fps = 0;
    const state = stopOptions.reason === "error" ? "error" : "stopped";
    const message =
      stopOptions.message ??
      (sourceMode === "video" ? "Pemrosesan video dihentikan." : "Kamera dihentikan.");
    emitStatus(state, message);
  }

  function dispose() {
    stop();
    if (landmarker) {
      try {
        landmarker.close?.();
      } catch {
        // Abaikan error penutupan instance WASM.
      }
      landmarker = null;
      landmarkerPromise = null;
    }
    drawingUtils = null;
    emitStatus("disposed", "Modul pose dibersihkan.");
  }

  function startRecording() {
    recordedFrames = [];
    recording = true;
  }

  function stopRecording() {
    recording = false;
    return recordedFrames.slice();
  }

  function clearRecording() {
    recordedFrames = [];
  }

  function getRecordedFrames() {
    return recordedFrames.slice();
  }

  function buildPoseLogJson(pretty = true) {
    return JSON.stringify(recordedFrames, null, pretty ? 2 : 0);
  }

  function downloadPoseLog(filename = `pose-log-${Date.now()}.json`) {
    const json = buildPoseLogJson(true);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return recordedFrames.length;
  }

  return {
    start,
    startVideoSource,
    stop,
    dispose,
    processFrame,
    resetVideoFrameClock,
    isRunning: () => running,
    getSourceMode: () => sourceMode,
    getDelegate: () => landmarker?.__delegate ?? null,
    isRecording: () => recording,
    startRecording,
    stopRecording,
    clearRecording,
    getRecordedFrames,
    buildPoseLogJson,
    downloadPoseLog,
  };
}
