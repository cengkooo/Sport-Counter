import { CONFIG } from "../../core/config.js";

/**
 * Indeks landmark MediaPipe Pose (sisi kiri/kanan sesuai tubuh pengguna).
 * @readonly
 */
export const LM = Object.freeze({
  NOSE: 0,
  L_SHOULDER: 11,
  R_SHOULDER: 12,
  L_ELBOW: 13,
  R_ELBOW: 14,
  L_WRIST: 15,
  R_WRIST: 16,
  L_HIP: 23,
  R_HIP: 24,
  L_KNEE: 25,
  R_KNEE: 26,
  L_ANKLE: 27,
  R_ANKLE: 28,
});

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/**
 * Periksa apakah landmark memiliki koordinat valid dan visibility memadai.
 * @param {{ x: number, y: number, visibility?: number } | null | undefined} point
 * @param {number} [minVis]
 * @returns {boolean}
 */
export function isLandmarkVisible(point, minVis = CONFIG.pose.minVisibility) {
  if (!point) return false;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  const vis = Number.isFinite(point.visibility) ? point.visibility : 0;
  return vis >= minVis;
}

/**
 * Jarak Euclidean dalam satuan piksel frame antara dua landmark ternormalisasi.
 * @param {{ x: number, y: number }} a
 * @param {{ x: number, y: number }} b
 * @param {number} w
 * @param {number} h
 * @returns {number}
 */
export function pxDist(a, b, w, h) {
  return Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
}

/**
 * Hitung sudut (derajat, 0-180) di titik b yang dibentuk vektor b->a dan b->c.
 * Koordinat dikalikan lebar/tinggi frame agar rasio aspek non-persegi tidak mendistorsi sudut.
 *
 * @param {{ x: number, y: number } | null | undefined} a
 * @param {{ x: number, y: number } | null | undefined} b
 * @param {{ x: number, y: number } | null | undefined} c
 * @param {number} w
 * @param {number} h
 * @returns {number | null}
 */
export function angleDeg(a, b, c, w, h) {
  if (!a || !b || !c) return null;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;

  const v1x = (a.x - b.x) * w;
  const v1y = (a.y - b.y) * h;
  const v2x = (c.x - b.x) * w;
  const v2y = (c.y - b.y) * h;

  const mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (mag === 0) return null;

  const cos = (v1x * v2x + v1y * v2y) / mag;
  const clamped = Math.min(1, Math.max(-1, cos));
  return (Math.acos(clamped) * 180) / Math.PI;
}

/**
 * Hitung sudut sendi dari array landmark berdasarkan 3 indeks titik.
 * Mengembalikan null bila salah satu titik tidak ada atau visibility di bawah minVis.
 *
 * @param {Array<any> | null | undefined} landmarks
 * @param {number} ia
 * @param {number} ib
 * @param {number} ic
 * @param {number} w
 * @param {number} h
 * @param {number} [minVis]
 * @returns {number | null}
 */
export function jointAngle(landmarks, ia, ib, ic, w, h, minVis = CONFIG.pose.minVisibility) {
  if (!Array.isArray(landmarks)) return null;
  const a = landmarks[ia];
  const b = landmarks[ib];
  const c = landmarks[ic];
  if (!isLandmarkVisible(a, minVis) || !isLandmarkVisible(b, minVis) || !isLandmarkVisible(c, minVis)) {
    return null;
  }
  return angleDeg(a, b, c, w, h);
}

/**
 * Ekstrak posisi vertikal hidung (piksel) dan lebar bahu (piksel) untuk Push-up tampak depan.
 *
 * @param {Array<any> | null | undefined} landmarks
 * @param {number} w
 * @param {number} h
 * @param {number} [minVis]
 * @returns {{ noseY: number | null, shoulderWidth: number | null }}
 */
export function computePushupFeatures(landmarks, w, h, minVis = CONFIG.pose.minVisibility) {
  if (!Array.isArray(landmarks) || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return { noseY: null, shoulderWidth: null };
  }

  const nose = landmarks[LM.NOSE];
  const lShoulder = landmarks[LM.L_SHOULDER];
  const rShoulder = landmarks[LM.R_SHOULDER];
  if (
    !isLandmarkVisible(nose, minVis) ||
    !isLandmarkVisible(lShoulder, minVis) ||
    !isLandmarkVisible(rShoulder, minVis)
  ) {
    return { noseY: null, shoulderWidth: null };
  }

  const shoulderWidth = pxDist(lShoulder, rShoulder, w, h);
  if (!Number.isFinite(shoulderWidth) || shoulderWidth <= 0) {
    return { noseY: null, shoulderWidth: null };
  }

  return {
    noseY: nose.y * h,
    shoulderWidth,
  };
}

