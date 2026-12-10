/* eslint-disable no-restricted-globals */
/**
 * Classic Web Worker same-origin untuk memuat OpenCV.js dan menjalankan
 * cv.calcOpticalFlowFarneback di luar main thread UI.
 */

let cvInstance = null;
let cvReadyPromise = null;
let cachedWidth = 0;
let cachedHeight = 0;
let rgbaMat = null;
let prevGrayMat = null;
let flowMat = null;

function safeDeleteMat(mat) {
  if (!mat) return;
  try {
    mat.delete();
  } catch {
    // Abaikan error jika Mat sudah dibersihkan oleh runtime WASM.
  }
}

function releaseAllMats() {
  safeDeleteMat(prevGrayMat);
  safeDeleteMat(rgbaMat);
  safeDeleteMat(flowMat);
  prevGrayMat = null;
  rgbaMat = null;
  flowMat = null;
  cachedWidth = 0;
  cachedHeight = 0;
}

function releaseHistoryMat() {
  safeDeleteMat(prevGrayMat);
  prevGrayMat = null;
}

function isAllowedOpencvPath(url) {
  if (typeof url !== "string" || url.length === 0) return false;
  if (/^(https?:|\/\/|data:|blob:|javascript:)/i.test(url)) return false;
  return url === "./opencv.js" || url.endsWith("/opencv.js");
}

function initOpenCv(opencvUrl) {
  if (cvInstance && typeof cvInstance.Mat === "function") {
    return Promise.resolve(cvInstance);
  }
  if (cvReadyPromise) {
    return cvReadyPromise;
  }

  const targetUrl = isAllowedOpencvPath(opencvUrl) ? opencvUrl : "./opencv.js";

  cvReadyPromise = new Promise((resolve, reject) => {
    let settled = false;
    const finishOk = (inst) => {
      if (settled) return;
      settled = true;
      if (inst && typeof inst.then === "function") {
        try {
          delete inst.then;
        } catch {
          inst.then = undefined;
        }
      }
      cvInstance = inst;
      self.cv = inst;
      resolve();
    };
    const finishErr = (err) => {
      if (settled) return;
      settled = true;
      cvReadyPromise = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const prevModule = self.Module && typeof self.Module === "object" ? self.Module : {};
    const prevInit =
      typeof prevModule.onRuntimeInitialized === "function"
        ? prevModule.onRuntimeInitialized
        : null;

    self.Module = {
      ...prevModule,
      onRuntimeInitialized() {
        if (prevInit) prevInit();
        const ready =
          self.cv && typeof self.cv.Mat === "function"
            ? self.cv
            : self.Module && typeof self.Module.Mat === "function"
              ? self.Module
              : null;
        if (ready) finishOk(ready);
      },
    };

    try {
      self.importScripts(targetUrl);
    } catch (err) {
      finishErr(err);
      return;
    }

    const immediate =
      self.cv && typeof self.cv.Mat === "function"
        ? self.cv
        : self.Module && typeof self.Module.Mat === "function"
          ? self.Module
          : null;
    if (immediate && typeof immediate.calcOpticalFlowFarneback === "function") {
      finishOk(immediate);
    } else if (self.cv && typeof self.cv.then === "function") {
      self.cv.then((resolved) => {
        const ready =
          resolved && typeof resolved.Mat === "function"
            ? resolved
            : self.cv && typeof self.cv.Mat === "function"
              ? self.cv
              : self.Module && typeof self.Module.Mat === "function"
                ? self.Module
                : null;
        if (ready) finishOk(ready);
      });
    }
  });

  return cvReadyPromise;
}

function handleFrameMessage(msg) {
  const { width, height, ts, buffer, farneback, gen } = msg;
  if (!cvInstance) {
    self.postMessage({ type: "frame_error", ts, gen, message: "OpenCV belum siap." });
    return;
  }

  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > 1280 ||
    height > 720 ||
    !(buffer instanceof ArrayBuffer) ||
    buffer.byteLength !== width * height * 4
  ) {
    self.postMessage({ type: "frame_error", ts, gen, message: "Payload frame flow tidak valid." });
    return;
  }

  const cv = cvInstance;
  if (cachedWidth !== width || cachedHeight !== height) {
    releaseAllMats();
    rgbaMat = new cv.Mat(height, width, cv.CV_8UC4);
    flowMat = new cv.Mat();
    cachedWidth = width;
    cachedHeight = height;
  }

  let grayMat = null;
  let keepGrayAsPrev = false;

  try {
    rgbaMat.data.set(new Uint8ClampedArray(buffer));
    grayMat = new cv.Mat();
    cv.cvtColor(rgbaMat, grayMat, cv.COLOR_RGBA2GRAY);

    if (!prevGrayMat) {
      prevGrayMat = grayMat;
      keepGrayAsPrev = true;
      self.postMessage({ type: "result", valid: false, ts, gen, width, height });
      return;
    }

    const fb = farneback || {};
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

    const outCopy = new Float32Array(flowMat.data32F);
    safeDeleteMat(prevGrayMat);
    prevGrayMat = grayMat;
    keepGrayAsPrev = true;

    self.postMessage(
      {
        type: "result",
        valid: true,
        ts,
        gen,
        width,
        height,
        flowBuffer: outCopy.buffer,
      },
      [outCopy.buffer],
    );
  } catch (err) {
    self.postMessage({
      type: "frame_error",
      ts,
      gen,
      message: err && err.message ? err.message : "Kesalahan Farneback di Worker.",
    });
  } finally {
    if (!keepGrayAsPrev) {
      safeDeleteMat(grayMat);
    }
  }
}

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.type === "init") {
    initOpenCv(msg.opencvUrl).then(
      () => {
        self.postMessage({ type: "ready" });
      },
      (err) => {
        self.postMessage({
          type: "error",
          message: err && err.message ? err.message : "Gagal memuat OpenCV.js di Worker.",
        });
      },
    );
    return;
  }

  if (msg.type === "frame") {
    handleFrameMessage(msg);
    return;
  }

  if (msg.type === "reset") {
    releaseHistoryMat();
    return;
  }

  if (msg.type === "dispose") {
    releaseAllMats();
    self.close();
  }
};
