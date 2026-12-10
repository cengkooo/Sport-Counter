// Definisi tiap gerakan. Antarmuka seragam:
//   exercise.reset()
//   exercise.step(landmarks | null, w, h) -> { phase, reps, event, metricLabel, metric }
// Semua angka konfigurasi ada di bagian atas tiap gerakan supaya gampang di-tuning.

import { LM, jointAngle } from "./geometry.js";
import { Smoother } from "./smoothing.js";
import { SquatCounter } from "./counter.js";
import { CycleCounter } from "./cycle.js";

const NOSE = 0;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seen = (p, min) => !!p && p.visibility >= min;
const pxDist = (a, b, w, h) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);

// ---------------------------------------------------------------- SQUAT
export function createSquat() {
  const counter = new SquatCounter();
  const left = new Smoother(0.5);
  const right = new Smoother(0.5);
  return {
    id: "squat",
    label: "Squat",
    hint: "Berdiri tampak samping, seluruh badan terlihat kamera.",
    reset() { counter.reset(); left.reset(); right.reset(); },
    step(lm, w, h) {
      const l = left.update(lm ? jointAngle(lm, LM.L_HIP, LM.L_KNEE, LM.L_ANKLE, w, h) : null);
      const r = right.update(lm ? jointAngle(lm, LM.R_HIP, LM.R_KNEE, LM.R_ANKLE, w, h) : null);
      const vals = [l, r].filter((v) => v !== null);
      const angle = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      const out = counter.update(angle);
      return { ...out, metricLabel: "Sudut lutut", metric: angle === null ? "-" : `${angle.toFixed(0)}°` };
    },
  };
}

// ---------------------------------------------------------------- PUSH-UP (kepala, tampak depan)
// Ukuran: seberapa jauh hidung turun dari posisi atas, dibagi lebar bahu.
// Posisi atas dikalibrasi otomatis dari beberapa frame pertama setelah "mulai".
export const PUSHUP_CONFIG = {
  calibFrames: 20,   // jumlah frame valid untuk kalibrasi posisi atas
  targetDepth: 0.5,  // turun sebesar 0.5x lebar bahu = progres 100%. Turunkan jika tidak pernah mencapai 100%.
  minVis: 0.5,
  alpha: 0.4,
};

export function createPushUp(cfg = PUSHUP_CONFIG, cycleCfg) {
  const counter = new CycleCounter(cycleCfg);
  const depthSmoother = new Smoother(cfg.alpha);
  let base = null;
  let acc = { n: 0, noseY: 0, shoulderW: 0 };

  return {
    id: "pushup",
    label: "Push-up",
    hint: "Kamera rendah di depan badan; kepala dan kedua bahu harus terlihat sepanjang gerakan.",
    startNotice: "Tahan posisi atas (lengan lurus) sekitar 1 detik untuk kalibrasi.",
    reset() {
      counter.reset();
      depthSmoother.reset();
      base = null;
      acc = { n: 0, noseY: 0, shoulderW: 0 };
    },
    step(lm, w, h) {
      let noseY = null, shoulderW = null;
      if (lm && seen(lm[NOSE], cfg.minVis) && seen(lm[LM.L_SHOULDER], cfg.minVis) && seen(lm[LM.R_SHOULDER], cfg.minVis)) {
        noseY = lm[NOSE].y * h;
        shoulderW = pxDist(lm[LM.L_SHOULDER], lm[LM.R_SHOULDER], w, h);
      }

      if (!base) {
        if (noseY !== null) {
          acc.n += 1; acc.noseY += noseY; acc.shoulderW += shoulderW;
          if (acc.n >= cfg.calibFrames) base = { noseY: acc.noseY / acc.n, shoulderW: acc.shoulderW / acc.n };
        }
        return {
          phase: "KALIBRASI", reps: counter.reps, event: null, calibrating: true,
          metricLabel: "Kalibrasi", metric: `${Math.round((100 * acc.n) / cfg.calibFrames)}%`,
        };
      }

      const depth = noseY === null ? null : (noseY - base.noseY) / base.shoulderW; // positif = hidung turun
      const progress = depthSmoother.update(depth === null ? null : clamp01(depth / cfg.targetDepth));
      const out = counter.update(progress);
      return { ...out, metricLabel: "Kedalaman", metric: progress === null ? "-" : `${Math.round(progress * 100)}%` };
    },
  };
}

// ---------------------------------------------------------------- JUMPING JACK (tampak depan)
// Progres = rata-rata dari (a) seberapa tinggi tangan dan (b) seberapa lebar kaki,
// masing-masing dinormalisasi supaya tidak bergantung jarak ke kamera.
export const JJ_CONFIG = {
  legLo: 0.7,   // jarak pergelangan kaki / lebar bahu saat kaki rapat (progres 0)
  legHi: 1.8,   // ... saat kaki terbuka lebar (progres 1)
  armLo: -0.7,  // tinggi pergelangan tangan di atas bahu / panjang badan, tangan di bawah (progres 0)
  armHi: 0.6,   // ... tangan di atas kepala (progres 1)
  minVis: 0.5,
  alpha: 0.5,
};

export function jumpingJackProgress(lm, w, h, cfg = JJ_CONFIG) {
  const ids = [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP, LM.L_WRIST, LM.R_WRIST, LM.L_ANKLE, LM.R_ANKLE];
  if (!lm || !ids.every((i) => seen(lm[i], cfg.minVis))) return null;

  const [ls, rs, lh, rh, lw, rw, la, ra] = ids.map((i) => lm[i]);
  const shoulderW = pxDist(ls, rs, w, h);
  const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
  const hipMid = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
  const torso = pxDist(shoulderMid, hipMid, w, h);
  if (shoulderW === 0 || torso === 0) return null;

  const legSpread = (Math.abs(la.x - ra.x) * w) / shoulderW;
  const armUp = ((shoulderMid.y - (lw.y + rw.y) / 2) * h) / torso;

  const legP = clamp01((legSpread - cfg.legLo) / (cfg.legHi - cfg.legLo));
  const armP = clamp01((armUp - cfg.armLo) / (cfg.armHi - cfg.armLo));
  return (legP + armP) / 2;
}

export function createJumpingJack(cfg = JJ_CONFIG, cycleCfg) {
  const counter = new CycleCounter(cycleCfg);
  const smoother = new Smoother(cfg.alpha);
  return {
    id: "jumpingjack",
    label: "Jumping Jack",
    hint: "Berdiri tampak depan, seluruh badan terlihat, beri ruang untuk lengan terangkat.",
    reset() { counter.reset(); smoother.reset(); },
    step(lm, w, h) {
      const p = smoother.update(jumpingJackProgress(lm, w, h, cfg));
      const out = counter.update(p);
      return { ...out, metricLabel: "Progres gerak", metric: p === null ? "-" : `${Math.round(p * 100)}%` };
    },
  };
}

export const EXERCISE_FACTORIES = {
  squat: createSquat,
  pushup: createPushUp,
  jumpingjack: createJumpingJack,
};