/**
 * Ekstrak fitur Jumping Jack ternormalisasi (rasio bukaan kaki & ketinggian pergelangan tangan)
 * serta progres gabungan 0..1 dari rata-rata keduanya.
 *
 * @param {Array<any> | null | undefined} landmarks
 * @param {number} w
 * @param {number} h
 * @param {Object} [cfg]
 * @param {number} [minVis]
 * @returns {{ handsToHead: number | null, feetApart: number | null, jumpingJackProgress: number | null }}
 */
export function computeJumpingJackFeatures(
  landmarks,
  w,
  h,
  cfg = CONFIG.exercises.jumpingJack,
  minVis = CONFIG.pose.minVisibility,
) {
  const empty = { handsToHead: null, feetApart: null, jumpingJackProgress: null };
  if (!Array.isArray(landmarks) || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return empty;
  }

  const ids = [
    LM.L_SHOULDER,
    LM.R_SHOULDER,
    LM.L_HIP,
    LM.R_HIP,
    LM.L_WRIST,
    LM.R_WRIST,
    LM.L_ANKLE,
    LM.R_ANKLE,
  ];
  if (!ids.every((id) => isLandmarkVisible(landmarks[id], minVis))) {
    return empty;
  }

  const [ls, rs, lh, rh, lw, rw, la, ra] = ids.map((id) => landmarks[id]);
  const shoulderW = pxDist(ls, rs, w, h);
  const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
  const hipMid = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
  const torso = pxDist(shoulderMid, hipMid, w, h);
  if (!Number.isFinite(shoulderW) || shoulderW <= 0 || !Number.isFinite(torso) || torso <= 0) {
    return empty;
  }

  const feetApart = (Math.abs(la.x - ra.x) * w) / shoulderW;
  const handsToHead = ((shoulderMid.y - (lw.y + rw.y) / 2) * h) / torso;

  const legSpan = cfg.legHi - cfg.legLo;
  const armSpan = cfg.armHi - cfg.armLo;
  if (legSpan === 0 || armSpan === 0) {
    return { handsToHead, feetApart, jumpingJackProgress: null };
  }

  const legP = clamp01((feetApart - cfg.legLo) / legSpan);
  const armP = clamp01((handsToHead - cfg.armLo) / armSpan);

  return {
    handsToHead,
    feetApart,
    jumpingJackProgress: (legP + armP) / 2,
  };
}

/**
 * Ekstrak seluruh sudut dan fitur mentah PoseResult dari landmark frame tunggal.
 *
 * @param {Array<any> | null | undefined} landmarks
 * @param {number} w
 * @param {number} h
 * @param {Object} [options]
 * @param {number} [options.minVisibility]
 * @param {Object} [options.jumpingJackConfig]
 * @returns {{ valid: boolean, angles: { kneeL: number|null, kneeR: number|null, elbowL: number|null, elbowR: number|null }, features: { handsToHead: number|null, feetApart: number|null, jumpingJackProgress: number|null, noseY: number|null, shoulderWidth: number|null } }}
 */
export function extractRawPoseMetrics(landmarks, w, h, options = {}) {
  const minVis = options.minVisibility ?? CONFIG.pose.minVisibility;
  const jjCfg = options.jumpingJackConfig ?? CONFIG.exercises.jumpingJack;

  const angles = {
    kneeL: jointAngle(landmarks, LM.L_HIP, LM.L_KNEE, LM.L_ANKLE, w, h, minVis),
    kneeR: jointAngle(landmarks, LM.R_HIP, LM.R_KNEE, LM.R_ANKLE, w, h, minVis),
    elbowL: jointAngle(landmarks, LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST, w, h, minVis),
    elbowR: jointAngle(landmarks, LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST, w, h, minVis),
  };

  const pushup = computePushupFeatures(landmarks, w, h, minVis);
  const jumpingJack = computeJumpingJackFeatures(landmarks, w, h, jjCfg, minVis);

  const features = {
    handsToHead: jumpingJack.handsToHead,
    feetApart: jumpingJack.feetApart,
    jumpingJackProgress: jumpingJack.jumpingJackProgress,
    noseY: pushup.noseY,
    shoulderWidth: pushup.shoulderWidth,
  };

  const valid =
    Array.isArray(landmarks) &&
    landmarks.length > 0 &&
    (Number.isFinite(angles.kneeL) ||
      Number.isFinite(angles.kneeR) ||
      Number.isFinite(angles.elbowL) ||
      Number.isFinite(angles.elbowR) ||
      Number.isFinite(features.noseY) ||
      Number.isFinite(features.jumpingJackProgress));

  return { valid, angles, features };
}
