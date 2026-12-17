import { CONFIG } from "../../core/config.js";
import { bus as defaultBus } from "../../core/eventBus.js";
import { Events } from "../../core/types.js";
import { matchCommand } from "./commandMatcher.js";
import { extractAudioFeatures } from "./dsp.js";
import { createMicStream } from "./micStream.js";
import { createVad } from "./vad.js";
import { createVoskEngine } from "./voskEngine.js";
import { createWebSpeechEngine, isWebSpeechSupported } from "./webSpeechEngine.js";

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
  // Mesin ASR: "auto" mencoba Web Speech lebih dulu (0 MB, instan), lalu jatuh ke Vosk offline.
  const engineMode = options.engineMode ?? CONFIG.audio.engine ?? "auto";
  const webSpeechFactory = options.webSpeechFactory ?? createWebSpeechEngine;

  const vad = createVad({ frameMs, ...(options.vadOptions ?? {}) });
  const engine = engineFactory({
    modelUrl,
    sampleRate,
  });

  let mic = null;
  let running = false;
  let webEngine = null;
  let activeEngine = "vosk";
  // true selama sistem bersuara (umpan balik TTS): semua transkrip dan frame
  // dibuang supaya ucapan sistem tidak terbaca ulang sebagai perintah.
  let muted = false;
  // Kegagalan layanan Web Speech berturut-turut; sesi pengenalan memang ditutup
  // berkala oleh Chrome/Edge sehingga putus sesaat bukan alasan ganti mesin.
  let webSpeechFailures = 0;
  let webSpeechRetryTimer = null;
  const webSpeechMaxFailures = Number(CONFIG.audio.webSpeechMaxFailures) || 3;
  // Batas waktu pembuangan transkrip setelah sistem selesai bersuara, supaya
  // gema ucapan yang baru sampai ke pengenal tidak ikut jadi perintah.
  let ignoreResultsUntil = 0;
  const voiceResumeGuardMs = Number(CONFIG.audio.voiceResumeGuardMs) || 900;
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
    if (muted) return null;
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
    if (muted) return null;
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

  /**
   * Bisukan/bunyikan pengenalan suara. Dipakai oleh umpan balik TTS.
   *
   * Penting: pengenal TIDAK dihentikan saat bisu. Menghentikan lalu menyalakan
   * ulang pengenal setiap kali sistem bersuara membuat sesi Web Speech di Chrome
   * mati-permanen (restart bertabrakan dengan onend -> InvalidStateError), dan
   * itulah yang membuat perintah suara hanya bisa dipakai sekali. Cukup tahan
   * transkripnya, lalu tahan sebentar lagi setelah bunyi untuk membuang gema.
   * @param {boolean} flag
   */
  function setMuted(flag) {
    const next = Boolean(flag);
    if (muted === next) return;
    muted = next;
    if (!next) {
      ignoreResultsUntil = Date.now() + voiceResumeGuardMs;
    }
  }

  function isMuted() {
    return muted;
  }

  /** Coba nyalakan ulang Web Speech setelah gangguan sesaat. */
  function scheduleWebSpeechRetry() {
    if (webSpeechRetryTimer !== null) clearTimeout(webSpeechRetryTimer);
    webSpeechRetryTimer = setTimeout(() => {
      webSpeechRetryTimer = null;
      if (!running || muted || !webEngine) return;
      void Promise.resolve(webEngine.start()).catch(() => {
        // Percobaan berikutnya dijadwalkan oleh onError bila masih gagal.
      });
    }, Number(CONFIG.audio.webSpeechRestartDelayMs) || 700);
  }

  /**
   * Nyalakan Vosk offline (model lokal, pipeline DSP+VAD internal).
   * @returns {Promise<{loadTimeMs: number|null, grammarActive: boolean}>}
   */
  async function startVosk() {
    const stats = await preload();

    if (!engineSubscribed) {
      engine.onResult((text) => {
        if (muted || Date.now() < ignoreResultsUntil) return;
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
    activeEngine = "vosk";
    emitStatus("listening", "Mikrofon aktif (Vosk offline). Mengkalibrasi kebisingan latar...", {
      engine: "vosk",
    });
    return stats;
  }

  /**
   * Coba jalankan Web Speech API. Web Speech menangani mikrofonnya sendiri, sehingga
   * DSP/VAD/buffer PCM internal dilewati dan transkrip langsung masuk ke matcher.
   * @returns {Promise<boolean>} true bila berhasil aktif
   */
  async function startWebSpeech() {
    if (engineMode === "vosk" || !isWebSpeechSupported()) return false;

    if (!webEngine) {
      webEngine = webSpeechFactory({ lang: CONFIG.audio.speechLang ?? "en-US" });
      webEngine.onResult((text) => {
        if (muted || Date.now() < ignoreResultsUntil) return;
        webSpeechFailures = 0;
        handleTranscript(text, now());
      });
      webEngine.onError((code) => {
        if (code === "not-allowed" || code === "service-not-allowed") {
          running = false;
          emitStatus("error", "Izin mikrofon ditolak browser.", code);
          return;
        }

        // Putus sesaat (mis. "network" saat Chrome/Edge menutup lalu membuka ulang
        // sesi pengenalan) BUKAN alasan membuang mesin ini. Coba nyalakan ulang
        // lebih dulu; Vosk baru dipakai setelah beberapa kegagalan berturut-turut.
        webSpeechFailures += 1;
        if (webSpeechFailures < webSpeechMaxFailures) {
          emitStatus(
            "listening",
            `Web Speech terputus (${code}), menyambung ulang (${webSpeechFailures}/${webSpeechMaxFailures})...`,
            { engine: "webspeech", retrying: true, reason: code, attempt: webSpeechFailures },
          );
          scheduleWebSpeechRetry();
          return;
        }

        emitStatus(
          "error",
          `Web Speech gagal ${webSpeechFailures}x (${code}). Beralih ke Vosk offline...`,
          code,
        );
        void switchToVosk();
      });
    }

    emitStatus("starting_mic", "Menyiapkan pengenalan suara browser...");
    await webEngine.start();
    running = true;
    activeEngine = "webspeech";
    webSpeechFailures = 0;
    emitStatus("listening", "Mikrofon aktif (Web Speech).", { engine: "webspeech" });
    return true;
  }

  /** Hentikan Web Speech lalu jalankan Vosk sebagai cadangan. */
  async function switchToVosk() {
    webSpeechFailures = 0;
    if (webSpeechRetryTimer !== null) {
      clearTimeout(webSpeechRetryTimer);
      webSpeechRetryTimer = null;
    }
    try {
      if (webEngine) await webEngine.stop();
    } catch {
      // abaikan
    }
    try {
      await startVosk();
    } catch (err) {
      running = false;
      const message = err instanceof Error ? err.message : "Gagal memuat Vosk.";
      emitStatus("error", message, err);
    }
  }

  async function start() {
    if (running) {
      return activeEngine === "webspeech" ? { engine: "webspeech" } : engine.getStats();
    }

    try {
      if (await startWebSpeech()) return { engine: "webspeech" };
    } catch (err) {
      emitStatus(
        "loading_model",
        "Web Speech gagal dimulai, beralih ke Vosk offline...",
        err instanceof Error ? err.message : String(err),
      );
      try {
        if (webEngine) await webEngine.stop();
      } catch {
        // abaikan
      }
    }

    try {
      return await startVosk();
    } catch (err) {
      running = false;
      const message = err instanceof Error ? err.message : "Gagal memulai modul audio.";
      emitStatus("error", message, err);
      throw err;
    }
  }

  async function stop() {
    running = false;
    if (webSpeechRetryTimer !== null) {
      clearTimeout(webSpeechRetryTimer);
      webSpeechRetryTimer = null;
    }
    preRoll = [];
    pendingSpeechFrames = [];
    speechStartedAt = null;
    if (webEngine) {
      try {
        await webEngine.stop();
      } catch {
        // abaikan
      }
    }
    if (mic) {
      await mic.stop();
      mic = null;
    }
    emitStatus("stopped", "Mikrofon dihentikan.");
  }

  async function dispose() {
    await stop();
    if (webEngine) {
      webEngine.dispose();
      webEngine = null;
    }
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
    setMuted,
    isMuted,
    getVadState: () => vad.getState(),
    getEngineStats: () => engine.getStats(),
    getEngineInfo: () => ({
      requested: engineMode,
      active: activeEngine,
      webSpeechSupported: isWebSpeechSupported(),
    }),
  };
}
