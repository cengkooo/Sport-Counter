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

const ACTIVE_PHASES = new Set([
  "GOING_DOWN",
  "BOTTOM",
  "GOING_UP",
  "OPENING",
  "OPEN",
  "CLOSING",
]);

/**
 * Panel status sesi (U2), segmented latihan, shutter, dan tombol kontrol sesi.
 *
 * @param {Object} options
 * @param {(command: string) => void} options.onCommand
 */
export function createStatusPanelView(options) {
  const exerciseGroup = document.getElementById("exercise-buttons");
  const exerciseButtons = Array.from(
    document.querySelectorAll("#exercise-buttons button[data-exercise]"),
  );
  const btnStart = document.getElementById("btn-cmd-start");
  const shutterLabel = document.getElementById("shutter-label");
  const btnPause = document.getElementById("btn-cmd-pause");
  const btnReset = document.getElementById("btn-cmd-reset");
  const btnStop = document.getElementById("btn-cmd-stop");

  const exerciseEl = document.getElementById("session-exercise");
  const statusEl = document.getElementById("session-status");
  const repsEl = document.getElementById("session-reps");
  const phaseEl = document.getElementById("session-phase");
  const repBallEl = document.getElementById("hud-rep-ball");
  const confettiEl = document.getElementById("hud-confetti");
  const lastCmdEl = document.getElementById("session-last-cmd");
  const noticeEl = document.getElementById("session-notice");
  const calibWrapEl = document.getElementById("calib-wrap");
  const calibBarEl = document.getElementById("calib-bar");
  const calibTextEl = document.getElementById("calib-text");

  let flashTimer = null;
  let confettiTimer = null;
  let voiceTimer = null;
  let voiceHighlightedEl = null;

  for (const btn of exerciseButtons) {
    btn.addEventListener("click", () => {
      const cmd = EXERCISE_TO_SWITCH_COMMAND[btn.dataset.exercise];
      if (cmd) options?.onCommand?.(cmd);
    });
  }

  // Navigasi panah kiri/kanan sesuai kontrak radiogroup
  exerciseGroup?.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const idx = exerciseButtons.indexOf(document.activeElement);
    if (idx === -1) return;
    e.preventDefault();
    const delta = e.key === "ArrowRight" ? 1 : -1;
    const nextBtn =
      exerciseButtons[(idx + delta + exerciseButtons.length) % exerciseButtons.length];
    nextBtn.focus();
    const cmd = EXERCISE_TO_SWITCH_COMMAND[nextBtn.dataset.exercise];
    if (cmd) options?.onCommand?.(cmd);
  });

  btnStart.addEventListener("click", () => options?.onCommand?.(Command.START));
  btnPause.addEventListener("click", () => options?.onCommand?.(Command.PAUSE));
  btnReset.addEventListener("click", () => options?.onCommand?.(Command.RESET));
  btnStop.addEventListener("click", () => options?.onCommand?.(Command.STOP));

  function updatePhaseClass(phase) {
    phaseEl.classList.remove("phase-active", "phase-calib");
    if (phase === "CALIBRATING") {
      phaseEl.classList.add("phase-calib");
    } else if (ACTIVE_PHASES.has(phase)) {
      phaseEl.classList.add("phase-active");
    }
  }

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
    const phase = state.phase ?? "-";
    phaseEl.textContent = phase;
    updatePhaseClass(phase);
    lastCmdEl.textContent = state.lastCommand ?? "-";

    for (const btn of exerciseButtons) {
      const selected = btn.dataset.exercise === state.exercise;
      btn.classList.toggle("active", selected);
      btn.setAttribute("aria-checked", String(selected));
    }

    const isIdle = state.status === SessionStatus.IDLE;
    const isActive = state.status === SessionStatus.ACTIVE;
    const isPaused = state.status === SessionStatus.PAUSED;

    btnStart.disabled = isActive;
    btnStart.classList.toggle("is-session-active", isActive);
    const startText = isActive ? "Berjalan" : isPaused ? "Lanjut" : "Mulai";
    if (shutterLabel) {
      shutterLabel.textContent = startText;
    } else {
      btnStart.textContent = startText;
    }
    btnStart.title = isActive ? "Sesi sedang berjalan" : "";
    btnStart.setAttribute(
      "aria-label",
      isActive ? "Sesi latihan sedang berjalan" : isPaused ? "Lanjutkan sesi" : "Mulai sesi latihan",
    );

    btnPause.disabled = !isActive;
    btnPause.title = isActive ? "" : "Jeda hanya aktif saat sesi berjalan";

    btnStop.disabled = isIdle;
    btnStop.title = isIdle ? "Belum ada sesi yang berjalan" : "";

    const resetDisabled = isIdle && (state.reps ?? 0) === 0;
    btnReset.disabled = resetDisabled;
    btnReset.title = resetDisabled ? "Hitungan masih 0 dan sesi belum berjalan" : "";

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
    if (repBallEl) {
      repBallEl.classList.remove("is-bouncing");
      void repBallEl.offsetWidth;
      repBallEl.classList.add("is-bouncing");
    }
    flashTimer = setTimeout(() => {
      repsEl.classList.remove("flash");
      phaseEl.classList.remove("flash");
      if (repBallEl) {
        repBallEl.classList.remove("is-bouncing");
      }
      flashTimer = null;
    }, 360);
  }

  function showStopCelebration() {
    if (!confettiEl) return;
    if (confettiTimer !== null) {
      clearTimeout(confettiTimer);
    }
    confettiEl.classList.remove("is-showing");
    void confettiEl.offsetWidth;
    confettiEl.classList.add("is-showing");
    confettiTimer = setTimeout(() => {
      confettiEl.classList.remove("is-showing");
      confettiTimer = null;
    }, 1250);
  }

  function resolveCommandButton(command) {
    switch (command) {
      case Command.START:
      case Command.RESUME:
        return btnStart;
      case Command.PAUSE:
        return btnPause;
      case Command.RESET:
        return btnReset;
      case Command.STOP:
        return btnStop;
      case Command.SWITCH_SQUAT:
        return exerciseButtons.find((b) => b.dataset.exercise === Exercise.SQUAT) ?? null;
      case Command.SWITCH_PUSHUP:
        return exerciseButtons.find((b) => b.dataset.exercise === Exercise.PUSHUP) ?? null;
      case Command.SWITCH_JUMPING_JACK:
        return exerciseButtons.find((b) => b.dataset.exercise === Exercise.JUMPING_JACK) ?? null;
      default:
        return null;
    }
  }

  function triggerVoiceHighlight(command) {
    const target = resolveCommandButton(command);
    if (!target) return;
    if (voiceHighlightedEl) {
      voiceHighlightedEl.classList.remove("is-voice-triggered");
    }
    if (voiceTimer !== null) {
      clearTimeout(voiceTimer);
    }
    voiceHighlightedEl = target;
    target.classList.add("is-voice-triggered");
    voiceTimer = setTimeout(() => {
      target.classList.remove("is-voice-triggered");
      voiceHighlightedEl = null;
      voiceTimer = null;
    }, 320);
  }

  return {
    render,
    flashRep,
    showStopCelebration,
    triggerVoiceHighlight,
  };
}
