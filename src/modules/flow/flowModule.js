import { CONFIG } from "../../core/config.js";
import { bus as defaultBus } from "../../core/eventBus.js";
import { Events, emptyFlowResult } from "../../core/types.js";
import { drawFlowOverlay, summarizeOpticalFlow } from "./flowAnalyzer.js";
import { loadOpenCv } from "./opencvLoader.js";

/**
 * Orkestrator Optical Flow (A8-A12):
 * Capture frame -> resize kecil -> Web Worker OpenCV (atau fallback main thread)
 * -> ringkas dx/dy/magnitude/direction -> Events.FLOW + visualisasi panah ter-batch.
 *
 * @param {Object} options
 * @param {HTMLVideoElement} options.video
 * @param {HTMLCanvasElement | null} [options.canvas]
 * @param {{ emit: (event: string, payload: any) => void }} [options.eventBus]
 * @param {Object} [options.config]
 * @param {boolean} [options.useWorker]
 * @param {(url: string) => Worker} [options.workerFactory]
 * @param {(options?: Object) => Promise<any>} [options.opencvLoader]
 * @param {(video: HTMLVideoElement, w: number, h: number) => ImageData | null} [options.frameCapturer]
 * @param {(status: { state: string, message: string, detail?: any }) => void} [options.onStatus]
 * @param {(flowResult: any) => void} [options.onFlow]
 * @param {() => number} [options.now]
 */
