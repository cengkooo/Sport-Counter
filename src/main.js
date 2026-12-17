import "./ui/styles.css";
import { APP_NAME, APP_VERSION, CONFIG } from "./core/config.js";
import { bus } from "./core/eventBus.js";
import {
  Command,
  Events,
  Exercise,
  FlowDirection,
  SessionStatus,
  emptyFlowResult,
  emptyPoseResult,
} from "./core/types.js";
import { createAudioFeedback, createSessionManager, wireSessionBus } from "./logic/index.js";
import { createAudioModule } from "./modules/audio/audioModule.js";
import { extractAudioFeatures } from "./modules/audio/dsp.js";
import { createMicStream } from "./modules/audio/micStream.js";
import { createVad } from "./modules/audio/vad.js";
import { createFlowModule } from "./modules/flow/index.js";
import { createPoseModule } from "./modules/pose/index.js";
import {
  createAudioDebugView,
  createPoseStageView,
  createStatusPanelView,
} from "./ui/index.js";
import { validateVideoFile } from "./ui/videoUploadHelper.js";

const appStatusEl = document.getElementById("app-status");
appStatusEl.textContent = `${APP_NAME} v${APP_VERSION}: Pose, Optical Flow, Audio, & SessionManager terhubung via event bus.`;
const voiceStatusEl = document.getElementById("voice-status");
const transcriptPillEl = document.getElementById("voice-transcript-pill");
const btnPanelToggle = document.getElementById("btn-panel-toggle");
const btnSheetClose = document.getElementById("btn-sheet-close");
const panelDrawerEl = document.getElementById("panel-drawer");
const sheetBackdropEl = document.getElementById("sheet-backdrop");
const toastEl = document.getElementById("ui-toast");

let activeVadOnlyMic = null;
let simPoseTs = 1000;
let activeVideoUrl = null;
let hasTriggeredAutoFlowPreload = false;
let transcriptTimer = null;
let toastTimer = null;
let lastActiveReps = 0;
let prevSessionStatus = SessionStatus.IDLE;

// Umpan balik audio dibuat di sini (bukan di dalam SessionManager) supaya status
// "sedang bersuara" bisa dipakai membisukan mikrofon — mencegah suara sistem
// tertangkap ulang oleh pengenal suara dan memicu perintah berulang tanpa henti.
const audioFeedback = createAudioFeedback();

const sessionManager = createSessionManager({ eventBus: bus, feedback: audioFeedback });
wireSessionBus({ eventBus: bus, sessionManager });

function showToast(message) {
  if (!toastEl || !message) return;
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
  }
  toastEl.textContent = message;
  toastEl.classList.remove("hidden");
  toastTimer = setTimeout(() => {
    toastEl.classList.add("hidden");
    toastTimer = null;
  }, 2200);
}

function showLiveTranscript(text, matched) {
  if (!transcriptPillEl || !text) return;
  if (transcriptTimer !== null) {
    clearTimeout(transcriptTimer);
  }
  transcriptPillEl.textContent = matched ? `🎙 "${text}"` : `tidak dikenali: "${text}"`;
  transcriptPillEl.classList.toggle("is-unmatched", !matched);
  transcriptPillEl.classList.remove("hidden");
  transcriptTimer = setTimeout(() => {
    transcriptPillEl.classList.add("hidden");
    transcriptTimer = null;
  }, 2000);
}

// ===================== FLOATING PANEL DRAWER (DESKTOP & MOBILE) =====================
function setPanelOpen(open) {
  if (!panelDrawerEl || !sheetBackdropEl) return;
  const next = Boolean(open);
  panelDrawerEl.classList.toggle("is-open", next);
  sheetBackdropEl.classList.toggle("is-open", next);
  btnPanelToggle?.setAttribute("aria-expanded", String(next));
}

btnPanelToggle?.addEventListener("click", () => {
  const isOpen = Boolean(panelDrawerEl?.classList.contains("is-open"));
  setPanelOpen(!isOpen);
});

