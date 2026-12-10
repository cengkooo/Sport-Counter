/**
 * Panel kontrol Audio, Vosk, VAD, simulasi transkrip, serta perekam log JSON (A7).
 * Seluruh manipulasi DOM memakai textContent dan createElement tanpa innerHTML.
 *
 * @param {Object} options
 * @param {() => Promise<void> | void} options.onStartAudio
 * @param {() => Promise<void> | void} options.onStartVadOnly
 * @param {() => Promise<void> | void} options.onStopAudio
 * @param {() => Promise<void> | void} [options.onPreloadModel]
 * @param {() => Promise<void> | void} [options.onDisposeModel]
 * @param {(text: string) => void} options.onSimulateTranscript
 * @param {() => void} options.onSimulatePoseRep
 * @param {() => void} options.onToggleRecording
 * @param {() => void} options.onExportPoseLog
 */
export function createAudioDebugView(options) {
  const btnStartAudio = document.getElementById("btn-start-audio");
  const btnStartVad = document.getElementById("btn-start-vad");
  const btnStopAudio = document.getElementById("btn-stop-audio");
  const btnPreloadModel = document.getElementById("btn-preload-model");
  const btnDisposeModel = document.getElementById("btn-dispose-model");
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
  btnPreloadModel.addEventListener("click", () => options?.onPreloadModel?.());
  btnDisposeModel.addEventListener("click", () => options?.onDisposeModel?.());

  let modelAvailable = false;
  let modelReady = false;
  let loadingTimerId = null;
  let loadingStartedAt = 0;
  let lastVadKey = "";

  function formatDuration(ms) {
    if (!Number.isFinite(ms)) return "";
    return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)}s`;
  }

  function stopLoadingTimer() {
    if (loadingTimerId !== null) {
      clearInterval(loadingTimerId);
      loadingTimerId = null;
    }
  }

  function startLoadingTimer() {
    stopLoadingTimer();
    loadingStartedAt = performance.now();
    setModelBadge("Memuat Vosk... 0.0s", "warn");
    loadingTimerId = setInterval(() => {
      const elapsedSec = ((performance.now() - loadingStartedAt) / 1000).toFixed(1);
      setModelBadge(`Memuat Vosk... ${elapsedSec}s`, "warn");
    }, 100);
  }

  function syncModelButtons() {
    btnPreloadModel.disabled = !modelAvailable || modelReady || loadingTimerId !== null;
    btnDisposeModel.disabled = !modelReady;
  }

  function setModelAvailable(available) {
    modelAvailable = Boolean(available);
    syncModelButtons();
  }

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

  function setAudioStatus({ state, message, detail }) {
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
      startLoadingTimer();
      syncModelButtons();
    } else if (state === "model_ready") {
      stopLoadingTimer();
      modelReady = true;
      const dur = detail?.loadTimeMs !== undefined ? ` (${formatDuration(detail.loadTimeMs)})` : "";
      setModelBadge(`Model Vosk siap${dur}`, "ok");
      syncModelButtons();
    } else if (state === "disposed") {
      stopLoadingTimer();
      modelReady = false;
      setModelBadge("Model dilepas (hemat RAM)", "muted");
      syncModelButtons();
    } else if (state === "error" && loadingTimerId !== null) {
      stopLoadingTimer();
      modelReady = false;
      setModelBadge("Model gagal dimuat", "err");
      syncModelButtons();
    }
  }

  function updateMetrics(metrics) {
    rmsVal.textContent = metrics.rms.toFixed(3);
    zcrVal.textContent = metrics.zcr.toFixed(3);
    const threshText = metrics.calibrated ? metrics.threshold.toFixed(3) : "kalibrasi...";
    if (vadThresh.textContent !== threshText) {
      vadThresh.textContent = threshText;
    }
    const scale = Math.min(1, Math.max(0, metrics.rms * 4));
    rmsBar.style.transform = `scaleX(${scale.toFixed(3)})`;

    const vadText = !metrics.calibrated ? "Kalibrasi" : metrics.speaking ? "Bicara" : "Diam";
    const vadCls = !metrics.calibrated
      ? "badge badge-warn"
      : metrics.speaking
        ? "badge badge-ok"
        : "badge";
    const vadKey = `${vadCls}:${vadText}`;
    if (vadKey !== lastVadKey) {
      lastVadKey = vadKey;
      vadBadge.textContent = vadText;
      vadBadge.className = vadCls;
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
    setModelAvailable,
    setModelBadge,
    setAudioStatus,
    updateMetrics,
    setRecordingState,
    appendLog,
  };
}
