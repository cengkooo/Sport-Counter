import { CONFIG } from "../../core/config.js";

/**
 * Exponential Moving Average (EMA) untuk menghaluskan angka sendi/progres yang bergetar:
 * hasil = alpha * nilaiBaru + (1 - alpha) * hasilSebelumnya.
 */
export class Smoother {
  /**
   * @param {number} [alpha]       bobot nilai terbaru (0..1)
   * @param {number} [maxMissing]  jumlah frame hilang berturut-turut sebelum nilai di-reset ke null
   */
  constructor(
    alpha = CONFIG.pose.smoothingAlpha,
    maxMissing = CONFIG.pose.angleMaxMissingFrames,
  ) {
    this.alpha = alpha;
    this.maxMissing = maxMissing;
    this.value = null;
    this.missing = 0;
  }

  /**
   * @param {number | null | undefined} raw
   * @returns {number | null}
   */
  update(raw) {
    if (raw === null || raw === undefined || !Number.isFinite(raw)) {
      this.missing += 1;
      if (this.missing > this.maxMissing) {
        this.value = null;
      }
      return this.value;
    }

    this.missing = 0;
    this.value =
      this.value === null ? raw : this.alpha * raw + (1 - this.alpha) * this.value;
    return this.value;
  }

  reset() {
    this.value = null;
    this.missing = 0;
  }
}

/**
 * Buat penghalus EMA untuk seluruh metrik sudut sendi dan progres Jumping Jack.
 * Nilai noseY & shoulderWidth dibiarkan mentah agar kalibrasi PushupCounter merata-ratakan nilai asli.
 *
 * @param {Object} [options]
 * @param {number} [options.alpha]
 * @param {number} [options.jjAlpha]
 * @param {number} [options.maxMissing]
 */
export function createPoseSmoother(options = {}) {
  const alpha = options.alpha ?? CONFIG.pose.smoothingAlpha;
  const jjAlpha = options.jjAlpha ?? CONFIG.exercises.jumpingJack.alpha;
  const maxMissing = options.maxMissing ?? CONFIG.pose.angleMaxMissingFrames;

  const angleSmoothers = {
    kneeL: new Smoother(alpha, maxMissing),
    kneeR: new Smoother(alpha, maxMissing),
    elbowL: new Smoother(alpha, maxMissing),
    elbowR: new Smoother(alpha, maxMissing),
  };
  const jjProgressSmoother = new Smoother(jjAlpha, maxMissing);

  /**
   * @param {{ valid: boolean, angles: Object, features: Object }} rawMetrics
   */
  function smooth(rawMetrics) {
    const angles = {
      kneeL: angleSmoothers.kneeL.update(rawMetrics?.angles?.kneeL),
      kneeR: angleSmoothers.kneeR.update(rawMetrics?.angles?.kneeR),
      elbowL: angleSmoothers.elbowL.update(rawMetrics?.angles?.elbowL),
      elbowR: angleSmoothers.elbowR.update(rawMetrics?.angles?.elbowR),
    };

    const rawFeatures = rawMetrics?.features ?? {};
    const features = {
      handsToHead: rawFeatures.handsToHead ?? null,
      feetApart: rawFeatures.feetApart ?? null,
      jumpingJackProgress: jjProgressSmoother.update(rawFeatures.jumpingJackProgress),
      noseY: rawFeatures.noseY ?? null,
      shoulderWidth: rawFeatures.shoulderWidth ?? null,
    };

    return {
      valid: Boolean(rawMetrics?.valid),
      angles,
      features,
    };
  }

  function reset() {
    for (const s of Object.values(angleSmoothers)) s.reset();
    jjProgressSmoother.reset();
  }

  return { smooth, reset };
}