btnSheetClose?.addEventListener("click", () => setPanelOpen(false));
sheetBackdropEl?.addEventListener("click", () => setPanelOpen(false));

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && panelDrawerEl?.classList.contains("is-open")) {
    setPanelOpen(false);
    btnPanelToggle?.focus();
  }
});

// Tampilkan alasan tombol disabled saat di-tap pada perangkat sentuh / klik
document.addEventListener("pointerup", (e) => {
  if (!(e.target instanceof Element)) return;
  if (e.target.closest("button:not(:disabled)")) return;
  const container = e.target.closest(".dock, .session-card, .panel-drawer, .video-bar");
  if (!container) return;
  const disabledBtns = container.querySelectorAll("button:disabled[title]");
  for (const btn of disabledBtns) {
    const rect = btn.getBoundingClientRect();
    if (
      rect.width > 0 &&
      rect.height > 0 &&
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom &&
      btn.title
    ) {
      showToast(btn.title);
      break;
    }
  }
});

// Pastikan input di mobile sheet tidak tertutup keyboard virtual
for (const inputId of ["sim-transcript", "input-gt-reps"]) {
  const inputEl = document.getElementById(inputId);
  inputEl?.addEventListener("focus", () => {
    setTimeout(() => {
      inputEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 150);
  });
}

setPanelOpen(false);

function revokeActiveVideoUrl() {
  if (activeVideoUrl) {
    URL.revokeObjectURL(activeVideoUrl);
    activeVideoUrl = null;
  }
}

function closeUploadedVideo() {
  if (poseModule.getSourceMode() === "video") {
    poseModule.stop();
  }
  flowModule.reset();
  if (video.src) {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
  revokeActiveVideoUrl();
  poseStage.setVideoMode(false);
  poseStage.setVideoPlaybackState(false, 0, 0);
  poseStage.setFps(0);
  poseStage.setAngles(null);
}

const poseStage = createPoseStageView({
  onStartCamera: async () => {
    closeUploadedVideo();
    poseStage.setCameraRunning(true);
    try {
      await poseModule.start();
    } catch {
      poseStage.setCameraRunning(false);
    }
    // Klik tombol ini adalah user gesture yang sah untuk AudioContext & izin mikrofon,
    // jadi sekalian nyalakan Mic + Vosk agar perintah suara langsung siap dipakai.
    void ensureAudioStarted();
  },
  onStopCamera: () => {
    poseModule.stop();
    flowModule.reset();
    poseStage.setCameraRunning(false);
    poseStage.setFps(0);
    poseStage.setAngles(null);
  },
  onSelectVideoFile: async (file) => {
    const check = validateVideoFile(file);
    if (!check.ok) {
      poseStage.setStatus(check.error, "err");
      audioPanel.appendLog(`Upload video ditolak: ${check.error}`, "danger");
      return;
    }

    poseModule.stop();
    poseStage.setCameraRunning(false);
    flowModule.reset();
    revokeActiveVideoUrl();

    activeVideoUrl = URL.createObjectURL(file);
    video.srcObject = null;
    video.loop = false;
    video.src = activeVideoUrl;
    poseStage.setVideoMode(true, check.name);
    poseStage.setStatus(`Memuat video "${check.name}"...`, "warn");

    const waitReady = new Promise((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error("Berkas video tidak dapat diputar oleh browser."));
      };
      const cleanup = () => {
        video.removeEventListener("loadedmetadata", onLoaded);
        video.removeEventListener("error", onError);
      };
      video.addEventListener("loadedmetadata", onLoaded, { once: true });
      video.addEventListener("error", onError, { once: true });
    });

    try {
      await waitReady;
      await poseModule.startVideoSource();
      poseStage.setVideoPlaybackState(false, 0, video.duration || 0);
      poseModule.processFrame(performance.now(), { force: true });
      audioPanel.appendLog(`Video uji dimuat (I4): ${check.name}`);
      if (!hasTriggeredAutoFlowPreload) {
        hasTriggeredAutoFlowPreload = true;
        void triggerFlowPreload("mode uji video");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal memutar video uji.";
      poseStage.setStatus(msg, "err");
      audioPanel.appendLog(`Error video upload: ${msg}`, "danger");
      closeUploadedVideo();
    }
  },
  onToggleVideoPlay: async () => {
    if (!activeVideoUrl) return;
    if (video.paused || video.ended) {
      if (video.ended) {
        video.currentTime = 0;
        poseModule.resetVideoFrameClock();
        flowModule.reset();
      }
      try {
        await video.play();
        poseStage.setVideoPlaybackState(true, video.currentTime, video.duration || 0);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Gagal memutar video.";
        poseStage.setStatus(msg, "err");
      }
    } else {
      video.pause();
      poseStage.setVideoPlaybackState(false, video.currentTime, video.duration || 0);
    }
  },
  onReplayVideo: async () => {
    if (!activeVideoUrl) return;
    video.pause();
    video.currentTime = 0;
    poseModule.resetVideoFrameClock();
    flowModule.reset();
    sessionManager.handleCommand(Command.RESET);
    try {
      await video.play();
      poseStage.setVideoPlaybackState(true, 0, video.duration || 0);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengulang video.";
      poseStage.setStatus(msg, "err");
    }
  },
  onCloseVideo: () => {
    closeUploadedVideo();
    poseStage.setStatus("Kamera belum dinyalakan.", "warn");
  },
  onToggleFlowOverlay: (visible) => {
    flowModule.setOverlayVisible(visible);
  },
  onToggleFlowValidation: (enabled) => {
    sessionManager.setFlowValidation(enabled);
    audioPanel.appendLog(
      `Validasi Pose+Flow (I3) ${enabled ? "diaktifkan" : "dinonaktifkan (mode Pose saja)"}.`,
    );
  },
  onToggleLightMode: (enabled) => {
    CONFIG.lightMode = Boolean(enabled);
    flowModule.reset();
    audioPanel.appendLog(`Mode Ringan (R2) ${enabled ? "aktif" : "nonaktif"}.`);
  },
});

const statusPanel = createStatusPanelView({
  onCommand: (command) => {
    sessionManager.handleCommand(command);
  },
});

const audioPanel = createAudioDebugView({
  onStartAudio: async () => {
    audioPanel.setButtonsRunning(true);
    try {
      await audioModule.start();
    } catch (err) {
      audioPanel.setButtonsRunning(false);
      const msg = err instanceof Error ? err.message : "Gagal memuat audio.";
      audioPanel.appendLog(`Error audio: ${msg} (cek ${CONFIG.audio.modelUrl})`, "danger");
    }
  },
  onStartVadOnly: async () => {
    audioPanel.setButtonsRunning(true);
    const vad = createVad();
    audioPanel.setAudioStatus({
      state: "vad_only",
      message: "Mode uji Mic + DSP + VAD aktif (tanpa Vosk).",
    });

    try {
      activeVadOnlyMic = await createMicStream({
        onFrame: (frame) => {
          const { rms, zcr } = extractAudioFeatures(frame);
          const res = vad.process(rms);
          audioPanel.updateMetrics({
            rms,
            zcr,
            speaking: res.speaking,
            calibrated: res.calibrated,
            threshold: res.threshold,
            noiseFloor: res.noiseFloor,
          });
        },
        onError: (msg) => {
          activeVadOnlyMic = null;
          audioPanel.setButtonsRunning(false);
          audioPanel.setAudioStatus({ state: "error", message: msg });
        },
      });
    } catch {
      audioPanel.setButtonsRunning(false);
    }
  },
  onStopAudio: async () => {
    if (activeVadOnlyMic) {
      await activeVadOnlyMic.stop();
      activeVadOnlyMic = null;
      audioPanel.setAudioStatus({
        state: "stopped",
        message: "Uji Mic + VAD dihentikan.",
      });
    } else {
      await audioModule.stop();
    }
    audioPanel.setButtonsRunning(false);
  },
  onPreloadModel: () => {
    void triggerModelPreload("manual");
  },
  onDisposeModel: async () => {
    if (activeVadOnlyMic) {
      await activeVadOnlyMic.stop();
      activeVadOnlyMic = null;
    }
    await audioModule.dispose();
    audioPanel.setButtonsRunning(false);
    audioPanel.appendLog("Model Vosk dilepas dari memori Worker.");
  },
  onSimulateTranscript: (text) => {
    audioModule.handleTranscript(text);
  },
  onSimulatePoseRep: () => {
    const { exercise, calibrating } = sessionManager.getState();

    if (exercise === Exercise.PUSHUP && calibrating) {
      for (let i = 0; i < CONFIG.exercises.pushup.calibFrames; i += 1) {
        simPoseTs += 33;
        const calib = emptyPoseResult(simPoseTs);
        calib.valid = true;
        calib.features.noseY = 120;
        calib.features.shoulderWidth = 100;
        bus.emit(Events.POSE, calib);
      }
    }

    const buildPose = (phaseKind, ts) => {
      const p = emptyPoseResult(ts);
      p.valid = true;
      if (exercise === Exercise.SQUAT) {
        const angle = phaseKind === "active" ? 90 : 170;
        p.angles.kneeL = angle;
        p.angles.kneeR = angle;
      } else if (exercise === Exercise.PUSHUP) {
        p.features.noseY = phaseKind === "active" ? 175 : 120;
        p.features.shoulderWidth = 100;
      } else {
        p.features.jumpingJackProgress = phaseKind === "active" ? 0.95 : 0.05;
      }
      return p;
    };

    const buildFlow = (phaseKind, ts) => {
      const f = emptyFlowResult(ts);
      if (phaseKind === "reset") {
        f.valid = false;
        f.direction = FlowDirection.NONE;
        return f;
      }
      f.valid = true;
      f.magnitude = 2.0;
      if (exercise === Exercise.JUMPING_JACK) {
        f.direction = phaseKind === "active" ? FlowDirection.OUT : FlowDirection.IN;
      } else {
        f.direction = phaseKind === "active" ? FlowDirection.DOWN : FlowDirection.UP;
        f.dy = phaseKind === "active" ? 2.0 : -2.0;
      }
      return f;
    };

    for (const kind of ["rest", "active", "rest"]) {
      simPoseTs += 500;
      bus.emit(Events.FLOW, buildFlow(kind, simPoseTs));
      bus.emit(Events.POSE, buildPose(kind, simPoseTs));
    }
    bus.emit(Events.FLOW, buildFlow("reset", simPoseTs));
  },
  onToggleRecording: () => {
    if (poseModule.isRecording()) {
      const frames = poseModule.stopRecording();
      audioPanel.setRecordingState({ recording: false, count: frames.length });
      audioPanel.appendLog(`Rekam pose selesai: ${frames.length} frame.`);
    } else {
      poseModule.startRecording();
      audioPanel.setRecordingState({ recording: true, count: 0 });
      audioPanel.appendLog("Mulai merekam log PoseResult (A7)...");
    }
  },
  onExportPoseLog: () => {
    const count = poseModule.downloadPoseLog();
    audioPanel.appendLog(`Export JSON pose selesai (${count} frame).`);
  },
});

const { video, canvas, flowCanvas } = poseStage.getElements();
let modelAvailable = false;
let hasTriggeredAutoPreload = false;

const flowModule = createFlowModule({
  video,
  canvas: flowCanvas,
  eventBus: bus,
  onStatus: ({ state, message, detail }) => {
    if (state === "loading") {
      poseStage.setFlowStatus("Flow: Memuat OpenCV...", "warn");
    } else if (state === "ready") {
      poseStage.setFlowStatus("Flow: Siap", "ok");
    } else if (state === "disabled") {
      poseStage.setFlowStatus("Flow: Nonaktif", "muted");
    } else if (state === "error") {
      if (detail?.phase === "frame") {
        audioPanel.appendLog(`Frame Optical Flow dilewati: ${message}`, "danger");
      } else {
        poseStage.setFlowStatus("Flow: Off (Mode Pose)", "err", FlowDirection.NONE, message);
        audioPanel.appendLog(`Optical Flow nonaktif: ${message}`, "danger");
      }
    }
  },
  onFlow: (flowResult) => {
    if (!flowResult?.valid) return;
    poseStage.setFlowStatus(
      `Flow: ${flowResult.direction} (${flowResult.magnitude.toFixed(2)})`,
      flowResult.direction === FlowDirection.NONE ? "muted" : "ok",
      flowResult.direction,
    );
  },
});

const poseModule = createPoseModule({
  video,
  canvas,
  eventBus: bus,
  onStatus: ({ state, message, detail }) => {
    const level = state === "error" ? "err" : state === "running" ? "ok" : "warn";
    poseStage.setStatus(message, level);
    if (state === "running" && detail?.delegate) {
      audioPanel.appendLog(`MediaPipe Pose delegate aktif: ${detail.delegate}`);
    }
    if (
      state === "running" &&
      CONFIG.audio.autoPreloadOnCameraStart &&
      modelAvailable &&
      !hasTriggeredAutoPreload
    ) {
      hasTriggeredAutoPreload = true;
      void triggerModelPreload("setelah kamera aktif");
    }
    if (state === "running" && !hasTriggeredAutoFlowPreload) {
      hasTriggeredAutoFlowPreload = true;
      void triggerFlowPreload("setelah kamera aktif");
    }
  },
  onFps: (fps) => {
    poseStage.setFps(fps);
  },
  onAngles: (angles) => {
    poseStage.setAngles(angles);
  },
  onBeforePose: (nowMs) => {
    flowModule.processFrame(nowMs);
  },
  onVideoDimensions: ({ width, height }) => {
    if (flowCanvas) {
      flowCanvas.width = width;
      flowCanvas.height = height;
    }
  },
  onUnexpectedStop: (message) => {
    poseStage.setCameraRunning(false);
    poseStage.setFps(0);
    poseStage.setAngles(null);
    flowModule.reset();
    audioPanel.appendLog(`Sesi video/kamera berhenti: ${message}`, "danger");
  },
  onPoseDetected: (detected) => {
    if (detected) {
      poseStage.setStatus("Pose terdeteksi", "ok");
    } else {
      poseStage.setStatus(
        "Badan tidak terdeteksi. Mundur sampai seluruh badan terlihat.",
        "warn",
      );
    }
  },
});

video.addEventListener("timeupdate", () => {
  if (activeVideoUrl) {
    poseStage.setVideoPlaybackState(!video.paused && !video.ended, video.currentTime, video.duration || 0);
  }
});

video.addEventListener("ended", () => {
  if (activeVideoUrl) {
    poseStage.setVideoPlaybackState(false, video.duration || video.currentTime, video.duration || 0);
    poseStage.setStatus("Video uji selesai diputar.", "ok");
  }
});

video.addEventListener("seeked", () => {
  if (activeVideoUrl) {
    poseModule.resetVideoFrameClock();
    flowModule.reset();
  }
});

const audioModule = createAudioModule({
  eventBus: bus,
  onStatus: (status) => {
    audioPanel.setAudioStatus(status);
    setVoiceStatus(status);
    if (status.state === "error" && !audioModule.isRunning() && !activeVadOnlyMic) {
      audioPanel.setButtonsRunning(false);
    }
    if (status.state === "listening") {
      const eng = status.detail?.engine === "webspeech" ? "Web Speech (online)" : "Vosk (offline)";
      audioPanel.appendLog(`Mesin suara aktif: ${eng}.`);
    }
    if (status.state === "model_ready" && status.detail) {
      const { loadTimeMs, grammarActive } = status.detail;
      const dur = Number.isFinite(loadTimeMs) ? `${loadTimeMs} ms` : "-";
      audioPanel.appendLog(
        `Model Vosk siap (${dur}, grammar: ${grammarActive ? "aktif" : "penuh"}).`,
      );
    }
  },
  onFrameMetrics: (metrics) => {
    audioPanel.updateMetrics(metrics);
  },
  onTranscript: ({ transcript, matched, ignored }) => {
    showLiveTranscript(transcript, Boolean(matched));
    if (!matched) {
      audioPanel.appendLog(`Diabaikan: "${transcript}"`);
    } else if (ignored) {
      audioPanel.appendLog(`Cooldown (${matched.command}): "${transcript}"`);
    }
  },
});

// Bisukan transkrip selama sistem bersuara. Pengenal sengaja TIDAK dihentikan
// (menghentikan-menyalakan ulang membuat sesi Web Speech mati permanen); jeda
// pembuangan gema ditangani audioModule lewat voiceResumeGuardMs.
audioFeedback.onSpeakingChange((speakingNow) => {
  audioModule.setMuted(Boolean(speakingNow));
});

bus.on(Events.POSE, () => {
  if (poseModule.isRecording()) {
    audioPanel.setRecordingState({
      recording: true,
      count: poseModule.getRecordedFrames().length,
    });
  }
});

bus.on(Events.COMMAND, ({ command, transcript }) => {
  const source = transcript ? `dari "${transcript}"` : "tombol";
  audioPanel.appendLog(`Events.COMMAND -> ${command} (${source})`, transcript ? "accent" : "normal");
  if (transcript) {
    statusPanel.triggerVoiceHighlight(command);
  }
});

bus.on(Events.SESSION, (state) => {
  if (
    prevSessionStatus !== SessionStatus.IDLE &&
    state.status === SessionStatus.IDLE &&
    state.lastCommand === Command.STOP &&
    lastActiveReps > 0
  ) {
    statusPanel.showStopCelebration();
  }
  prevSessionStatus = state.status;
  if (state.status !== SessionStatus.IDLE) {
    lastActiveReps = state.reps ?? 0;
  } else {
    lastActiveReps = 0;
  }

  statusPanel.render(state);
  poseStage.setExerciseHint(state.exercise);
  poseStage.setEvalPredictedReps(state.reps);
});

bus.on(Events.REP, ({ exercise, count }) => {
  statusPanel.flashRep();
  audioPanel.appendLog(`Events.REP -> ${exercise} #${count}`);
});

const initial = sessionManager.getState();
statusPanel.render(initial);
poseStage.setExerciseHint(initial.exercise);

const VOICE_STATUS_LABEL = {
  loading_model: "Suara: memuat model… (pertama kali 10–60 detik)",
  model_ready: "Suara: model siap, menyiapkan mikrofon…",
  starting_mic: "Suara: meminta izin mikrofon…",
  listening: "Suara: siap — ucapkan “start”",
  vad_only: "Suara: uji VAD aktif",
  stopped: "Suara: mikrofon berhenti",
  disposed: "Suara: model dilepas",
  error: "Suara: gagal — cek model & izin mikrofon",
};

/**
 * Tampilkan status pipeline suara di halaman utama agar pengguna tahu
 * kapan perintah suara benar-benar siap (tanpa membuka panel teknis).
 * @param {{ state: string, message?: string, detail?: any }} status
 */
let voiceLoadingTimer = null;
let voiceLoadingStart = 0;

function setVoiceStatus({ state, message, detail }) {
  if (!voiceStatusEl) return;
  if (voiceLoadingTimer !== null) {
    clearInterval(voiceLoadingTimer);
    voiceLoadingTimer = null;
  }

  if (state === "loading_model") {
    voiceLoadingStart = performance.now();
    const tick = () => {
      const sec = Math.round((performance.now() - voiceLoadingStart) / 1000);
      voiceStatusEl.textContent = `Suara: memuat model… ${sec} dtk`;
    };
    tick();
    voiceLoadingTimer = setInterval(tick, 500);
    voiceStatusEl.className = "status-pill status-warn";
    return;
  }

  if (state === "error") {
    const code = typeof detail === "string" && detail ? ` (${detail})` : "";
    voiceStatusEl.textContent = `Suara: gagal${code} — cek izin mikrofon / model`;
    voiceStatusEl.className = "status-pill status-err";
    return;
  }

  if (state === "listening") {
    if (detail?.retrying) {
      voiceStatusEl.textContent = `Suara: sambung ulang (${detail.reason ?? "gangguan"})…`;
      voiceStatusEl.className = "status-pill status-warn";
      return;
    }
    const engLabel = detail?.engine === "webspeech" ? "Web Speech" : "Vosk offline";
    voiceStatusEl.textContent = `Suara: siap (${engLabel}) — ucapkan “start”`;
    voiceStatusEl.className = "status-pill status-ok";
    return;
  }

  voiceStatusEl.textContent = VOICE_STATUS_LABEL[state] ?? message ?? "Suara: belum aktif";
  voiceStatusEl.className =
    state === "error"
      ? "status-pill status-err"
      : state === "model_ready"
        ? "status-pill status-ok"
        : "status-pill status-warn";
}

/**
 * Nyalakan mikrofon + engine Vosk sekali saja (idempoten).
 * Dipanggil dari klik "Nyalakan Kamera" supaya pengguna tidak perlu
 * membuka panel teknis untuk mengaktifkan perintah suara.
 */
async function ensureAudioStarted() {
  if (activeVadOnlyMic || audioModule.isRunning()) return;
  audioPanel.setButtonsRunning(true);
  try {
    await audioModule.start();
  } catch (err) {
    audioPanel.setButtonsRunning(false);
    const msg = err instanceof Error ? err.message : "Gagal memuat audio.";
    audioPanel.appendLog(`Audio otomatis gagal: ${msg}`, "danger");
  }
}

/**
 * Muat model Vosk tanpa memblokir UI (dipicu setelah kamera aktif atau tombol Preload Model).
 * @param {string} reason
 */
async function triggerModelPreload(reason) {
  try {
    const stats = await audioModule.preload();
    return stats;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal memuat model suara.";
    audioPanel.appendLog(`Preload gagal (${reason}): ${msg}`, "danger");
    return null;
  }
}

async function triggerFlowPreload(reason) {
  try {
    await flowModule.preload();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal memuat OpenCV.js.";
    audioPanel.appendLog(`Preload OpenCV gagal (${reason}): ${msg}`, "danger");
  }
}

/**
 * Cek ketersediaan arsip model Vosk di public/models/ tanpa langsung memuat ~300 MB RAM
 * sebelum pengguna menekan kamera/Preload/Mic.
 */
async function checkModelAvailability() {
  try {
    const res = await fetch(CONFIG.audio.modelUrl, { method: "HEAD" });
    const contentType = res.headers.get("content-type") ?? "";
    const isHtmlFallback = contentType.includes("text/html");
    if (!res.ok || isHtmlFallback) {
      modelAvailable = false;
      audioPanel.setModelAvailable(false);
      audioPanel.setModelBadge("Model Vosk belum ada", "warn");
      return;
    }

    modelAvailable = true;
    audioPanel.setModelAvailable(true);
    if (!hasTriggeredAutoPreload && !audioModule.getEngineStats().ready) {
      audioPanel.setModelBadge("Model siap dimuat (hemat RAM)", "muted");
    }
  } catch {
    modelAvailable = false;
    audioPanel.setModelAvailable(false);
    audioPanel.setModelBadge("Model Vosk belum siap", "warn");
  }
}

void checkModelAvailability();

globalThis.addEventListener("pagehide", () => {
  revokeActiveVideoUrl();
  flowModule.dispose();
  poseModule.dispose();
  void audioModule.dispose();
});
