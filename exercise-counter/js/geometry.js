// Fungsi murni (tanpa kamera) supaya mudah diuji sendiri.

// Indeks landmark MediaPipe Pose (sisi kiri/kanan sesuai tubuh orangnya)
export const LM = {
  L_SHOULDER: 11, R_SHOULDER: 12,
  L_ELBOW: 13,    R_ELBOW: 14,
  L_WRIST: 15,    R_WRIST: 16,
  L_HIP: 23,      R_HIP: 24,
  L_KNEE: 25,     R_KNEE: 26,
  L_ANKLE: 27,    R_ANKLE: 28,
};

/**
 * Sudut di titik b (derajat, 0-180) yang dibentuk garis b->a dan b->c.
 * a, b, c: {x, y} ternormalisasi (0-1). w, h: lebar & tinggi frame dalam piksel.
 * Koordinat diubah ke piksel dulu; kalau tidak, sudut terdistorsi
 * karena frame tidak persegi.
 */
export function angleDeg(a, b, c, w, h) {
  const v1x = (a.x - b.x) * w, v1y = (a.y - b.y) * h;
  const v2x = (c.x - b.x) * w, v2y = (c.y - b.y) * h;
  const mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (mag === 0) return null;
  const cos = (v1x * v2x + v1y * v2y) / mag;
  const clamped = Math.min(1, Math.max(-1, cos)); // cegah NaN akibat pembulatan
  return (Math.acos(clamped) * 180) / Math.PI;
}

/**
 * Sudut sendi dari array landmark. Mengembalikan null jika salah satu
 * dari tiga titik kurang terlihat (visibility di bawah minVis).
 */
export function jointAngle(landmarks, ia, ib, ic, w, h, minVis = 0.5) {
  const a = landmarks[ia], b = landmarks[ib], c = landmarks[ic];
  if (!a || !b || !c) return null;
  if (Math.min(a.visibility, b.visibility, c.visibility) < minVis) return null;
  return angleDeg(a, b, c, w, h);
}
