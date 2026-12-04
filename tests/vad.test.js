import { describe, it, expect } from "vitest";
import { createVad } from "../src/modules/audio/vad.js";

describe("vad berbasis energi (B3)", () => {
  it("melakukan kalibrasi noise floor awal sebelum mendeteksi bicara", () => {
    const vad = createVad({
      calibrationFrames: 5,
      minRms: 0.015,
      multiplier: 2.5,
      frameMs: 30,
      hangoverMs: 90,
    });

    for (let i = 0; i < 4; i += 1) {
      const r = vad.process(0.01);
      expect(r.calibrated).toBe(false);
      expect(r.speaking).toBe(false);
    }

    const done = vad.process(0.01);
    expect(done.calibrated).toBe(true);
    expect(done.noiseFloor).toBeCloseTo(0.01, 5);
    expect(done.threshold).toBeCloseTo(0.025, 5);
  });

  it("menahan status speaking selama durasi hangover lalu memicu speech_end", () => {
    const vad = createVad({
      calibrationFrames: 3,
      minRms: 0.02,
      multiplier: 2.0,
      frameMs: 30,
      hangoverMs: 90, // 3 frame hangover
    });

    // Kalibrasi dengan noise rendah (0.005 -> threshold pakai minRms 0.02)
    for (let i = 0; i < 3; i += 1) vad.process(0.005);

    const start = vad.process(0.08);
    expect(start.speaking).toBe(true);
    expect(start.transition).toBe("speech_start");

    // Energi turun di bawah threshold: harus tetap speaking selama 3 frame hangover
    for (let i = 0; i < 3; i += 1) {
      const hold = vad.process(0.005);
      expect(hold.speaking).toBe(true);
      expect(hold.transition).toBeNull();
    }

    // Frame berikutnya barulah bicara dianggap selesai
    const end = vad.process(0.005);
    expect(end.speaking).toBe(false);
    expect(end.transition).toBe("speech_end");
  });

  it("mengabaikan noise latar tinggi setelah dikalibrasi di ruangan berisik", () => {
    const vad = createVad({
      calibrationFrames: 5,
      minRms: 0.015,
      multiplier: 2.5,
      frameMs: 30,
      hangoverMs: 300,
    });

    // Ruangan berisik konstan dengan RMS ~0.04 -> threshold ~0.10
    for (let i = 0; i < 5; i += 1) vad.process(0.04);

    // Fluktuasi bising kecil tidak memicu speech
    expect(vad.process(0.06).speaking).toBe(false);
    expect(vad.process(0.08).speaking).toBe(false);

    // Ucapan jelas di atas threshold tetap terdeteksi
    const speech = vad.process(0.15);
    expect(speech.speaking).toBe(true);
    expect(speech.transition).toBe("speech_start");
  });
});
