/**
 * Ekstraksi fitur audio domain waktu (RMS & ZCR) dan utilitas resampling PCM.
 */

/**
 * Hitung Root Mean Square (energi) dari satu frame PCM.
 * @param {Float32Array|number[]} frame
 * @returns {number}
 */
export function computeRms(frame) {
  if (!frame || frame.length === 0) return 0;

  let sumSq = 0;
  for (let i = 0; i < frame.length; i += 1) {
    const sample = frame[i];
    sumSq += sample * sample;
  }
  return Math.sqrt(sumSq / frame.length);
}

/**
 * Hitung Zero-Crossing Rate ternormalisasi pada rentang [0, 1].
 * Nilai 0 berada di sisi non-negatif agar sinyal diam tidak dihitung melintas nol.
 * @param {Float32Array|number[]} frame
 * @returns {number}
 */
export function computeZcr(frame) {
  if (!frame || frame.length < 2) return 0;

  let crossings = 0;
  for (let i = 1; i < frame.length; i += 1) {
    const prev = frame[i - 1];
    const curr = frame[i];
    if ((prev >= 0 && curr < 0) || (prev < 0 && curr >= 0)) {
      crossings += 1;
    }
  }
  return crossings / (frame.length - 1);
}

/**
 * Ekstrak fitur DSP dasar untuk satu frame audio.
 * @param {Float32Array|number[]} frame
 * @returns {{ rms: number, zcr: number }}
 */
export function extractAudioFeatures(frame) {
  return {
    rms: computeRms(frame),
    zcr: computeZcr(frame),
  };
}

/**
 * Resample linear buffer PCM dari sourceRate ke targetRate.
 * Dipakai saat browser (mis. Safari) mengabaikan sampleRate 16 kHz pada AudioContext.
 * @param {Float32Array} input
 * @param {number} sourceRate
 * @param {number} targetRate
 * @returns {Float32Array}
 */
export function resampleLinear(input, sourceRate, targetRate) {
  if (!input || input.length === 0) return new Float32Array(0);
  if (sourceRate <= 0 || targetRate <= 0) {
    throw new RangeError("Sample rate harus bernilai positif.");
  }
  if (sourceRate === targetRate) return input;

  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i += 1) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[idx];
    const s1 = idx + 1 < input.length ? input[idx + 1] : s0;
    output[i] = s0 + (s1 - s0) * frac;
  }
  return output;
}
