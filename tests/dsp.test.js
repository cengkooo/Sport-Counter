import { describe, it, expect } from "vitest";
import { computeRms, computeZcr, extractAudioFeatures, resampleLinear } from "../src/modules/audio/dsp.js";

function generateSine(freqHz, sampleRate, length, amplitude = 1) {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

function generatePseudoNoise(length, seed = 1337) {
  const out = new Float32Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i += 1) {
    // LCG deterministik agar hasil tes konsisten
    state = (1664525 * state + 1013904223) >>> 0;
    out[i] = (state / 0xffffffff) * 2 - 1;
  }
  return out;
}

describe("dsp audio features (B2)", () => {
  it("mengembalikan RMS dan ZCR nol untuk sinyal diam atau kosong", () => {
    expect(computeRms(new Float32Array(0))).toBe(0);
    expect(computeZcr(new Float32Array(0))).toBe(0);

    const silence = new Float32Array(480);
    expect(extractAudioFeatures(silence)).toEqual({ rms: 0, zcr: 0 });
  });

  it("menghitung RMS akurat pada sinyal DC konstan dengan ZCR nol", () => {
    const dc = new Float32Array(480).fill(0.5);
    const { rms, zcr } = extractAudioFeatures(dc);
    expect(rms).toBeCloseTo(0.5, 5);
    expect(zcr).toBe(0);
  });

  it("menghitung RMS dan ZCR mendekati teori untuk gelombang sinus 440 Hz (30 ms @ 16 kHz)", () => {
    const sampleRate = 16000;
    const frameLength = 480; // 30 ms
    const amplitude = 0.8;
    const sine = generateSine(440, sampleRate, frameLength, amplitude);

    const { rms, zcr } = extractAudioFeatures(sine);
    expect(rms).toBeCloseTo(amplitude / Math.SQRT2, 2);
    // 2 * f / fs = 880 / 16000 = 0.055
    expect(zcr).toBeCloseTo((2 * 440) / sampleRate, 2);
  });

  it("menghitung ZCR = 1 untuk sinyal bolak-balik setiap sampel", () => {
    const alternating = Float32Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? 1 : -1));
    expect(computeRms(alternating)).toBeCloseTo(1, 5);
    expect(computeZcr(alternating)).toBeCloseTo(1, 5);
  });

  it("membedakan white noise berenergi tinggi dengan ZCR jauh di atas sinus rendah", () => {
    const lowSine = generateSine(200, 16000, 480, 0.5);
    const noise = generatePseudoNoise(480);

    const sineFeat = extractAudioFeatures(lowSine);
    const noiseFeat = extractAudioFeatures(noise);

    expect(noiseFeat.rms).toBeGreaterThan(0.4);
    expect(noiseFeat.zcr).toBeGreaterThan(sineFeat.zcr * 5);
  });

  it("melakukan resample linear dari 48 kHz ke 16 kHz dengan rasio panjang tepat", () => {
    const input = generateSine(400, 48000, 1440, 0.6); // 30 ms @ 48 kHz
    const resampled = resampleLinear(input, 48000, 16000);
    expect(resampled.length).toBe(480);
    expect(computeRms(resampled)).toBeCloseTo(0.6 / Math.SQRT2, 2);
  });
});
