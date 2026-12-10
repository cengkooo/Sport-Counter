/**
 * Panel kontrol Audio, Vosk, VAD, simulasi transkrip, serta perekam log JSON (A7).
 * Seluruh manipulasi DOM memakai textContent dan createElement tanpa innerHTML.
 *
 * @param {Object} options
 * @param {() => Promise<void> | void} options.onStartAudio
 * @param {() => Promise<void> | void} options.onStartVadOnly
 * @param {() => Promise<void> | void} options.onStopAudio
 * @param {(text: string) => void} options.onSimulateTranscript
 * @param {() => void} options.onSimulatePoseRep
 * @param {() => void} options.onToggleRecording
 * @param {() => void} options.onExportPoseLog
 */
export function createAudioDebugView(options) {
  const btnStartAudio = document.getElementById("btn-start-audio");
  const btnStartVad = document.getElementById("btn-start-vad");
  const btnStopAudio = document.getElementById("btn-stop-audio");
  const micBadge = document.getElementById("mic-badge");
  const modelBadge = document.getElementById("model-badge");
  const audioDetail = document.getElementById("audio-status-detail");

  const rmsVal = document.getElementById("rms-val");
  const zcrVal = document.getElementById("zcr-val");
  const vadThresh = document.getElementById("vad-thresh");
  const vadBadge = document.getElementById("vad-badge");
  const rmsBar = document.getElementById("rms-bar");

  const simInput = document.getElementById("sim-transcript");
  const btnSimTranscript = document.getElementById("btn-sim-transcript");
  const btnSimPoseRep = document.getElementById("btn-sim-pose-rep");
  const btnRecToggle = document.getElementById("btn-rec-toggle");
  const btnExportPose = document.getElementById("btn-export-pose");
  const recCount = document.getElementById("rec-count");
  const commandLog = document.getElementById("command-log");

  btnStartAudio.addEventListener("click", () => options?.onStartAudio?.());
  btnStartVad.addEventListener("click", () => options?.onStartVadOnly?.());
  btnStopAudio.addEventListener("click", () => options?.onStopAudio?.());

  const submitSim = () => {
    const text = simInput.value;
    if (!text.trim()) return;
    options?.onSimulateTranscript?.(text);
    simInput.value = "";
  };

  btnSimTranscript.addEventListener("click", submitSim);
  simInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitSim();
    }
  });

  btnSimPoseRep.addEventListener("click", () => options?.onSimulatePoseRep?.());
  btnRecToggle.addEventListener("click", () => options?.onToggleRecording?.());
  btnExportPose.addEventListener("click", () => options?.onExportPoseLog?.());

  function setButtonsRunning(isRunning) {
    btnStartAudio.disabled = Boolean(isRunning);
    btnStartVad.disabled = Boolean(isRunning);
    btnStopAudio.disabled = !isRunning;
  }

  function setModelBadge(text, level = "muted") {
    modelBadge.textContent = text;
    modelBadge.className =
      level === "ok"
        ? "badge badge-ok"
        : level === "warn"
          ? "badge badge-warn"
          : level === "err"
            ? "badge badge-err"
            : "badge";
  }

  function setAudioStatus({ state, message }) {
    if (message) {
      audioDetail.textContent = message;
    }
    micBadge.textContent = state;
    micBadge.className =
      state === "error"
        ? "badge badge-err"
        : state === "listening" || state === "vad_only"
          ? "badge badge-ok"
          : state === "loading_model"
            ? "badge badge-warn"
            : "badge";

    if (state === "loading_model") {
      setModelBadge("Memuat model Vosk...", "warn");
    } else if (state === "model_ready" || state === "listening") {
      setModelBadge("Model Vosk siap", "ok");
    } else if (state === "error" && modelBadge.textContent === "Memuat model Vosk...") {
      setModelBadge("Model belum siap", "err");
    }
  }

  function updateMetrics(metrics) {
    rmsVal.textContent = metrics.rms.toFixed(3);
    zcrVal.textContent = metrics.zcr.toFixed(3);
    vadThresh.textContent = metrics.calibrated ? metrics.threshold.toFixed(3) : "kalibrasi...";
    const pct = Math.min(100, Math.round(metrics.rms * 400));
    rmsBar.style.width = `${pct}%`;

    if (!metrics.calibrated) {
      vadBadge.textContent = "Kalibrasi";
      vadBadge.className = "badge badge-warn";
    } else if (metrics.speaking) {
      vadBadge.textContent = "Bicara";
      vadBadge.className = "badge badge-ok";
    } else {
      vadBadge.textContent = "Diam";
      vadBadge.className = "badge";
    }
  }

  function setRecordingState({ recording, count }) {
    btnRecToggle.textContent = recording ? "Hentikan Rekam" : "Rekam Pose (A7)";
    btnRecToggle.classList.toggle("active", Boolean(recording));
    recCount.textContent = `${count} frame`;
    btnExportPose.disabled = Boolean(recording) || count === 0;
  }

  function appendLog(text) {
    const li = document.createElement("li");
    const time = new Date().toLocaleTimeString("id-ID", { hour12: false });
    li.textContent = `[${time}] ${text}`;
    commandLog.prepend(li);
    while (commandLog.children.length > 25) {
      commandLog.removeChild(commandLog.lastChild);
    }
  }

  setButtonsRunning(false);
  setRecordingState({ recording: false, count: 0 });

  return {
    setButtonsRunning,
    setModelBadge,
    setAudioStatus,
    updateMetrics,
    setRecordingState,
    appendLog,
  };
}
