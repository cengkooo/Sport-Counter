import "./ui/styles.css";
import { APP_NAME, APP_VERSION, CONFIG } from "./core/config.js";
import { bus } from "./core/eventBus.js";
import { Events, Exercise, emptyPoseResult } from "./core/types.js";
import { createSessionManager, wireSessionBus } from "./logic/index.js";
import { createAudioModule } from "./modules/audio/audioModule.js";
import { extractAudioFeatures } from "./modules/audio/dsp.js";
import { createMicStream } from "./modules/audio/micStream.js";
import { createVad } from "./modules/audio/vad.js";
import { createPoseModule } from "./modules/pose/index.js";
import {
  createAudioDebugView,
  createPoseStageView,
  createStatusPanelView,
} from "./ui/index.js";

const appStatusEl = document.getElementById("app-status");
appStatusEl.textContent = `${APP_NAME} v${APP_VERSION}: Pose, Audio, & SessionManager terhubung via event bus.`;

let activeVadOnlyMic = null;
let simPoseTs = 1000;

const sessionManager = createSessionManager({ eventBus: bus });
wireSessionBus({ eventBus: bus, sessionManager });

const poseStage = createPoseStageView({
  onStartCamera: async () => {
    poseStage.setCameraRunning(true);
    try {
      await poseModule.start();
    } catch {
      poseStage.setCameraRunning(false);
    }
  },
  onStopCamera: () => {
    poseModule.stop();
    poseStage.setCameraRunning(false);
    poseStage.setFps(0);
    poseStage.setAngles(null);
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
      audioPanel.appendLog(`Error audio: ${msg} (cek ${CONFIG.audio.modelUrl})`);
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

    for (const kind of ["rest", "active", "rest"]) {
      simPoseTs += 500;
      bus.emit(Events.POSE, buildPose(kind, simPoseTs));
    }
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

const { video, canvas } = poseStage.getElements();
const poseModule = createPoseModule({
  video,
  canvas,
  eventBus: bus,
  onStatus: ({ state, message }) => {
    const level = state === "error" ? "err" : state === "running" ? "ok" : "warn";
    poseStage.setStatus(message, level);
  },
  onFps: (fps) => {
    poseStage.setFps(fps);
  },
  onAngles: (angles) => {
    poseStage.setAngles(angles);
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

const audioModule = createAudioModule({
  eventBus: bus,
  onStatus: (status) => {
    audioPanel.setAudioStatus(status);
  },
  onFrameMetrics: (metrics) => {
    audioPanel.updateMetrics(metrics);
  },
  onTranscript: ({ transcript, matched, ignored }) => {
    if (!matched) {
      audioPanel.appendLog(`Diabaikan: "${transcript}"`);
    } else if (ignored) {
      audioPanel.appendLog(`Cooldown (${matched.command}): "${transcript}"`);
    }
  },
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
  audioPanel.appendLog(`Events.COMMAND -> ${command} (${source})`);
});

bus.on(Events.SESSION, (state) => {
  statusPanel.render(state);
  poseStage.setExerciseHint(state.exercise);
});

bus.on(Events.REP, ({ exercise, count }) => {
  statusPanel.flashRep();
  audioPanel.appendLog(`Events.REP -> ${exercise} #${count}`);
});

const initial = sessionManager.getState();
statusPanel.render(initial);
poseStage.setExerciseHint(initial.exercise);

/**
 * Cek ketersediaan file model Vosk di public/models/ lalu lakukan preload non-blocking
 * di latar belakang agar saat tombol mic ditekan model sudah siap tanpa menunggu lama.
 */
async function scheduleVoskPreload() {
  try {
    const res = await fetch(CONFIG.audio.modelUrl, { method: "HEAD" });
    const contentType = res.headers.get("content-type") ?? "";
    const isHtmlFallback = contentType.includes("text/html");
    if (!res.ok || isHtmlFallback) {
      audioPanel.setModelBadge("Model Vosk belum ada", "warn");
      return;
    }

    audioPanel.setModelBadge("Preload model Vosk...", "warn");
    await audioModule.preload();
  } catch {
    audioPanel.setModelBadge("Model Vosk belum siap", "warn");
  }
}

const runPreload = () => {
  void scheduleVoskPreload();
};

if (typeof globalThis.requestIdleCallback === "function") {
  globalThis.requestIdleCallback(runPreload, { timeout: 1200 });
} else {
  setTimeout(runPreload, 400);
}
