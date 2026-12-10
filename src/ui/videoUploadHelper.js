export const ALLOWED_VIDEO_MIME_TYPES = Object.freeze([
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

export const ALLOWED_VIDEO_EXTENSIONS = Object.freeze([".mp4", ".webm", ".mov"]);

/**
 * Ambil basename file secara aman (tanpa segmen direktori `..`, `/`, `\`).
 * @param {string} rawName
 * @returns {string}
 */
export function safeVideoBasename(rawName) {
  if (typeof rawName !== "string") return "video";
  const parts = rawName.split(/[/\\]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : "video";
}

/**
 * Validasi file video lokal (I4) terhadap allow-list MIME dan ekstensi.
 * @param {{ name?: string, type?: string, size?: number } | null | undefined} file
 * @returns {{ ok: true, name: string } | { ok: false, error: string }}
 */
export function validateVideoFile(file) {
  if (!file || typeof file !== "object") {
    return { ok: false, error: "Tidak ada berkas video yang dipilih." };
  }

  const name = safeVideoBasename(file.name);
  const lowerName = name.toLowerCase();
  const hasAllowedExt = ALLOWED_VIDEO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const mime = typeof file.type === "string" ? file.type.trim().toLowerCase() : "";

  if (mime) {
    if (!ALLOWED_VIDEO_MIME_TYPES.includes(mime)) {
      return {
        ok: false,
        error: "Format video tidak didukung. Pilih berkas MP4, WebM, atau MOV.",
      };
    }
  } else if (!hasAllowedExt) {
    return {
      ok: false,
      error: "Ekstensi berkas harus .mp4, .webm, atau .mov.",
    };
  }

  if (Number.isFinite(file.size) && file.size <= 0) {
    return { ok: false, error: "Berkas video kosong." };
  }

  return { ok: true, name };
}

/**
 * Hitung metrik evaluasi T3 (Predicted vs Ground Truth, MAE, Accuracy %).
 * @param {number} predictedReps
 * @param {number} groundTruthReps
 * @returns {{ predicted: number, groundTruth: number, absError: number, accuracyPct: number } | null}
 */
export function computeEvaluationMetrics(predictedReps, groundTruthReps) {
  if (!Number.isFinite(predictedReps) || !Number.isFinite(groundTruthReps) || groundTruthReps < 0) {
    return null;
  }
  const predicted = Math.max(0, Math.round(predictedReps));
  const groundTruth = Math.round(groundTruthReps);
  const absError = Math.abs(predicted - groundTruth);
  const accuracyPct =
    groundTruth > 0
      ? Math.max(0, (1 - absError / groundTruth) * 100)
      : predicted === 0
        ? 100
        : 0;
  return { predicted, groundTruth, absError, accuracyPct };
}