export function createFlowModule(options) {
  const video = options?.video;
  const flowCanvas = options?.canvas ?? null;
  const eventBus = options?.eventBus ?? defaultBus;
  const cfg = options?.config ?? CONFIG;
  const opencvLoader = options?.opencvLoader ?? loadOpenCv;
  const now = options?.now ?? (() => performance.now());

  const hasCustomMainThreadLoader = typeof options?.opencvLoader === "function";
  const hasWorkerSupport =
    typeof options?.workerFactory === "function" || typeof globalThis.Worker === "function";
  const useWorker =
    options?.useWorker ?? (!hasCustomMainThreadLoader && hasWorkerSupport);
  const workerFactory =
    options?.workerFactory ?? ((url) => new globalThis.Worker(url));

  const flowCtx = flowCanvas?.getContext?.("2d") ?? null;
  let captureCanvas = null;
  let captureCtx = null;
  const frameCapturer =
    options?.frameCapturer ??
    ((videoEl, w, h) => {
      if (!videoEl || (videoEl.videoWidth ?? 0) <= 0 || (videoEl.videoHeight ?? 0) <= 0) {
        return null;
      }
      if (!captureCanvas && typeof document !== "undefined") {
        captureCanvas = document.createElement("canvas");
        captureCtx = captureCanvas.getContext("2d", { willReadFrequently: true });
      }
      if (!captureCanvas || !captureCtx) return null;
      if (captureCanvas.width !== w || captureCanvas.height !== h) {
        captureCanvas.width = w;
        captureCanvas.height = h;
      }
      captureCtx.drawImage(videoEl, 0, 0, w, h);
      return captureCtx.getImageData(0, 0, w, h);
    });

  let cv = null;
  let worker = null;
  let workerReady = false;
  let workerBusy = false;
  let loadPromise = null;
  let enabled = true;
  let showOverlay = true;
  let frameCounter = 0;
  let generation = 0;
  let prevGrayMat = null;
  let prevDims = { width: 0, height: 0 };

  function emitStatus(state, message, detail) {
    options?.onStatus?.({ state, message, detail });
  }

  function getDimensions() {
    if (cfg.lightMode) {
      return {
        width: cfg.flow.lightModeWidth ?? 128,
        height: cfg.flow.lightModeHeight ?? 96,
        everyNthFrame: Math.max(1, cfg.flow.lightModeEveryNthFrame ?? 3),
      };
    }
    return {
      width: cfg.flow.width ?? 160,
      height: cfg.flow.height ?? 120,
      everyNthFrame: Math.max(1, cfg.flow.everyNthFrame ?? 2),
    };
  }

  function releasePrevMat() {
    if (prevGrayMat) {
      try {
        prevGrayMat.delete();
      } catch {
        // Abaikan jika Mat sudah terhapus saat teardown WASM.
      }
      prevGrayMat = null;
      prevDims = { width: 0, height: 0 };
    }
  }

  function clearOverlay() {
    if (flowCtx && flowCanvas) {
      flowCtx.clearRect(0, 0, flowCanvas.width, flowCanvas.height);
    }
  }

  function emitFlowPayload(flowData, width, height, ts) {
    const summary = summarizeOpticalFlow(flowData, width, height, {
      magnitudeThreshold: cfg.flow.magnitudeThreshold,
      minActiveRatio: cfg.flow.minActiveRatio,
    });

    if (flowCtx && flowCanvas) {
      if (showOverlay) {
        drawFlowOverlay(
          flowCtx,
          flowData,
          width,
          height,
          flowCanvas.width || width,
          flowCanvas.height || height,
          {
            step: cfg.flow.visualizationGridStep,
            magnitudeThreshold: cfg.flow.magnitudeThreshold,
          },
        );
      } else {
        clearOverlay();
      }
    }

    const result = {
      valid: true,
      dx: summary.dx,
      dy: summary.dy,
      magnitude: summary.magnitude,
      direction: summary.direction,
      ts,
    };
    options?.onFlow?.(result);
    eventBus.emit(Events.FLOW, result);
    return result;
  }

  function terminateWorker() {
    if (worker) {
      try {
        worker.postMessage({ type: "dispose" });
      } catch {
        // Abaikan jika worker sudah tertutup.
      }
      try {
        worker.terminate();
      } catch {
        // Abaikan error terminasi worker.
      }
      worker = null;
    }
    workerReady = false;
    workerBusy = false;
  }

  function preloadWorker() {
    if (workerReady && worker) {
      return Promise.resolve(worker);
    }
    if (loadPromise) {
      return loadPromise;
    }

    emitStatus("loading", "Memuat OpenCV.js (Worker)...");
    const workerUrl = cfg.flow.workerUrl ?? "./opencv/flowWorker.js";
    const timeoutMs = cfg.flow.loadTimeoutMs ?? 30000;

    loadPromise = new Promise((resolve, reject) => {
      let settled = false;
      let timerId = null;

      const finishErr = (err) => {
        if (settled) return;
        settled = true;
        if (timerId !== null) clearTimeout(timerId);
        loadPromise = null;
        terminateWorker();
        const message = err instanceof Error ? err.message : String(err);
        emitStatus("error", message, { phase: "init", error: err });
        reject(err instanceof Error ? err : new Error(message));
      };

      const finishOk = (w) => {
        if (settled) return;
        settled = true;
        if (timerId !== null) clearTimeout(timerId);
        workerReady = true;
        emitStatus("ready", "OpenCV Optical Flow siap (Worker).");
        resolve(w);
      };

      try {
        worker = workerFactory(workerUrl);
      } catch (err) {
        finishErr(err);
        return;
      }

      if (timeoutMs > 0) {
        timerId = setTimeout(() => {
          finishErr(new Error(`Timeout memuat OpenCV Worker (${timeoutMs} ms).`));
        }, timeoutMs);
      }

      worker.onmessage = (event) => {
        const msg = event?.data;
        if (!msg || typeof msg !== "object") return;

        if (msg.type === "ready") {
          finishOk(worker);
          return;
        }
        if (msg.type === "error") {
          finishErr(new Error(msg.message || "Gagal memuat OpenCV.js di Worker."));
          return;
        }
        if (msg.type === "frame_error") {
          workerBusy = false;
          if (msg.gen !== generation || !enabled) return;
          emitStatus("error", msg.message || "Kesalahan memproses Optical Flow.", {
            phase: "frame",
          });
          const fallback = emptyFlowResult(msg.ts);
          options?.onFlow?.(fallback);
          eventBus.emit(Events.FLOW, fallback);
          return;
        }
        if (msg.type === "result") {
          workerBusy = false;
          if (msg.gen !== generation || !enabled) return;
          if (!msg.valid || !msg.flowBuffer) {
            const initial = emptyFlowResult(msg.ts);
            options?.onFlow?.(initial);
            eventBus.emit(Events.FLOW, initial);
            return;
          }
          const flowData = new Float32Array(msg.flowBuffer);
          emitFlowPayload(flowData, msg.width, msg.height, msg.ts);
        }
      };

      worker.onerror = (err) => {
        const message = err?.message || "Worker OpenCV mengalami kegagalan.";
        if (!settled) {
          finishErr(new Error(message));
        } else {
          workerBusy = false;
          emitStatus("error", message, { phase: "frame", error: err });
        }
      };

      worker.postMessage({ type: "init", opencvUrl: "./opencv.js" });
    });

    return loadPromise;
  }

  async function preload() {
    if (useWorker) {
      return preloadWorker();
    }
    if (cv) return cv;
    if (!loadPromise) {
      emitStatus("loading", "Memuat OpenCV.js...");
      loadPromise = Promise.resolve(
        opencvLoader({
          url: cfg.flow.opencvUrl,
          timeoutMs: cfg.flow.loadTimeoutMs,
        }),
      ).then(
        (instance) => {
          cv = instance;
          emitStatus("ready", "OpenCV Optical Flow siap.");
          return instance;
        },
        (err) => {
          loadPromise = null;
          const message = err instanceof Error ? err.message : "OpenCV.js gagal dimuat.";
          emitStatus("error", message, { phase: "init", error: err });
          throw err;
        },
      );
    }
    return loadPromise;
  }

  function reset() {
    frameCounter = 0;
    generation += 1;
    workerBusy = false;
    releasePrevMat();
    if (worker && workerReady) {
      try {
        worker.postMessage({ type: "reset" });
      } catch {
        // Abaikan jika worker sudah tidak aktif.
      }
    }
    clearOverlay();
  }

  function setEnabled(nextEnabled) {
    enabled = Boolean(nextEnabled);
    if (!enabled) {
      reset();
      emitStatus("disabled", "Optical Flow dinonaktifkan (mode Pose saja).");
    } else if (cv || workerReady) {
      emitStatus("ready", "OpenCV Optical Flow aktif.");
    }
  }

  function setOverlayVisible(visible) {
    showOverlay = Boolean(visible);
    if (!showOverlay) {
      clearOverlay();
    }
  }

  function processFrameMainThread(nowMs, width, height) {
    const imageData = frameCapturer(video, width, height);
    if (!imageData) return null;

    if (prevGrayMat && (prevDims.width !== width || prevDims.height !== height)) {
      releasePrevMat();
    }

    const fb = cfg.flow.farneback ?? {};
    let rgbaMat = null;
    let grayMat = null;
    let flowMat = null;
    let keepGrayAsPrev = false;

    try {
      rgbaMat = cv.matFromImageData(imageData);
      grayMat = new cv.Mat();
      cv.cvtColor(rgbaMat, grayMat, cv.COLOR_RGBA2GRAY);

      if (!prevGrayMat) {
        prevGrayMat = grayMat;
        prevDims = { width, height };
        keepGrayAsPrev = true;
        const initial = emptyFlowResult(nowMs);
        options?.onFlow?.(initial);
        eventBus.emit(Events.FLOW, initial);
        return initial;
      }

      flowMat = new cv.Mat();
      cv.calcOpticalFlowFarneback(
        prevGrayMat,
        grayMat,
        flowMat,
        fb.pyrScale ?? 0.5,
        fb.levels ?? 2,
        fb.winsize ?? 11,
        fb.iterations ?? 2,
        fb.polyN ?? 5,
        fb.polySigma ?? 1.1,
        fb.flags ?? 0,
      );

      releasePrevMat();
      prevGrayMat = grayMat;
      prevDims = { width, height };
      keepGrayAsPrev = true;

      return emitFlowPayload(flowMat.data32F, width, height, nowMs);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Kesalahan memproses Optical Flow.";
      emitStatus("error", message, { phase: "frame", error: err });
      const fallback = emptyFlowResult(nowMs);
      options?.onFlow?.(fallback);
      eventBus.emit(Events.FLOW, fallback);
      return fallback;
    } finally {
      try {
        rgbaMat?.delete();
      } catch {
        // Abaikan error pembersihan Mat.
      }
      try {
        flowMat?.delete();
      } catch {
        // Abaikan error pembersihan Mat.
      }
      if (!keepGrayAsPrev) {
        try {
          grayMat?.delete();
        } catch {
          // Abaikan error pembersihan Mat.
        }
      }
    }
  }

  function processFrameWorker(nowMs, width, height) {
    if (!worker || !workerReady || workerBusy) return null;
    const imageData = frameCapturer(video, width, height);
    if (!imageData) return null;

    const bytes = imageData.data;
    const buffer =
      bytes.byteOffset === 0 && bytes.buffer.byteLength === bytes.byteLength
        ? bytes.buffer
        : bytes.slice().buffer;

    workerBusy = true;
    worker.postMessage(
      {
        type: "frame",
        width,
        height,
        ts: nowMs,
        gen: generation,
        buffer,
        farneback: cfg.flow.farneback ?? {},
      },
      [buffer],
    );
    return null;
  }

  /**
   * Jalankan Optical Flow pada frame video saat ini (dipanggil dari loop terpadu I1).
   * Memproses tiap `everyNthFrame` frame agar ringan di browser.
   *
   * @param {number} [nowMs]
   * @param {{ force?: boolean }} [opts]
   * @returns {any | null}
   */
  function processFrame(nowMs = now(), opts = {}) {
    if (!enabled || !video) return null;
    if (useWorker ? !workerReady : !cv) return null;

    const { width, height, everyNthFrame } = getDimensions();
    frameCounter += 1;
    if (!opts.force && (frameCounter - 1) % everyNthFrame !== 0) {
      return null;
    }

    if (useWorker) {
      return processFrameWorker(nowMs, width, height);
    }
    return processFrameMainThread(nowMs, width, height);
  }

  function dispose() {
    reset();
    terminateWorker();
    cv = null;
    loadPromise = null;
    captureCanvas = null;
    captureCtx = null;
  }

  return {
    preload,
    processFrame,
    reset,
    dispose,
    setEnabled,
    setOverlayVisible,
    isReady: () => (useWorker ? workerReady : Boolean(cv)),
    isEnabled: () => enabled,
    isWorkerMode: () => useWorker,
  };
}
