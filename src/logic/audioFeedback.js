/**
 * Feedback audio untuk SessionManager:
 * 1. Beep singkat (Web Audio API oscillator) tiap repetisi valid.
 * 2. Pengumuman suara (speechSynthesis) untuk respon perintah suara.
 *
 * Aman dipanggil di lingkungan tanpa browser audio (mis. Node Vitest).
 *
 * @param {Object} [options]
 * @param {() => AudioContext|null} [options.audioCtxFactory]
 * @param {SpeechSynthesis|null} [options.speechSynth]
 * @param {typeof SpeechSynthesisUtterance|null} [options.UtteranceClass]
 * @param {string} [options.lang="en-US"]
 */
export function createAudioFeedback(options = {}) {
  const audioCtxFactory =
    options.audioCtxFactory ??
    (() => {
      const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
      return AudioCtx ? new AudioCtx() : null;
    });

  const speechSynth =
    options.speechSynth !== undefined ? options.speechSynth : globalThis.speechSynthesis ?? null;
  const UtteranceClass =
    options.UtteranceClass !== undefined
      ? options.UtteranceClass
      : globalThis.SpeechSynthesisUtterance ?? null;
  const defaultLang = options.lang ?? "en-US";

  let audioCtx = null;
  let speaking = false;
  let watchdogId = null;
  const speakingListeners = new Set();

  function emitSpeaking(next) {
    if (speaking === next) return;
    speaking = next;
    for (const fn of speakingListeners) fn(speaking);
  }

  function isSpeaking() {
    return speaking;
  }

  /**
   * Dengarkan perubahan status bicara. Dipakai supaya mikrofon bisa dibisukan
   * selama sistem bersuara, sehingga ucapan sistem tidak tertangkap kembali
   * oleh pengenal suara dan memicu perintah berulang tanpa henti.
   * @param {(speaking: boolean) => void} listener
   * @returns {() => void} fungsi pelepas
   */
  function onSpeakingChange(listener) {
    speakingListeners.add(listener);
    return () => speakingListeners.delete(listener);
  }

  function ensureAudioCtx() {
    if (!audioCtx) {
      audioCtx = audioCtxFactory();
    }
    return audioCtx;
  }

  /**
   * Putar bunyi beep singkat sebagai tanda repetisi sah.
   * @param {Object} [beepOptions]
   * @param {number} [beepOptions.frequency=880]
   * @param {number} [beepOptions.durationMs=110]
   * @param {number} [beepOptions.volume=0.2]
   * @returns {boolean}
   */
  function playBeep(beepOptions = {}) {
    const ctx = ensureAudioCtx();
    if (!ctx) return false;

    const frequency = beepOptions.frequency ?? 880;
    const durationSec = (beepOptions.durationMs ?? 110) / 1000;
    const volume = beepOptions.volume ?? 0.2;

    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime ?? 0;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(frequency, now);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec);
    return true;
  }

  /**
   * Ucapkan teks respon via Web Speech API (speechSynthesis).
   * @param {string} text
   * @param {Object} [speakOptions]
   * @param {string} [speakOptions.lang]
   * @param {number} [speakOptions.rate=1.05]
   * @returns {boolean}
   */
  function speak(text, speakOptions = {}) {
    if (!text || !speechSynth) return false;

    if (typeof speechSynth.cancel === "function") {
      speechSynth.cancel();
    }

    const utterance = UtteranceClass
      ? new UtteranceClass(text)
      : { text, lang: defaultLang, rate: 1.05 };

    utterance.lang = speakOptions.lang ?? defaultLang;
    utterance.rate = speakOptions.rate ?? 1.05;

    const finish = () => {
      if (watchdogId !== null) {
        clearTimeout(watchdogId);
        watchdogId = null;
      }
      emitSpeaking(false);
    };

    utterance.onstart = () => emitSpeaking(true);
    utterance.onend = finish;
    utterance.onerror = finish;

    if (watchdogId !== null) clearTimeout(watchdogId);
    // Sebagian peramban tidak pernah memanggil onend; pengaman agar mikrofon
    // tidak tetap bisu selamanya.
    watchdogId = setTimeout(finish, 700 + text.length * 110);

    emitSpeaking(true);
    speechSynth.speak(utterance);
    return true;
  }

  async function dispose() {
    if (watchdogId !== null) {
      clearTimeout(watchdogId);
      watchdogId = null;
    }
    emitSpeaking(false);
    if (audioCtx && audioCtx.state !== "closed" && typeof audioCtx.close === "function") {
      await audioCtx.close().catch(() => {});
    }
    audioCtx = null;
  }

  return { playBeep, speak, dispose, isSpeaking, onSpeakingChange };
}
