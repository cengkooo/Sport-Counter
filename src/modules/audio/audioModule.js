import { CONFIG } from "../../core/config.js";
import { bus as defaultBus } from "../../core/eventBus.js";
import { Events } from "../../core/types.js";
import { matchCommand } from "./commandMatcher.js";
import { extractAudioFeatures } from "./dsp.js";
import { createMicStream } from "./micStream.js";
import { createVad } from "./vad.js";
import { createVoskEngine } from "./voskEngine.js";

/**
 * Orkestrasi pipeline Fase 1:
 * Mikrofon (AudioWorklet 16 kHz) -> DSP (RMS/ZCR) -> VAD gate -> Vosk ASR -> CommandMatcher -> Events.COMMAND.
 *
 * @param {Object} [options]
 * @param {{ emit: (event: string, payload: any) => void }} [options.eventBus]
 * @param {number} [options.sampleRate]
 * @param {number} [options.frameMs]
 * @param {number} [options.preRollFrames]
 * @param {number} [options.workerBatchFrames]
 * @param {number} [options.maxSpeechUtteranceMs]
 * @param {number} [options.commandCooldownMs]
 * @param {string} [options.modelUrl]
 * @param {Function} [options.micFactory]
 * @param {Function} [options.engineFactory]
 * @param {Object} [options.vadOptions]
 * @param {Object} [options.matcherOptions]
 * @param {(status: { state: string, message: string, detail?: any }) => void} [options.onStatus]
 * @param {(metrics: { rms: number, zcr: number, speaking: boolean, calibrated: boolean, threshold: number, noiseFloor: number }) => void} [options.onFrameMetrics]
 * @param {(entry: { transcript: string, matched: any, ignored: boolean, ts: number }) => void} [options.onTranscript]
 * @param {() => number} [options.now]
 */
