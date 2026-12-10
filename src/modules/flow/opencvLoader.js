import { CONFIG } from "../../core/config.js";

let cachedPromise = null;

function isCvReady(cv) {
  return Boolean(cv && typeof cv.Mat === "function" && typeof cv.calcOpticalFlowFarneback === "function");
}

function unwrapCvCandidate(candidate, windowRef) {
  if (isCvReady(candidate)) return candidate;
  if (isCvReady(windowRef?.cv)) return windowRef.cv;
  if (isCvReady(windowRef?.Module)) return windowRef.Module;
  return null;
}

/**
 * Muat runtime OpenCV.js same-origin secara malas (lazy) dan deduplikasi Promise pemuatan.
 * Aman bila dipanggil berulang kali maupun saat OpenCV sudah tersedia di window.cv.
 *
 * @param {Object} [options]
 * @param {string} [options.url]
 * @param {number} [options.timeoutMs]
 * @param {Document} [options.documentRef]
 * @param {any} [options.windowRef]
 * @returns {Promise<any>}
 */
export function loadOpenCv(options = {}) {
  const url = options.url ?? CONFIG.flow.opencvUrl;
  const timeoutMs = options.timeoutMs ?? CONFIG.flow.loadTimeoutMs ?? 30000;
  const windowRef = options.windowRef ?? globalThis;
  const documentRef = options.documentRef ?? globalThis.document;

  const existing = unwrapCvCandidate(windowRef?.cv, windowRef);
  if (existing) {
    windowRef.cv = existing;
    return Promise.resolve(existing);
  }

  if (cachedPromise) {
    return cachedPromise;
  }

  if (!documentRef?.createElement || !documentRef?.head) {
    return Promise.reject(new Error("Lingkungan tidak mendukung pemuatan skrip OpenCV.js."));
  }

  cachedPromise = new Promise((resolve, reject) => {
    let settled = false;
    let timerId = null;

    const cleanup = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const succeed = (cvInstance) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (cvInstance && typeof cvInstance.then === "function") {
        try {
          delete cvInstance.then;
        } catch {
          cvInstance.then = undefined;
        }
      }
      windowRef.cv = cvInstance;
      resolve(cvInstance);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      cachedPromise = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    if (timeoutMs > 0) {
      timerId = setTimeout(() => {
        fail(new Error(`Timeout memuat OpenCV.js (${timeoutMs} ms).`));
      }, timeoutMs);
    }

    const prevModule = windowRef.Module && typeof windowRef.Module === "object" ? windowRef.Module : {};
    const prevInit = typeof prevModule.onRuntimeInitialized === "function" ? prevModule.onRuntimeInitialized : null;

    const tryResolveCurrent = () => {
      const ready = unwrapCvCandidate(windowRef.cv, windowRef);
      if (ready) {
        succeed(ready);
        return true;
      }
      return false;
    };

    windowRef.Module = {
      ...prevModule,
      onRuntimeInitialized() {
        prevInit?.();
        const ready = unwrapCvCandidate(windowRef.cv, windowRef);
        if (ready) {
          succeed(ready);
        }
      },
    };

    const existingScript = documentRef.querySelector?.('script[data-opencv-loader="true"]');
    const script = existingScript ?? documentRef.createElement("script");

    const onScriptLoad = () => {
      if (tryResolveCurrent()) return;
      const maybeCv = windowRef.cv;
      if (maybeCv && typeof maybeCv.then === "function") {
        maybeCv.then((resolved) => {
          const ready = unwrapCvCandidate(resolved, windowRef);
          if (ready) succeed(ready);
          else fail(new Error("OpenCV.js termuat tetapi API Mat tidak ditemukan."));
        });
      }
    };

    const onScriptError = () => {
      fail(new Error(`Gagal memuat OpenCV.js dari ${url}. Pastikan file tersedia di public/opencv/.`));
    };

    script.addEventListener("load", onScriptLoad, { once: true });
    script.addEventListener("error", onScriptError, { once: true });

    if (!existingScript) {
      script.setAttribute("data-opencv-loader", "true");
      script.async = true;
      script.src = url;
      documentRef.head.appendChild(script);
    } else if (tryResolveCurrent()) {
      return;
    }
  });

  return cachedPromise;
}

/**
 * Reset cache loader (khusus pengujian unit).
 */
export function resetOpenCvLoaderCache() {
  cachedPromise = null;
}
