import { Exercise, FlowDirection } from "../core/types.js";
import { computeEvaluationMetrics } from "./videoUploadHelper.js";

const CAMERA_HINTS = Object.freeze({
  [Exercise.SQUAT]:
    "Posisi kamera: berdiri tampak depan atau samping, seluruh badan (pinggul, lutut, pergelangan kaki) terlihat.",
  [Exercise.PUSHUP]:
    "Posisi kamera: rendah di depan badan; kepala dan kedua bahu harus terlihat (tahan posisi atas ~1 detik untuk kalibrasi).",
  [Exercise.JUMPING_JACK]:
    "Posisi kamera: berdiri tampak depan, seluruh badan terlihat dan beri ruang di atas kepala untuk lengan terangkat.",
});

function formatTimeSec(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  const mm = String(Math.floor(total / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

/**
 * Mengelola tampilan stage kamera/video upload, canvas skeleton & flow,
 * status pose/flow, FPS, petunjuk posisi kamera (U1), dan sudut sendi debugging.
 *
 * @param {Object} options
 * @param {() => Promise<void> | void} options.onStartCamera
 * @param {() => void} options.onStopCamera
 * @param {(file: File) => Promise<void> | void} [options.onSelectVideoFile]
 * @param {() => void} [options.onToggleVideoPlay]
 * @param {() => void} [options.onReplayVideo]
 * @param {() => void} [options.onCloseVideo]
 * @param {(visible: boolean) => void} [options.onToggleFlowOverlay]
 * @param {(enabled: boolean) => void} [options.onToggleFlowValidation]
 * @param {(enabled: boolean) => void} [options.onToggleLightMode]
 */
export function createPoseStageView(options) {
  const stageBox = document.getElementById("stage-box");
  const stageContainer = document.getElementById("stage-container");
  const video = document.getElementById("video");
  const flowCanvas = document.getElementById("flow-overlay");
  const canvas = document.getElementById("overlay");
  const btnStartCamera = document.getElementById("btn-start-camera");
  const btnStopCamera = document.getElementById("btn-stop-camera");
  const btnUploadVideo = document.getElementById("btn-upload-video");
  const inputVideoFile = document.getElementById("input-video-file");
  const statusEl = document.getElementById("pose-status");
  const flowBadgeEl = document.getElementById("flow-badge");
  const fpsEl = document.getElementById("pose-fps");
  const hintEl = document.getElementById("camera-hint");

  const videoBarEl = document.getElementById("video-bar");
  const videoFilenameEl = document.getElementById("video-filename");
  const videoTimeEl = document.getElementById("video-time");
  const btnVideoPlay = document.getElementById("btn-video-play");
  const btnVideoReplay = document.getElementById("btn-video-replay");
  const btnVideoClose = document.getElementById("btn-video-close");
  const inputGtReps = document.getElementById("input-gt-reps");
  const videoEvalTextEl = document.getElementById("video-eval-text");

  const chkFlowOverlay = document.getElementById("chk-flow-overlay");
  const chkFlowValidation = document.getElementById("chk-flow-validation");
  const chkLightMode = document.getElementById("chk-light-mode");
  const anglesDetails = document.getElementById("angles-details");

  const angleEls = {
    elbowL: document.getElementById("angle-lelbow"),
    elbowR: document.getElementById("angle-relbow"),
    kneeL: document.getElementById("angle-lknee"),
    kneeR: document.getElementById("angle-rknee"),
  };

  let latestReps = 0;
  let cameraActive = false;
  let videoActive = false;
  let lastAngles = null;
  let lastStatusKey = "";
  let lastFlowKey = "";
  let lastFpsText = "";
  let lastVideoTimeText = "";
  let lastVideoPlayText = "";

  function syncMediaActiveState() {
    if (stageBox) {
      stageBox.classList.toggle("is-media-active", cameraActive || videoActive);
    }
  }

  function syncCanvasAlignment() {
    if (!canvas || !flowCanvas) return;
    if (canvas.width > 0 && flowCanvas.width !== canvas.width) {
      flowCanvas.width = canvas.width;
    }
    if (canvas.height > 0 && flowCanvas.height !== canvas.height) {
      flowCanvas.height = canvas.height;
    }
  }

  if (stageBox && typeof globalThis.ResizeObserver === "function") {
    const resizeObserver = new globalThis.ResizeObserver(() => {
      syncCanvasAlignment();
    });
    resizeObserver.observe(stageBox);
  }

  btnStartCamera.addEventListener("click", () => {
    options?.onStartCamera?.();
  });

  btnStopCamera.addEventListener("click", () => {
    options?.onStopCamera?.();
  });

  btnUploadVideo?.addEventListener("click", () => {
    inputVideoFile?.click();
  });

  inputVideoFile?.addEventListener("change", () => {
    const file = inputVideoFile.files?.[0];
    inputVideoFile.value = "";
    if (file) {
      options?.onSelectVideoFile?.(file);
    }
  });

  btnVideoPlay?.addEventListener("click", () => {
    options?.onToggleVideoPlay?.();
  });

  btnVideoReplay?.addEventListener("click", () => {
    options?.onReplayVideo?.();
  });

  btnVideoClose?.addEventListener("click", () => {
    options?.onCloseVideo?.();
  });

  inputGtReps?.addEventListener("input", () => {
    refreshEvalText();
  });

  chkFlowOverlay?.addEventListener("change", () => {
    options?.onToggleFlowOverlay?.(Boolean(chkFlowOverlay.checked));
  });

  chkFlowValidation?.addEventListener("change", () => {
    options?.onToggleFlowValidation?.(Boolean(chkFlowValidation.checked));
  });

  chkLightMode?.addEventListener("change", () => {
    options?.onToggleLightMode?.(Boolean(chkLightMode.checked));
  });

  anglesDetails?.addEventListener("toggle", () => {
    if (anglesDetails.open) {
      renderAngles(lastAngles);
    }
  });

  function refreshEvalText() {
    if (!videoEvalTextEl || !inputGtReps) return;
    const raw = inputGtReps.value.trim();
    if (!raw) {
      videoEvalTextEl.textContent = "Isi GT untuk hitung Akurasi & MAE";
      return;
    }
    const gt = Number(raw);
    const metrics = computeEvaluationMetrics(latestReps, gt);
    if (!metrics) {
      videoEvalTextEl.textContent = "GT tidak valid";
      return;
    }
    videoEvalTextEl.textContent = `P=${metrics.predicted}, G=${metrics.groundTruth}, MAE=${metrics.absError}, Akurasi=${metrics.accuracyPct.toFixed(1)}%`;
  }

  function setCameraRunning(isRunning) {
    cameraActive = Boolean(isRunning);
    btnStartCamera.disabled = cameraActive;
    btnStartCamera.title = cameraActive ? "Kamera sudah aktif" : "";
    btnStopCamera.disabled = !cameraActive;
    btnStopCamera.title = cameraActive ? "" : "Kamera belum menyala";
    syncMediaActiveState();
  }

  function setVideoMode(active, filename = "") {
    videoActive = Boolean(active);
    if (stageContainer) {
      stageContainer.classList.toggle("unmirrored", videoActive);
    }
    if (videoBarEl) {
      videoBarEl.classList.toggle("hidden", !videoActive);
    }
    if (videoFilenameEl) {
      videoFilenameEl.textContent = videoActive ? filename : "-";
    }
    if (!videoActive && videoTimeEl) {
      videoTimeEl.textContent = "00:00 / 00:00";
    }
    syncMediaActiveState();
    refreshEvalText();
  }

  function setVideoPlaybackState(isPlaying, currentSec = 0, durationSec = 0) {
    if (btnVideoPlay) {
      const nextLabel = isPlaying ? "Jeda Video" : "Putar";
      if (nextLabel !== lastVideoPlayText) {
        lastVideoPlayText = nextLabel;
        btnVideoPlay.textContent = nextLabel;
      }
    }
    if (videoTimeEl) {
      const nextTime = `${formatTimeSec(currentSec)} / ${formatTimeSec(durationSec)}`;
      if (nextTime !== lastVideoTimeText) {
        lastVideoTimeText = nextTime;
        videoTimeEl.textContent = nextTime;
      }
    }
  }

  function setEvalPredictedReps(reps) {
    latestReps = Number.isFinite(reps) ? reps : 0;
    refreshEvalText();
  }

  function setStatus(text, level = "warn") {
    const key = `${level}:${text}`;
    if (key === lastStatusKey) return;
    lastStatusKey = key;
    statusEl.textContent = text;
    statusEl.className =
      level === "ok"
        ? "status-pill status-ok"
        : level === "err"
          ? "status-pill status-err"
          : "status-pill status-warn";
  }

  function setFlowStatus(text, level = "muted", direction = FlowDirection.NONE, tooltip = "") {
    if (!flowBadgeEl) return;
    const activeDir = direction && direction !== FlowDirection.NONE;
    const cls =
      level === "err"
        ? "badge badge-err"
        : level === "warn"
          ? "badge badge-warn"
          : level === "ok" || activeDir
            ? "badge badge-ok"
            : "badge";
    const tip = typeof tooltip === "string" ? tooltip : "";
    const key = `${cls}:${text}:${tip}`;
    if (key === lastFlowKey) return;
    lastFlowKey = key;
    flowBadgeEl.textContent = text;
    flowBadgeEl.className = cls;
    if (tip) {
      flowBadgeEl.setAttribute("title", tip);
    } else {
      flowBadgeEl.removeAttribute("title");
    }
  }

  function setFps(fps) {
    const text = Number.isFinite(fps) && fps > 0 ? `${fps.toFixed(0)} FPS` : "- FPS";
    if (text === lastFpsText) return;
    lastFpsText = text;
    fpsEl.textContent = text;
  }

  function setExerciseHint(exercise) {
    hintEl.textContent = CAMERA_HINTS[exercise] ?? "";
  }

  function renderAngles(angles) {
    for (const [key, el] of Object.entries(angleEls)) {
      const val = angles?.[key];
      const next = Number.isFinite(val) ? `${Math.round(val)}°` : "-";
      if (el.textContent !== next) {
        el.textContent = next;
      }
    }
  }

  function setAngles(angles) {
    lastAngles = angles;
    if (anglesDetails && !anglesDetails.open) return;
    renderAngles(angles);
  }

  setCameraRunning(false);
  setVideoMode(false);
  setExerciseHint(Exercise.SQUAT);
  setAngles(null);

  return {
    getElements: () => ({ video, canvas, flowCanvas }),
    setCameraRunning,
    setVideoMode,
    setVideoPlaybackState,
    setEvalPredictedReps,
    setStatus,
    setFlowStatus,
    setFps,
    setExerciseHint,
    setAngles,
  };
}
