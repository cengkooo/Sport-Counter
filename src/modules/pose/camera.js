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
 * Tentukan target resolusi ideal berdasarkan orientasi viewport agar sensor
 * kamera tidak ter-crop (desktop 16:9 wide, mobile portrait 4:3).
 *
 * @param {Object} [cameraCfg]
 * @returns {{ width: number, height: number }}
 */
function resolveCameraTargetDimensions(cameraCfg = CONFIG.camera) {
  const isPortraitViewport =
    typeof globalThis.innerWidth === "number" &&
    typeof globalThis.innerHeight === "number" &&
    globalThis.innerHeight > globalThis.innerWidth;
  const hasPortraitOverride =
    cameraCfg?.portraitWidth != null ||
    cameraCfg?.portraitHeight != null ||
    cameraCfg === CONFIG.camera;

  if (isPortraitViewport && hasPortraitOverride) {
    return {
      width:
        cameraCfg?.portraitWidth ??
        CONFIG.camera.portraitWidth ??
        cameraCfg?.width ??
        CONFIG.camera.width,
      height:
        cameraCfg?.portraitHeight ??
        CONFIG.camera.portraitHeight ??
        cameraCfg?.height ??
        CONFIG.camera.height,
    };
  }

  return {
    width: cameraCfg?.width ?? CONFIG.camera.width,
    height: cameraCfg?.height ?? CONFIG.camera.height,
  };
}

/**
 * Turunkan zoom track kamera ke nilai minimum yang didukung perangkat (mis. 0.5x/1x)
 * supaya field of view selebar mungkin tanpa melempar error pada browser yang tidak mendukung.
 *
 * @param {MediaStream} stream
 * @param {Object} [cameraCfg]
 */
async function applyWidestZoom(stream, cameraCfg = CONFIG.camera) {
  if ((cameraCfg?.preferWidestZoom ?? CONFIG.camera.preferWidestZoom) === false) {
    return;
  }
  const track = stream?.getVideoTracks?.()?.[0];
  if (
    !track ||
    typeof track.getCapabilities !== "function" ||
    typeof track.applyConstraints !== "function"
  ) {
    return;
  }
  try {
    const caps = track.getCapabilities();
    const minZoom = caps?.zoom?.min;
    if (!Number.isFinite(minZoom)) return;
    const settings = typeof track.getSettings === "function" ? track.getSettings() : null;
    if (Number.isFinite(settings?.zoom) && settings.zoom <= minZoom) return;
    await track.applyConstraints({ advanced: [{ zoom: minZoom }] });
  } catch {
    // Abaikan jika perangkat/driver menolak perubahan zoom; tetap pakai stream aktif.
  }
}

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

  const { width, height } = resolveCameraTargetDimensions(cameraCfg);
  const videoConstraints = {
    width: { ideal: width },
    height: { ideal: height },
    facingMode: "user",
  };
  if (cameraCfg?.deviceId) {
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

  await applyWidestZoom(stream, cameraCfg);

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
