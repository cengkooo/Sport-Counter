import { Exercise } from "../core/types.js";

const CAMERA_HINTS = Object.freeze({
  [Exercise.SQUAT]:
    "Posisi kamera: berdiri tampak depan atau samping, seluruh badan (pinggul, lutut, pergelangan kaki) terlihat.",
  [Exercise.PUSHUP]:
    "Posisi kamera: rendah di depan badan; kepala dan kedua bahu harus terlihat (tahan posisi atas ~1 detik untuk kalibrasi).",
  [Exercise.JUMPING_JACK]:
    "Posisi kamera: berdiri tampak depan, seluruh badan terlihat dan beri ruang di atas kepala untuk lengan terangkat.",
});

/**
 * Mengelola tampilan stage kamera, canvas skeleton, status pose, FPS,
 * petunjuk posisi kamera per olahraga (U1), dan sudut sendi debugging.
 *
 * @param {Object} options
 * @param {() => Promise<void> | void} options.onStartCamera
 * @param {() => void} options.onStopCamera
 */
export function createPoseStageView(options) {
  const video = document.getElementById("video");
  const canvas = document.getElementById("overlay");
  const btnStartCamera = document.getElementById("btn-start-camera");
  const btnStopCamera = document.getElementById("btn-stop-camera");
  const statusEl = document.getElementById("pose-status");
  const fpsEl = document.getElementById("pose-fps");
  const hintEl = document.getElementById("camera-hint");

  const angleEls = {
    elbowL: document.getElementById("angle-lelbow"),
    elbowR: document.getElementById("angle-relbow"),
    kneeL: document.getElementById("angle-lknee"),
    kneeR: document.getElementById("angle-rknee"),
  };

  btnStartCamera.addEventListener("click", () => {
    options?.onStartCamera?.();
  });

  btnStopCamera.addEventListener("click", () => {
    options?.onStopCamera?.();
  });

  function setCameraRunning(isRunning) {
    btnStartCamera.disabled = Boolean(isRunning);
    btnStopCamera.disabled = !isRunning;
  }

  function setStatus(text, level = "warn") {
    statusEl.textContent = text;
    statusEl.className =
      level === "ok" ? "status-ok" : level === "err" ? "status-err" : "status-warn";
  }

  function setFps(fps) {
    fpsEl.textContent = Number.isFinite(fps) && fps > 0 ? `${fps.toFixed(0)} FPS` : "- FPS";
  }

  function setExerciseHint(exercise) {
    hintEl.textContent = CAMERA_HINTS[exercise] ?? "";
  }

  function setAngles(angles) {
    for (const [key, el] of Object.entries(angleEls)) {
      const val = angles?.[key];
      el.textContent = Number.isFinite(val) ? `${Math.round(val)}°` : "-";
    }
  }

  setCameraRunning(false);
  setExerciseHint(Exercise.SQUAT);
  setAngles(null);

  return {
    getElements: () => ({ video, canvas }),
    setCameraRunning,
    setStatus,
    setFps,
    setExerciseHint,
    setAngles,
  };
}