export function createAudioModule(options = {}) {
  const eventBus = options.eventBus ?? defaultBus;
  const sampleRate = options.sampleRate ?? CONFIG.audio.sampleRate;
  const frameMs = options.frameMs ?? CONFIG.audio.frameMs;
  const preRollFrames = Math.max(0, options.preRollFrames ?? CONFIG.audio.vadPreRollFrames);
  const workerBatchFrames = Math.max(
    1,
    options.workerBatchFrames ?? CONFIG.audio.workerBatchFrames ?? 1,
  );
  const maxSpeechUtteranceMs =
    options.maxSpeechUtteranceMs ?? CONFIG.audio.maxSpeechUtteranceMs ?? 3500;
  const commandCooldownMs = options.commandCooldownMs ?? CONFIG.audio.commandCooldownMs;
  const modelUrl = options.modelUrl ?? CONFIG.audio.modelUrl;
  const micFactory = options.micFactory ?? createMicStream;
  const engineFactory = options.engineFactory ?? createVoskEngine;
  const now = options.now ?? (() => performance.now());

  const vad = createVad({ frameMs, ...(options.vadOptions ?? {}) });
  const engine = engineFactory({
    modelUrl,
    sampleRate,
  });

  let mic = null;
  let running = false;
  let modelLoaded = false;
  let preloadPromise = null;
  let lastLoadStats = null;
  let engineSubscribed = false;
  let preRoll = [];
  let pendingSpeechFrames = [];
  let speechStartedAt = null;
  let lastCommand = null;
  let lastCommandTs = -Infinity;

  function emitStatus(state, message, detail) {
    options.onStatus?.({ state, message, detail });
  }

  function flushPendingFrames() {
    if (pendingSpeechFrames.length === 0) return;
    if (pendingSpeechFrames.length === 1) {
      engine.acceptWaveformFloat(pendingSpeechFrames[0], sampleRate);
      pendingSpeechFrames = [];
      return;
    }

    let totalLen = 0;
    for (const chunk of pendingSpeechFrames) {
      totalLen += chunk.length;
    }
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of pendingSpeechFrames) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    pendingSpeechFrames = [];
    engine.acceptWaveformFloat(merged, sampleRate);
  }

  function queueSpeechFrame(frame) {
    pendingSpeechFrames.push(frame);
    if (pendingSpeechFrames.length >= workerBatchFrames) {
      flushPendingFrames();
    }
  }

  /**
   * Muat model Vosk (dapat dipanggil lebih awal di latar belakang sebelum mic dinyalakan).
   * Aman dipanggil berulang kali: membagi satu Promise yang sama.
   */
  async function preload() {
    if (modelLoaded && lastLoadStats) {
      return lastLoadStats;
    }
    if (!preloadPromise) {
      emitStatus("loading_model", "Memuat model suara Vosk...");
      preloadPromise = engine
        .load()
        .then((stats) => {
          modelLoaded = true;
          lastLoadStats = stats;
          emitStatus("model_ready", "Model Vosk siap.", stats);
          return stats;
        })
        .catch((err) => {
          preloadPromise = null;
          modelLoaded = false;
          const message = err instanceof Error ? err.message : "Gagal memuat model suara.";
          emitStatus("error", message, err);
          throw err;
        });
    }
    return preloadPromise;
  }

  function handleTranscript(rawTranscript, ts = now()) {
    const transcript = typeof rawTranscript === "string" ? rawTranscript.trim() : "";
    if (!transcript) return null;

    const matched = matchCommand(transcript, options.matcherOptions);
    if (!matched) {
      options.onTranscript?.({ transcript, matched: null, ignored: true, ts });
      return null;
    }

    if (matched.command === lastCommand && ts - lastCommandTs < commandCooldownMs) {
      options.onTranscript?.({ transcript, matched, ignored: true, ts });
      return null;
    }

    lastCommand = matched.command;
    lastCommandTs = ts;

    options.onTranscript?.({ transcript, matched, ignored: false, ts });
    eventBus.emit(Events.COMMAND, {
      command: matched.command,
      transcript,
      ts,
    });
    return matched;
  }

  function pushPreRoll(frame) {
    if (preRollFrames <= 0) return;
    preRoll.push(frame);
    if (preRoll.length > preRollFrames) {
      preRoll.shift();
    }
  }

  /**
   * Proses satu frame PCM 16 kHz (30 ms) melewati DSP dan gerbang VAD sebelum dikirim ke Vosk.
   * @param {Float32Array} frame
   * @param {number} [ts]
   */
  function handleFrame(frame, ts = now()) {
    const { rms, zcr } = extractAudioFeatures(frame);
    const vadResult = vad.process(rms);

    options.onFrameMetrics?.({
      rms,
      zcr,
      speaking: vadResult.speaking,
      calibrated: vadResult.calibrated,
      threshold: vadResult.threshold,
      noiseFloor: vadResult.noiseFloor,
    });

    if (vadResult.transition === "speech_start") {
      speechStartedAt = ts;
      for (const buffered of preRoll) {
        queueSpeechFrame(buffered);
      }
      preRoll = [];
      queueSpeechFrame(frame);
    } else if (vadResult.speaking) {
      queueSpeechFrame(frame);
      if (vadResult.transition === "speech_end") {
        flushPendingFrames();
        engine.retrieveFinalResult();
        speechStartedAt = null;
      } else if (
        maxSpeechUtteranceMs > 0 &&
        speechStartedAt !== null &&
        ts - speechStartedAt >= maxSpeechUtteranceMs
      ) {
        flushPendingFrames();
        engine.retrieveFinalResult();
        speechStartedAt = ts;
      }
    } else {
      if (vadResult.transition === "speech_end") {
        flushPendingFrames();
        engine.retrieveFinalResult();
        speechStartedAt = null;
      }
      pushPreRoll(frame);
    }

    return { rms, zcr, vad: vadResult, ts };
  }

  async function start() {
    if (running) return engine.getStats();

    try {
      const stats = await preload();

      if (!engineSubscribed) {
        engine.onResult((text) => {
          handleTranscript(text, now());
        });
        engineSubscribed = true;
      }

      emitStatus("starting_mic", "Meminta izin mikrofon...");
      vad.reset();
      preRoll = [];
      pendingSpeechFrames = [];
      speechStartedAt = null;

      mic = await micFactory({
        sampleRate,
        frameMs,
        onFrame: (frame, ts) => handleFrame(frame, ts),
        onError: (message) => {
          running = false;
          mic = null;
          emitStatus("error", message);
        },
      });

      running = true;
      emitStatus("listening", "Mikrofon aktif. Mengkalibrasi kebisingan latar...");
      return stats;
    } catch (err) {
      running = false;
      const message = err instanceof Error ? err.message : "Gagal memulai modul audio.";
      emitStatus("error", message, err);
      throw err;
    }
  }

  async function stop() {
    running = false;
    preRoll = [];
    pendingSpeechFrames = [];
    speechStartedAt = null;
    if (mic) {
      await mic.stop();
      mic = null;
    }
    emitStatus("stopped", "Mikrofon dihentikan.");
  }

  async function dispose() {
    await stop();
    engine.dispose();
    engineSubscribed = false;
    modelLoaded = false;
    preloadPromise = null;
    lastLoadStats = null;
    emitStatus("disposed", "Model suara dilepas dari memori.");
  }

  function isRunning() {
    return running;
  }

  return {
    preload,
    start,
    stop,
    dispose,
    handleFrame,
    handleTranscript,
    isRunning,
    getVadState: () => vad.getState(),
    getEngineStats: () => engine.getStats(),
  };
}
