import { CONFIG } from "../../core/config.js";
import { resampleLinear } from "./dsp.js";

/**
 * Ubah error Web Audio / getUserMedia menjadi pesan yang jelas bagi pengguna.
 * @param {unknown} err
 * @returns {string}
 */
export function formatMicError(err) {
  const name = err && typeof err === "object" && "name" in err ? String(err.name) : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Izin mikrofon ditolak. Aktifkan izin mikrofon di pengaturan browser lalu coba lagi.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Mikrofon tidak ditemukan. Pastikan perangkat mikrofon tersambung.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Mikrofon sedang dipakai aplikasi lain atau tidak dapat dibaca.";
  }
  if (name === "SecurityError") {
    return "Akses mikrofon membutuhkan koneksi aman (HTTPS atau localhost).";
  }
  if (err instanceof Error && err.message) {
    return `Gagal mengakses mikrofon: ${err.message}`;
  }
  return "Gagal mengakses mikrofon.";
}

/**
 * Tangkap stream audio mikrofon dengan AudioContext 16 kHz dan AudioWorklet,
 * lalu kirim frame PCM berukuran tetap (default 30 ms = 480 sampel) ke callback.
 *
 * @param {Object} options
 * @param {(frame: Float32Array, ts: number) => void} options.onFrame
 * @param {(message: string, err?: unknown) => void} [options.onError]
 * @param {number} [options.sampleRate]
 * @param {number} [options.frameMs]
 */
export async function createMicStream(options) {
  const { onFrame, onError } = options ?? {};
  if (typeof onFrame !== "function") {
    throw new TypeError("createMicStream memerlukan callback onFrame.");
  }

  const targetSampleRate = options.sampleRate ?? CONFIG.audio.sampleRate;
  const frameMs = options.frameMs ?? CONFIG.audio.frameMs;
  const frameSize = Math.max(1, Math.round((targetSampleRate * frameMs) / 1000));

  if (!navigator?.mediaDevices?.getUserMedia) {
    const message = "Browser tidak mendukung akses mikrofon (getUserMedia).";
    onError?.(message);
    throw new Error(message);
  }

  const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioCtx) {
    const message = "Browser tidak mendukung Web Audio API.";
    onError?.(message);
    throw new Error(message);
  }

  let mediaStream = null;
  let audioContext = null;
  let sourceNode = null;
  let workletNode = null;
  let muteGain = null;
  let pending = new Float32Array(0);
  let stopped = false;
  let trackCleanups = [];

  function clearTrackListeners() {
    for (const fn of trackCleanups) fn();
    trackCleanups = [];
  }

  function appendAndEmitFrames(samples) {
    if (stopped || samples.length === 0) return;

    const merged = new Float32Array(pending.length + samples.length);
    merged.set(pending, 0);
    merged.set(samples, pending.length);

    let offset = 0;
    while (offset + frameSize <= merged.length) {
      const frame = merged.slice(offset, offset + frameSize);
      onFrame(frame, performance.now());
      offset += frameSize;
    }
    pending = merged.slice(offset);
  }

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: false,
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: targetSampleRate,
      },
    });

    audioContext = new AudioCtx({ sampleRate: targetSampleRate });
    if (audioContext.state === "suspended") {
      // Safari/Mac memerlukan resume() di dalam user gesture.
      await audioContext.resume();
    }

    if (!audioContext.audioWorklet) {
      throw new Error("Browser tidak mendukung AudioWorklet.");
    }

    const workletUrl = new URL("./pcmWorklet.js", import.meta.url);
    await audioContext.audioWorklet.addModule(workletUrl);

    sourceNode = audioContext.createMediaStreamSource(mediaStream);
    workletNode = new AudioWorkletNode(audioContext, "pcm-frame-processor", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
    });

    // Hubungkan ke GainNode bernilai 0 agar Safari tetap menjalankan grafik audio tanpa feedback speaker.
    muteGain = audioContext.createGain();
    muteGain.gain.value = 0;

    const actualSampleRate = audioContext.sampleRate || targetSampleRate;
    workletNode.port.onmessage = (event) => {
      if (stopped || !(event.data instanceof Float32Array)) return;
      const chunk =
        actualSampleRate === targetSampleRate
          ? event.data
          : resampleLinear(event.data, actualSampleRate, targetSampleRate);
      appendAndEmitFrames(chunk);
    };

    sourceNode.connect(workletNode);
    workletNode.connect(muteGain);
    muteGain.connect(audioContext.destination);

    if (typeof mediaStream.getAudioTracks === "function") {
      for (const track of mediaStream.getAudioTracks()) {
        const handleTrackEnded = async () => {
          if (stopped) return;
          await stop();
          const msg = "Mikrofon terputus di tengah sesi. Periksa sambungan mikrofon lalu aktifkan ulang.";
          onError?.(msg);
        };
        track.addEventListener?.("ended", handleTrackEnded, { once: true });
        trackCleanups.push(() => track.removeEventListener?.("ended", handleTrackEnded));
      }
    }
  } catch (err) {
    await stop();
    const message = formatMicError(err);
    onError?.(message, err);
    throw new Error(message, { cause: err });
  }

  async function resume() {
    if (audioContext && audioContext.state === "suspended") {
      await audioContext.resume();
    }
  }

  async function stop() {
    stopped = true;
    clearTrackListeners();
    pending = new Float32Array(0);
    if (workletNode) {
      workletNode.port.onmessage = null;
      workletNode.disconnect();
      workletNode = null;
    }
    if (sourceNode) {
      sourceNode.disconnect();
      sourceNode = null;
    }
    if (muteGain) {
      muteGain.disconnect();
      muteGain = null;
    }
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) {
        track.stop();
      }
      mediaStream = null;
    }
    if (audioContext && audioContext.state !== "closed") {
      await audioContext.close().catch(() => {});
      audioContext = null;
    }
  }

  return {
    sampleRate: targetSampleRate,
    actualSampleRate: audioContext?.sampleRate ?? targetSampleRate,
    frameSize,
    resume,
    stop,
  };
}
