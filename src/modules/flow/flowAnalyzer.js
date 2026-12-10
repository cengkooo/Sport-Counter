import { CONFIG } from "../../core/config.js";
import { FlowDirection } from "../../core/types.js";

/**
 * Klasifikasikan arah gerak dominan dari vektor flow rata-rata dan divergensi horizontal.
 * - `OUT` / `IN`: gerak simetris membuka/menutup ke kiri dan kanan terhadap pusat frame (Jumping Jack).
 * - `DOWN` / `UP`: perpindahan vertikal dominan (Squat / Push-up; `dy > 0` = turun di layar).
 * - `NONE`: magnitudo di bawah threshold noise atau gerak horizontal seragam tanpa dominasi vertikal.
 *
 * @param {{ dx: number, dy: number, radialX?: number, magnitude: number }} stats
 * @param {number} [magnitudeThreshold]
 * @returns {string}
 */
export function classifyFlowDirection(stats, magnitudeThreshold = CONFIG.flow.magnitudeThreshold) {
  if (!stats || !Number.isFinite(stats.magnitude) || stats.magnitude < magnitudeThreshold) {
    return FlowDirection.NONE;
  }

  const absDy = Math.abs(stats.dy ?? 0);
  const radialX = stats.radialX ?? 0;
  const absRadial = Math.abs(radialX);
  const componentFloor = magnitudeThreshold * 0.4;

  if (absRadial >= Math.max(absDy, componentFloor)) {
    return radialX > 0 ? FlowDirection.OUT : FlowDirection.IN;
  }
  if (absDy >= componentFloor) {
    return stats.dy > 0 ? FlowDirection.DOWN : FlowDirection.UP;
  }
  if (absRadial >= componentFloor) {
    return radialX > 0 ? FlowDirection.OUT : FlowDirection.IN;
  }
  return FlowDirection.NONE;
}

/**
 * Ringkas buffer output 2-channel Float32Array dari cv.calcOpticalFlowFarneback
 * menjadi mean dx, dy, magnitude, divergensi horizontal, serta arah dominan (A9-A10).
 * Piksel dengan magnitudo di bawah `magnitudeThreshold` disaring agar noise statis/cahaya teredam.
 *
 * @param {Float32Array | ArrayLike<number> | null | undefined} flowData
 * @param {number} width
 * @param {number} height
 * @param {Object} [options]
 * @param {number} [options.magnitudeThreshold]
 * @param {number} [options.minActiveRatio]
 * @returns {{ dx: number, dy: number, radialX: number, magnitude: number, direction: string, activeRatio: number }}
 */
export function summarizeOpticalFlow(flowData, width, height, options = {}) {
  const magnitudeThreshold = options.magnitudeThreshold ?? CONFIG.flow.magnitudeThreshold;
  const minActiveRatio = options.minActiveRatio ?? CONFIG.flow.minActiveRatio ?? 0.015;
  const empty = {
    dx: 0,
    dy: 0,
    radialX: 0,
    magnitude: 0,
    direction: FlowDirection.NONE,
    activeRatio: 0,
  };

  if (!flowData || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return empty;
  }

  const totalPixels = Math.floor(width) * Math.floor(height);
  if (flowData.length < totalPixels * 2) {
    return empty;
  }

  const midX = width / 2;
  const minActivePixels = Math.max(1, Math.ceil(totalPixels * minActiveRatio));
  const thresholdSq = magnitudeThreshold * magnitudeThreshold;

  let activeCount = 0;
  let sumDx = 0;
  let sumDy = 0;
  let sumRadialX = 0;
  let sumMag = 0;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = (rowOffset + x) * 2;
      const vx = flowData[idx];
      const vy = flowData[idx + 1];
      if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;

      const magSq = vx * vx + vy * vy;
      if (magSq < thresholdSq) continue;

      activeCount += 1;
      sumDx += vx;
      sumDy += vy;
      sumMag += Math.sqrt(magSq);
      if (x < midX) {
        sumRadialX -= vx;
      } else if (x > midX) {
        sumRadialX += vx;
      }
    }
  }

  const activeRatio = activeCount / totalPixels;
  if (activeCount < minActivePixels) {
    return { ...empty, activeRatio };
  }

  const dx = sumDx / activeCount;
  const dy = sumDy / activeCount;
  const radialX = sumRadialX / activeCount;
  const magnitude = sumMag / activeCount;
  const direction = classifyFlowDirection({ dx, dy, radialX, magnitude }, magnitudeThreshold);

  return { dx, dy, radialX, magnitude, direction, activeRatio };
}

/**
 * Gambar panah vektor Optical Flow ter-sampling ke canvas debug (A11).
 *
 * @param {CanvasRenderingContext2D | null} ctx
 * @param {Float32Array | ArrayLike<number> | null} flowData
 * @param {number} flowWidth
 * @param {number} flowHeight
 * @param {number} canvasWidth
 * @param {number} canvasHeight
 * @param {Object} [options]
 */
export function drawFlowOverlay(
  ctx,
  flowData,
  flowWidth,
  flowHeight,
  canvasWidth,
  canvasHeight,
  options = {},
) {
  if (!ctx) return;
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  if (!flowData || flowWidth <= 0 || flowHeight <= 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return;
  }

  const step = Math.max(4, options.step ?? CONFIG.flow.visualizationGridStep ?? 10);
  const magnitudeThreshold = options.magnitudeThreshold ?? CONFIG.flow.magnitudeThreshold;
  const thresholdSq = magnitudeThreshold * magnitudeThreshold;
  const scaleX = canvasWidth / flowWidth;
  const scaleY = canvasHeight / flowHeight;
  const vectorGain = options.vectorGain ?? 3.5;

  ctx.save();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(76, 155, 229, 0.8)";
  ctx.beginPath();

  for (let y = Math.floor(step / 2); y < flowHeight; y += step) {
    for (let x = Math.floor(step / 2); x < flowWidth; x += step) {
      const idx = (y * flowWidth + x) * 2;
      const vx = flowData[idx];
      const vy = flowData[idx + 1];
      if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;

      if (vx * vx + vy * vy < thresholdSq) continue;

      const startX = x * scaleX;
      const startY = y * scaleY;
      const endX = startX + vx * scaleX * vectorGain;
      const endY = startY + vy * scaleY * vectorGain;

      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);

      const angle = Math.atan2(endY - startY, endX - startX);
      const headLen = 5;
      ctx.lineTo(
        endX - headLen * Math.cos(angle - Math.PI / 6),
        endY - headLen * Math.sin(angle - Math.PI / 6),
      );
      ctx.moveTo(endX, endY);
      ctx.lineTo(
        endX - headLen * Math.cos(angle + Math.PI / 6),
        endY - headLen * Math.sin(angle + Math.PI / 6),
      );
    }
  }

  ctx.stroke();
  ctx.restore();
}
