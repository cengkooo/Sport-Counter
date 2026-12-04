import { CONFIG } from "../../core/config.js";

/**
 * Voice Activity Detection (VAD) berbasis energi (RMS)
 * dengan kalibrasi noise floor awal dan mekanisme hangover.
 *
 * @param {Object} [options]
 * @param {number} [options.frameMs]
 * @param {number} [options.hangoverMs]
 * @param {number} [options.calibrationFrames]
 * @param {number} [options.minRms]
 * @param {number} [options.multiplier]
 */
export function createVad(options = {}) {
  const frameMs = options.frameMs ?? CONFIG.audio.frameMs;
  const hangoverMs = options.hangoverMs ?? CONFIG.audio.vadHangoverMs;
  const calibrationFrames = options.calibrationFrames ?? CONFIG.audio.vadCalibrationFrames;
  const minRms = options.minRms ?? CONFIG.audio.vadMinRms;
  const multiplier = options.multiplier ?? CONFIG.audio.vadMultiplier;

  const hangoverFrames = Math.max(0, Math.ceil(hangoverMs / frameMs));

  let calibCount = 0;
  let calibSum = 0;
  let calibrated = calibrationFrames <= 0;
  let noiseFloor = 0;
  let threshold = minRms;
  let speaking = false;
  let hangoverRemaining = 0;

  function reset() {
    calibCount = 0;
    calibSum = 0;
    calibrated = calibrationFrames <= 0;
    noiseFloor = 0;
    threshold = minRms;
    speaking = false;
    hangoverRemaining = 0;
  }

  /**
   * Proses nilai RMS untuk satu frame audio.
   * @param {number} rms
   * @returns {{
   *   speaking: boolean,
   *   rms: number,
   *   threshold: number,
   *   noiseFloor: number,
   *   calibrated: boolean,
   *   transition: "speech_start"|"speech_end"|null
   * }}
   */
  function process(rms) {
    const safeRms = Number.isFinite(rms) && rms > 0 ? rms : 0;

    if (!calibrated) {
      calibSum += safeRms;
      calibCount += 1;
      if (calibCount >= calibrationFrames) {
        noiseFloor = calibSum / calibCount;
        threshold = Math.max(minRms, noiseFloor * multiplier);
        calibrated = true;
      }
      return {
        speaking: false,
        rms: safeRms,
        threshold,
        noiseFloor,
        calibrated,
        transition: null,
      };
    }

    let transition = null;

    if (safeRms >= threshold) {
      hangoverRemaining = hangoverFrames;
      if (!speaking) {
        speaking = true;
        transition = "speech_start";
      }
    } else if (speaking) {
      if (hangoverRemaining > 0) {
        hangoverRemaining -= 1;
      } else {
        speaking = false;
        transition = "speech_end";
      }
    } else {
      // Adaptasi lambat noise floor saat kondisi senyap agar tahan pergeseran bising latar.
      noiseFloor = noiseFloor * 0.98 + safeRms * 0.02;
      threshold = Math.max(minRms, noiseFloor * multiplier);
    }

    return {
      speaking,
      rms: safeRms,
      threshold,
      noiseFloor,
      calibrated,
      transition,
    };
  }

  function getState() {
    return {
      calibrated,
      noiseFloor,
      threshold,
      speaking,
      hangoverRemaining,
      hangoverFrames,
    };
  }

  return { process, reset, getState };
}
