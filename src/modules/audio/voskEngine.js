import { createModel } from "vosk-browser";
import { CONFIG } from "../../core/config.js";
import { COMMAND_GRAMMAR } from "./commandMatcher.js";

/**
 * Selesaikan URL model ke URL absolut agar fetch di dalam Web Worker blob: vosk-browser
 * tetap mengarah ke origin dan sub-path aplikasi yang benar.
 * @param {string} modelUrl
 * @returns {string}
 */
export function resolveModelUrl(modelUrl) {
  if (!modelUrl) return modelUrl;
  if (/^(https?:|blob:|data:)/i.test(modelUrl)) return modelUrl;
  if (globalThis.location?.href) {
    return new URL(modelUrl, globalThis.location.href).href;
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
  const createModelFn = options.createModelFn ?? createModel;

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
      const t0 = performance.now();
      model = await createModelFn(resolvedUrl, logLevel);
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
