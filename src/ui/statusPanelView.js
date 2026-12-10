import { Command, Exercise, SessionStatus } from "../core/types.js";

const EXERCISE_LABELS = Object.freeze({
  [Exercise.SQUAT]: "Squat",
  [Exercise.PUSHUP]: "Push-up",
  [Exercise.JUMPING_JACK]: "Jumping Jack",
});

const EXERCISE_TO_SWITCH_COMMAND = Object.freeze({
  [Exercise.SQUAT]: Command.SWITCH_SQUAT,
  [Exercise.PUSHUP]: Command.SWITCH_PUSHUP,
  [Exercise.JUMPING_JACK]: Command.SWITCH_JUMPING_JACK,
});

/**
 * Panel status sesi (U2) dan tombol kontrol terpisah (Pilih Olahraga, Mulai, Jeda, Reset, Stop).
 *
 * @param {Object} options
 * @param {(command: string) => void} options.onCommand
 */
export function createStatusPanelView(options) {
  const exerciseButtons = Array.from(
    document.querySelectorAll("#exercise-buttons button[data-exercise]"),
  );
  const btnStart = document.getElementById("btn-cmd-start");
  const btnPause = document.getElementById("btn-cmd-pause");
  const btnReset = document.getElementById("btn-cmd-reset");
  const btnStop = document.getElementById("btn-cmd-stop");

  const exerciseEl = document.getElementById("session-exercise");
  const statusEl = document.getElementById("session-status");
  const repsEl = document.getElementById("session-reps");
  const phaseEl = document.getElementById("session-phase");
  const lastCmdEl = document.getElementById("session-last-cmd");
  const noticeEl = document.getElementById("session-notice");
  const calibWrapEl = document.getElementById("calib-wrap");
  const calibBarEl = document.getElementById("calib-bar");
  const calibTextEl = document.getElementById("calib-text");

  let flashTimer = null;

  for (const btn of exerciseButtons) {
    btn.addEventListener("click", () => {
      const cmd = EXERCISE_TO_SWITCH_COMMAND[btn.dataset.exercise];
      if (cmd) options?.onCommand?.(cmd);
    });
  }

  btnStart.addEventListener("click", () => options?.onCommand?.(Command.START));
  btnPause.addEventListener("click", () => options?.onCommand?.(Command.PAUSE));
  btnReset.addEventListener("click", () => options?.onCommand?.(Command.RESET));
  btnStop.addEventListener("click", () => options?.onCommand?.(Command.STOP));

  function render(state) {
    exerciseEl.textContent = EXERCISE_LABELS[state.exercise] ?? state.exercise;
    statusEl.textContent = state.status;
    statusEl.className =
      state.status === SessionStatus.ACTIVE
        ? "stat-value status-ok"
        : state.status === SessionStatus.PAUSED
          ? "stat-value status-warn"
          : "stat-value";

    repsEl.textContent = String(state.reps ?? 0);
    phaseEl.textContent = state.phase ?? "-";
    lastCmdEl.textContent = state.lastCommand ?? "-";

    for (const btn of exerciseButtons) {
      btn.classList.toggle("active", btn.dataset.exercise === state.exercise);
    }

    const isIdle = state.status === SessionStatus.IDLE;
    const isActive = state.status === SessionStatus.ACTIVE;
    const isPaused = state.status === SessionStatus.PAUSED;

    btnStart.disabled = isActive;
    btnStart.textContent = isPaused ? "Lanjut (start)" : "Mulai (start)";
    btnPause.disabled = !isActive;
    btnStop.disabled = isIdle;
    btnReset.disabled = isIdle && (state.reps ?? 0) === 0;

    if (state.calibrating) {
      calibWrapEl.classList.remove("hidden");
      const pct = Math.max(0, Math.min(100, state.calibrationProgress ?? 0));
      calibBarEl.style.width = `${pct}%`;
      calibTextEl.textContent = `Kalibrasi posisi atas Push-up: ${pct}%`;
    } else {
      calibWrapEl.classList.add("hidden");
    }

    const msg = state.notice ?? "";
    noticeEl.textContent = msg;
    if (!msg) {
      noticeEl.className = "notice";
    } else if (msg.includes("kurang penuh") || msg.includes("jeda") || msg.includes("dijeda")) {
      noticeEl.className = "notice warn";
    } else {
      noticeEl.className = "notice ok";
    }
  }

  function flashRep() {
    if (flashTimer !== null) {
      clearTimeout(flashTimer);
    }
    repsEl.classList.add("flash");
    phaseEl.classList.add("flash");
    flashTimer = setTimeout(() => {
      repsEl.classList.remove("flash");
      phaseEl.classList.remove("flash");
      flashTimer = null;
    }, 320);
  }

  return {
    render,
    flashRep,
  };
}
