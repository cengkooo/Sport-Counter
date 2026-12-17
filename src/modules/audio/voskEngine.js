import { CONFIG } from "../../core/config.js";
import { COMMAND_GRAMMAR } from "./commandMatcher.js";

/**
 * Selesaikan URL model ke URL absolut yang kanonik (tanpa query/hash/index.html)
 * agar cache IndexedDB (IDBFS) vosk-browser selalu mengenai key yang sama
 * dan tidak mengekstrak ulang model ~70 MB saat parameter URL berubah.
 * @param {string} modelUrl
 * @returns {string}
 */
export function resolveModelUrl(modelUrl) {
  if (!modelUrl) return modelUrl;
  if (/^(https?:|blob:|data:)/i.test(modelUrl)) return modelUrl;
  if (globalThis.location?.href) {
    const base = new URL(globalThis.location.href);
    base.search = "";
    base.hash = "";
    base.pathname = base.pathname.replace(/\/index\.html$/i, "/");
    return new URL(modelUrl, base.href).href;
  }
  return modelUrl;
}

/**
 * Pembungkus engine vosk-browser + model small-en-us dengan dukungan restricted grammar.
 *
 * @param {Object} [options]
 * @param {string} [options.modelUrl]
 * @param {number} [options.sampleRate]
 * @param {string[]|null} [options.grammar]
 * @param {number} [options.logLevel]
 * @param {(url: string, logLevel?: number) => Promise<any>} [options.createModelFn]
 */
export function createVoskEngine(options = {}) {
  const sampleRate = options.sampleRate ?? CONFIG.audio.sampleRate;
  const modelUrl = options.modelUrl ?? CONFIG.audio.modelUrl;
  const grammar = options.grammar === undefined ? COMMAND_GRAMMAR : options.grammar;
  const logLevel = options.logLevel ?? -1;
  let createModelFn = options.createModelFn ?? null;

  async function resolveCreateModel() {
    if (createModelFn) return createModelFn;
    const mod = await import("vosk-browser");
    createModelFn = mod.createModel;
    return createModelFn;
  }

  let model = null;
  let recognizer = null;
  let loadPromise = null;
  let grammarActive = false;
  let loadTimeMs = null;
  const resultListeners = new Set();
  const partialListeners = new Set();

  async function load() {
    if (model && recognizer) {
      return { loadTimeMs, grammarActive };
    }
    if (loadPromise) {
      return loadPromise;
    }

    loadPromise = (async () => {
      const resolvedUrl = resolveModelUrl(modelUrl);
      const createModelImpl = await resolveCreateModel();
      const t0 = performance.now();
      const timeoutMs = Number(CONFIG.audio.modelLoadTimeoutMs) || 180000;
      let timer = null;
      try {
        model = await Promise.race([
          createModelImpl(resolvedUrl, logLevel),
          new Promise((_, reject) => {
            timer = setTimeout(
              () =>
                reject(
                  new Error(
                    `Model suara gagal dimuat setelah ${Math.round(timeoutMs / 1000)} detik. ` +
                      `Cek Network (F12) apakah ${modelUrl} terunduh penuh, atau restart dev server.`,
                  ),
                ),
              timeoutMs,
            );
          }),
        ]);
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
      loadTimeMs = Math.round(performance.now() - t0);

      if (Array.isArray(grammar) && grammar.length > 0) {
        try {
          recognizer = new model.KaldiRecognizer(sampleRate, JSON.stringify(grammar));
          grammarActive = true;
        } catch {
          // Fallback jika model tidak mendukung konfigurasi graf grammar dinamis.
          recognizer = new model.KaldiRecognizer(sampleRate);
          grammarActive = false;
        }
      } else {
        recognizer = new model.KaldiRecognizer(sampleRate);
        grammarActive = false;
      }

      recognizer.on("result", (message) => {
        const text = message?.result?.text ?? "";
        for (const fn of resultListeners) fn(text, message);
      });

      recognizer.on("partialresult", (message) => {
        const partial = message?.result?.partial ?? "";
        for (const fn of partialListeners) fn(partial, message);
      });

      return { loadTimeMs, grammarActive };
    })().catch((err) => {
      loadPromise = null;
      throw err;
    });

    return loadPromise;
  }

  function acceptWaveformFloat(frame, rate = sampleRate) {
    if (!recognizer) return;
    recognizer.acceptWaveformFloat(frame, rate);
  }

  function retrieveFinalResult() {
    if (!recognizer) return;
    recognizer.retrieveFinalResult();
  }

  function onResult(listener) {
    resultListeners.add(listener);
    return () => resultListeners.delete(listener);
  }

  function onPartialResult(listener) {
    partialListeners.add(listener);
    return () => partialListeners.delete(listener);
  }

  function dispose() {
    resultListeners.clear();
    partialListeners.clear();
    loadPromise = null;
    loadTimeMs = null;
    grammarActive = false;
    if (recognizer) {
      try {
        recognizer.remove();
      } catch {
        // Abaikan error pembersihan saat worker sudah berhenti.
      }
      recognizer = null;
    }
    if (model) {
      try {
        model.terminate();
      } catch {
        // Abaikan error terminasi worker.
      }
      model = null;
    }
  }

  function getStats() {
    return {
      ready: Boolean(model && recognizer),
      loadTimeMs,
      grammarActive,
      modelUrl,
    };
  }

  return {
    load,
    acceptWaveformFloat,
    retrieveFinalResult,
    onResult,
    onPartialResult,
    dispose,
    getStats,
  };
}
