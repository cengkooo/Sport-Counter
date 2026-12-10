import { CONFIG } from "../../core/config.js";

/**
 * Konversi error getUserMedia kamera ke pesan bahasa Indonesia yang aman bagi pengguna.
 * @param {any} err
 * @returns {string}
 */
export function cameraErrorMessage(err) {
  const name = err?.name;
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Izin kamera ditolak. Izinkan kamera di browser lalu muat ulang.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Kamera tidak ditemukan.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Kamera sedang dipakai aplikasi lain.";
  }
  if (name === "OverconstrainedError") {
    return "Kamera tidak mendukung resolusi atau perangkat yang dipilih.";
  }
  const msg = err instanceof Error && err.message ? err.message : "Kesalahan tidak diketahui";
  return `Gagal memulai kamera: ${msg}`;
}

const trackEndedCleanups = new WeakMap();

/**
 * Buka stream kamera webcam ke elemen <video>.
 *
 * @param {HTMLVideoElement} videoEl
 * @param {Object} [cameraCfg]
 * @param {MediaDevices} [mediaDevices]
 * @param {() => void} [onEnded] callback jika stream kamera terputus di tengah sesi (I5)
 * @returns {Promise<{ stream: MediaStream, width: number, height: number }>}
 */
export async function startCamera(
  videoEl,
  cameraCfg = CONFIG.camera,
  mediaDevices = globalThis.navigator?.mediaDevices,
  onEnded = null,
) {
  if (!videoEl) {
    throw new TypeError("startCamera memerlukan elemen <video>.");
  }
  if (!mediaDevices?.getUserMedia) {
    throw new Error("Browser tidak mendukung akses kamera (getUserMedia).");
  }

  const width = cameraCfg.width ?? CONFIG.camera.width;
  const height = cameraCfg.height ?? CONFIG.camera.height;
  const videoConstraints = {
    width: { ideal: width },
    height: { ideal: height },
    facingMode: "user",
  };
  if (cameraCfg.deviceId) {
    videoConstraints.deviceId = { ideal: cameraCfg.deviceId };
  }

  const stream = await mediaDevices.getUserMedia({
    video: videoConstraints,
    audio: false,
  });

  try {
    videoEl.srcObject = stream;
    await videoEl.play();
  } catch (err) {
    for (const track of stream.getTracks?.() ?? []) {
      track.stop();
    }
    videoEl.srcObject = null;
    throw err;
  }

  if (typeof onEnded === "function" && typeof stream.getVideoTracks === "function") {
    const cleanups = [];
    for (const track of stream.getVideoTracks()) {
      const handleEnded = () => onEnded(track);
      track.addEventListener?.("ended", handleEnded, { once: true });
      cleanups.push(() => track.removeEventListener?.("ended", handleEnded));
    }
    trackEndedCleanups.set(videoEl, cleanups);
  }

  return {
    stream,
    width: videoEl.videoWidth || width,
    height: videoEl.videoHeight || height,
  };
}

/**
 * Hentikan seluruh MediaStreamTrack kamera dan lepaskan dari elemen <video>.
 * @param {HTMLVideoElement | null | undefined} videoEl
 */
export function stopCamera(videoEl) {
  if (videoEl) {
    const cleanups = trackEndedCleanups.get(videoEl);
    if (cleanups) {
      for (const fn of cleanups) fn();
      trackEndedCleanups.delete(videoEl);
    }
  }
  const stream = videoEl?.srcObject;
  if (stream && typeof stream.getTracks === "function") {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
  if (videoEl) {
    videoEl.srcObject = null;
  }
}
