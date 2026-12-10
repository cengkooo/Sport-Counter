import { CONFIG } from "../../core/config.js";
import { DrawingUtils, FilesetResolver, PoseLandmarker } from "./vendor/vision_bundle.mjs";

/**
 * Muat MediaPipe PoseLandmarker dari aset WASM dan model lokal.
 * Mencoba GPU delegate terlebih dahulu, lalu fallback ke CPU (untuk Safari/Mac atau GPU bermasalah).
 *
 * @param {Object} [poseCfg]
 * @returns {Promise<PoseLandmarker>}
 */
export async function createPoseLandmarker(poseCfg = CONFIG.pose) {
  const wasmBaseUrl = poseCfg.wasmBaseUrl ?? CONFIG.pose.wasmBaseUrl;
  const modelUrl = poseCfg.modelUrl ?? CONFIG.pose.modelUrl;

  const fileset = await FilesetResolver.forVisionTasks(wasmBaseUrl);
  const build = (delegate) =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: "VIDEO",
      numPoses: poseCfg.numPoses ?? CONFIG.pose.numPoses,
      minPoseDetectionConfidence:
        poseCfg.minPoseDetectionConfidence ?? CONFIG.pose.minPoseDetectionConfidence,
      minPosePresenceConfidence:
        poseCfg.minPosePresenceConfidence ?? CONFIG.pose.minPosePresenceConfidence,
      minTrackingConfidence:
        poseCfg.minTrackingConfidence ?? CONFIG.pose.minTrackingConfidence,
    });

  try {
    const gpuLandmarker = await build("GPU");
    if (gpuLandmarker && typeof gpuLandmarker === "object") {
      gpuLandmarker.__delegate = "GPU";
    }
    return gpuLandmarker;
  } catch (err) {
    const reason = err instanceof Error ? err.message : "GPU delegate gagal";
    console.warn(`GPU delegate gagal (${reason}), fallback ke CPU.`);
    const cpuLandmarker = await build("CPU");
    if (cpuLandmarker && typeof cpuLandmarker === "object") {
      cpuLandmarker.__delegate = "CPU";
    }
    return cpuLandmarker;
  }
}

/**
 * Buat pembungkus DrawingUtils MediaPipe untuk konteks canvas 2D.
 * @param {CanvasRenderingContext2D} ctx
 */
export function createPoseDrawingUtils(ctx) {
  return new DrawingUtils(ctx);
}

/**
 * Gambar kerangka dan titik landmark pose pada canvas.
 *
 * @param {CanvasRenderingContext2D | null} ctx
 * @param {DrawingUtils | null} drawingUtils
 * @param {Array<any> | null} landmarks
 * @param {number} width
 * @param {number} height
 */
export function drawPoseOverlay(ctx, drawingUtils, landmarks, width, height) {
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  if (!landmarks || !drawingUtils) return;

  drawingUtils.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS, {
    color: "#4cc38a",
    lineWidth: 3,
  });
  drawingUtils.drawLandmarks(landmarks, {
    color: "#ffffff",
    fillColor: "#e5604d",
    radius: 3,
  });
}
