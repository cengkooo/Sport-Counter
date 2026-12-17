import { CONFIG } from "../../core/config.js";

/**
 * Pembungkus Web Speech API (SpeechRecognition) sebagai mesin ASR alternatif.
 *
 * Keunggulan dibanding Vosk: tidak ada model yang harus diunduh (±40 MB) dan tidak
 * ada ekstraksi WASM, sehingga langsung siap. Kekurangan: pemrosesan dilakukan oleh
 * layanan browser (Chrome/Edge mengirim audio ke server) sehingga butuh koneksi internet
 * dan tidak bisa diklaim sebagai pemrosesan lokal sepenuhnya.
 *
 * Antarmuka sengaja dibuat minimal (start/stop/onResult/onError) karena Web Speech
 * menangani mikrofonnya sendiri — DSP, VAD, dan buffer PCM milik aplikasi tidak dipakai
 * pada mode ini.
 *
 * @param {Object} [options]
 * @param {string} [options.lang]
 */

const FATAL_ERRORS = new Set(["not-allowed", "service-not-allowed"]);

export function getSpeechRecognitionCtor() {
  return globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition ?? null;
}

export function isWebSpeechSupported() {
  return typeof getSpeechRecognitionCtor() === "function";
}

export function createWebSpeechEngine(options = {}) {
  const lang = options.lang ?? "en-US";
  const resultListeners = new Set();
  const errorListeners = new Set();

  let recognizer = null;
  let running = false;
  let disposed = false;
  let restartTimer = null;
  // Chrome/Edge menutup sesi pengenalan secara berkala (jeda hening, batas layanan).
  // Menyalakan ulang terlalu cepat justru memicu galat layanan, jadi jeda diciutkan
  // bertahap dan direset setiap sesi benar-benar berhasil dimulai.
  const BASE_RESTART_MS = Number(CONFIG.audio.webSpeechRestartDelayMs) || 700;
  const MAX_RESTART_MS = 5000;
  let restartDelayMs = BASE_RESTART_MS;

  function emitResult(text) {
    for (const fn of resultListeners) fn(text);
  }

  function emitError(code) {
    for (const fn of errorListeners) fn(code);
  }

  function buildRecognizer() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) throw new Error("Web Speech API tidak didukung browser ini.");

    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      // Ambil hanya segmen final; interim diabaikan agar perintah tidak terbaca ganda.
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) {
          finalText += result[0]?.transcript ?? "";
        }
      }
      const text = finalText.trim();
      if (text) emitResult(text);
    };

    rec.onerror = (event) => {
      const code = event?.error ?? "unknown";
      // 'no-speech' & 'aborted' adalah kejadian normal, bukan kegagalan.
      if (code === "no-speech" || code === "aborted") return;
      // Sesi pengenalan sudah mati: tandai berhenti supaya pemanggil boleh
      // menyalakannya ulang (start() akan mengabaikan bila running masih true).
      running = false;
      emitError(code);
    };

    rec.onstart = () => {
      // Sesi benar-benar berjalan: reset jeda mencoba ulang.
      restartDelayMs = BASE_RESTART_MS;
    };

    rec.onend = () => {
      // Chrome/Edge menghentikan layanan setelah jeda hening; nyalakan lagi selama
      // sesi masih aktif supaya pengguna tidak perlu menekan tombol ulang.
      if (!running || disposed) return;
      if (restartTimer !== null) clearTimeout(restartTimer);
      const delay = restartDelayMs;
      restartDelayMs = Math.min(restartDelayMs * 2, MAX_RESTART_MS);
      restartTimer = setTimeout(() => {
        restartTimer = null;
        try {
          recognizer?.start();
        } catch {
          // start() ganda diabaikan; onend berikutnya akan mencoba lagi.
        }
      }, delay);
    };

    return rec;
  }

  async function start() {
    if (running) return;
    disposed = false;
    if (!recognizer) recognizer = buildRecognizer();
    running = true;
    try {
      recognizer.start();
    } catch (err) {
      // InvalidStateError berarti pengenal sebenarnya sudah berjalan (mis. onend
      // sudah menyalakannya ulang). Perlakukan sebagai sukses, jangan matikan mesin.
      if (err && err.name === "InvalidStateError") return;
      running = false;
      throw err;
    }
  }

  async function stop() {
    running = false;
    if (restartTimer !== null) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (recognizer) {
      try {
        recognizer.stop();
      } catch {
        // Abaikan: recognizer mungkin sudah berhenti sendiri.
      }
    }
  }

  function dispose() {
    disposed = true;
    void stop();
    recognizer = null;
    resultListeners.clear();
    errorListeners.clear();
  }

  function onResult(listener) {
    resultListeners.add(listener);
    return () => resultListeners.delete(listener);
  }

  function onError(listener) {
    errorListeners.add(listener);
    return () => errorListeners.delete(listener);
  }

  return {
    start,
    stop,
    dispose,
    onResult,
    onError,
    isRunning: () => running,
    getLang: () => lang,
  };
}
