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
  const titleMicBadge = document.getElementById("title-mic-badge");
  const shutterRing = document.getElementById("shutter-ring");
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
  let micRunning = false;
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
    const isLoading = loadingTimerId !== null;
    const preloadDisabled = !modelAvailable || modelReady || isLoading;
    btnPreloadModel.disabled = preloadDisabled;
    btnPreloadModel.title = !modelAvailable
      ? "Arsip model Vosk belum tersedia"
      : modelReady
        ? "Model Vosk sudah dimuat di memori"
        : isLoading
          ? "Model Vosk sedang dimuat"
          : "";

    btnDisposeModel.disabled = !modelReady;
    btnDisposeModel.title = modelReady ? "" : "Model Vosk belum dimuat ke memori";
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
    micRunning = Boolean(isRunning);
    btnStartAudio.disabled = micRunning;
    btnStartAudio.title = micRunning ? "Mikrofon dan mesin suara sudah aktif" : "";
    btnStartVad.disabled = micRunning;
    btnStartVad.title = micRunning ? "Hentikan mikrofon terlebih dahulu" : "";
    btnStopAudio.disabled = !micRunning;
    btnStopAudio.title = micRunning ? "" : "Mikrofon belum aktif";

    if (titleMicBadge) {
      titleMicBadge.classList.toggle("hidden", !micRunning);
    }
    if (shutterRing) {
      shutterRing.classList.toggle("is-listening", micRunning);
      if (!micRunning) {
        shutterRing.classList.remove("is-speaking");
      }
    }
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

    if (shutterRing && micRunning) {
      shutterRing.classList.toggle("is-speaking", Boolean(metrics.calibrated && metrics.speaking));
    }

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
    const exportDisabled = Boolean(recording) || count === 0;
    btnExportPose.disabled = exportDisabled;
    btnExportPose.title = recording
      ? "Hentikan perekaman terlebih dahulu"
      : count === 0
        ? "Belum ada frame pose terekam"
        : "";
  }

  function appendLog(text, variant = "normal") {
    const li = document.createElement("li");
    const time = new Date().toLocaleTimeString("id-ID", { hour12: false });
    li.textContent = `[${time}] ${text}`;
    if (variant === "accent") {
      li.className = "log-accent";
    } else if (variant === "danger") {
      li.className = "log-danger";
    }
    commandLog.prepend(li);
    while (commandLog.children.length > 25) {
      commandLog.removeChild(commandLog.lastChild);
    }
  }

  setButtonsRunning(false);
  setRecordingState({ recording: false, count: 0 });
  syncModelButtons();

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
