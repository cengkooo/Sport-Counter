import { APP_NAME, APP_VERSION, CONFIG } from "./core/config.js";
import { bus } from "./core/eventBus.js";
import { Events, Exercise, emptyPoseResult } from "./core/types.js";
import { createSessionManager, wireSessionBus } from "./logic/index.js";
import { createAudioModule } from "./modules/audio/audioModule.js";
import { extractAudioFeatures } from "./modules/audio/dsp.js";
import { createMicStream } from "./modules/audio/micStream.js";
import { createVad } from "./modules/audio/vad.js";

const statusEl = document.getElementById("status");
statusEl.textContent = `${APP_NAME} v${APP_VERSION}: AudioModule & SessionManager terhubung via event bus.`;

const sessionExerciseEl = document.getElementById("session-exercise");
const sessionStatusEl = document.getElementById("session-status");
const sessionRepsEl = document.getElementById("session-reps");
const sessionPhaseEl = document.getElementById("session-phase");
const sessionLastCmdEl = document.getElementById("session-last-cmd");
const btnSimPoseRep = document.getElementById("btn-sim-pose-rep");

const btnStartAudio = document.getElementById("btn-start-audio");
const btnStartVad = document.getElementById("btn-start-vad");
const btnStopAudio = document.getElementById("btn-stop-audio");
const micBadge = document.getElementById("mic-badge");
const audioDetail = document.getElementById("audio-status-detail");
const rmsVal = document.getElementById("rms-val");
const zcrVal = document.getElementById("zcr-val");
const vadThresh = document.getElementById("vad-thresh");
const vadBadge = document.getElementById("vad-badge");
const rmsBar = document.getElementById("rms-bar");
const simInput = document.getElementById("sim-transcript");
const btnSimTranscript = document.getElementById("btn-sim-transcript");
const commandLog = document.getElementById("command-log");

let activeVadOnlyMic = null;
let simPoseTs = 1000;

function appendLog(text) {
  const li = document.createElement("li");
  const time = new Date().toLocaleTimeString("id-ID", { hour12: false });
  li.textContent = `[${time}] ${text}`;
  commandLog.prepend(li);
  while (commandLog.children.length > 25) {
    commandLog.removeChild(commandLog.lastChild);
  }
}

function renderSessionState(state) {
  sessionExerciseEl.textContent = state.exercise;
  sessionStatusEl.textContent = state.status;
  sessionRepsEl.textContent = String(state.reps);
  sessionPhaseEl.textContent = state.phase;
  sessionLastCmdEl.textContent = state.lastCommand ?? "-";
}

function updateMetrics(metrics) {
  rmsVal.textContent = metrics.rms.toFixed(3);
  zcrVal.textContent = metrics.zcr.toFixed(3);
  vadThresh.textContent = metrics.calibrated ? metrics.threshold.toFixed(3) : "kalibrasi...";
  const pct = Math.min(100, Math.round(metrics.rms * 400));
  rmsBar.style.width = `${pct}%`;

  if (!metrics.calibrated) {
    vadBadge.textContent = "Kalibrasi";
    vadBadge.className = "badge";
  } else if (metrics.speaking) {
    vadBadge.textContent = "Bicara";
    vadBadge.className = "badge badge-speaking";
  } else {
    vadBadge.textContent = "Diam";
    vadBadge.className = "badge";
  }
}

function setButtonsRunning(isRunning) {
  btnStartAudio.disabled = isRunning;
  btnStartVad.disabled = isRunning;
  btnStopAudio.disabled = !isRunning;
}

const sessionManager = createSessionManager({ eventBus: bus });
wireSessionBus({ eventBus: bus, sessionManager });
renderSessionState(sessionManager.getState());

const audioModule = createAudioModule({
  eventBus: bus,
  onStatus: ({ state, message }) => {
    audioDetail.textContent = message;
    micBadge.textContent = state;
    micBadge.className =
      state === "error" ? "badge badge-error" : state === "listening" ? "badge badge-speaking" : "badge";
  },
  onFrameMetrics: updateMetrics,
  onTranscript: ({ transcript, matched, ignored }) => {
    if (!matched) {
      appendLog(`Diabaikan: "${transcript}"`);
    } else if (ignored) {
      appendLog(`Cooldown (${matched.command}): "${transcript}"`);
    }
  },
});

bus.on(Events.COMMAND, ({ command, transcript }) => {
  appendLog(`Events.COMMAND -> ${command} (dari "${transcript}")`);
});

bus.on(Events.SESSION, (state) => {
  renderSessionState(state);
});

bus.on(Events.REP, ({ exercise, count }) => {
  appendLog(`Events.REP -> ${exercise} #${count}`);
});

btnStartAudio.addEventListener("click", async () => {
  setButtonsRunning(true);
  try {
    await audioModule.start();
  } catch (err) {
    setButtonsRunning(false);
    const msg = err instanceof Error ? err.message : "Gagal memuat audio.";
    appendLog(`Error: ${msg} (pastikan model ada di ${CONFIG.audio.modelUrl})`);
  }
});

btnStartVad.addEventListener("click", async () => {
  setButtonsRunning(true);
  const vad = createVad();
  micBadge.textContent = "vad_only";
  micBadge.className = "badge badge-speaking";
  audioDetail.textContent = "Mode uji Mic + DSP + VAD aktif (tanpa Vosk).";

  try {
    activeVadOnlyMic = await createMicStream({
      onFrame: (frame) => {
        const { rms, zcr } = extractAudioFeatures(frame);
        const res = vad.process(rms);
        updateMetrics({
          rms,
          zcr,
          speaking: res.speaking,
          calibrated: res.calibrated,
          threshold: res.threshold,
          noiseFloor: res.noiseFloor,
        });
      },
      onError: (msg) => {
        audioDetail.textContent = msg;
        micBadge.textContent = "error";
        micBadge.className = "badge badge-error";
      },
    });
  } catch {
    setButtonsRunning(false);
  }
});

btnStopAudio.addEventListener("click", async () => {
  if (activeVadOnlyMic) {
    await activeVadOnlyMic.stop();
    activeVadOnlyMic = null;
    micBadge.textContent = "stopped";
    micBadge.className = "badge";
    audioDetail.textContent = "Uji Mic + VAD dihentikan.";
  } else {
    await audioModule.stop();
  }
  setButtonsRunning(false);
});

btnSimTranscript.addEventListener("click", () => {
  const text = simInput.value;
  if (!text.trim()) return;
  audioModule.handleTranscript(text);
  simInput.value = "";
});

btnSimPoseRep.addEventListener("click", () => {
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
      const a = phaseKind === "active" ? 90 : 170;
      p.angles.kneeL = a;
      p.angles.kneeR = a;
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
});
