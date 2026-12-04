import { describe, it, expect } from "vitest";
import { emptyPoseResult } from "../src/core/types.js";
import {
  JumpingJackCounter,
  PushupCounter,
  RepCounter,
  SquatCounter,
} from "../src/logic/index.js";

/**
 * Bangkitkan deret sinyal sinus sintetis dari restValue ke activeValue dan kembali ke restValue.
 * @param {number} cycles
 * @param {number} framesPerCycle
 * @param {number} restValue
 * @param {number} activeValue
 * @param {number} [frameMs=33]
 */
function generateSineSeries(cycles, framesPerCycle, restValue, activeValue, frameMs = 33) {
  const mid = (restValue + activeValue) / 2;
  const amp = (restValue - activeValue) / 2;
  const total = cycles * framesPerCycle;
  const series = [];

  for (let i = 0; i <= total; i += 1) {
    const theta = (2 * Math.PI * i) / framesPerCycle;
    const value = mid + amp * Math.cos(theta);
    series.push({ value, ts: i * frameMs });
  }
  return series;
}

function replayPoseLog(counter, frames) {
  let lastResult = null;
  for (const frame of frames) {
    lastResult = counter.update(frame);
  }
  return lastResult;
}

describe("RepCounter dasar (B7)", () => {
  it("tidak menghitung gerakan setengah jalan atau frame tidak valid", () => {
    const counter = new SquatCounter();

    // Berdiri -> turun setengah (125°) -> berdiri lagi -> 0 rep
    const halfSquat = [170, 140, 125, 145, 170];
    halfSquat.forEach((angle, i) => {
      const p = emptyPoseResult(i * 100);
      p.valid = true;
      p.angles.kneeL = angle;
      p.angles.kneeR = angle;
      counter.update(p);
    });
    expect(counter.reps).toBe(0);
    expect(counter.phase).toBe("UP");

    // Frame valid=false di tengah rep tidak mereset progres rep
    const seq = [
      { valid: true, angle: 170, ts: 600 },
      { valid: true, angle: 90, ts: 800 },
      { valid: false, angle: null, ts: 850 },
      { valid: true, angle: 170, ts: 1200 },
    ];
    for (const item of seq) {
      const p = emptyPoseResult(item.ts);
      p.valid = item.valid;
      p.angles.kneeL = item.angle;
      p.angles.kneeR = item.angle;
      counter.update(p);
    }
    expect(counter.reps).toBe(1);
  });

  it("menahan hitung ganda menggunakan minRepIntervalMs dan mendukung hook canTransition", () => {
    const gated = new RepCounter({
      restThreshold: 160,
      activeThreshold: 100,
      minRepIntervalMs: 400,
      extractMetric: (p) => p.angles.kneeL,
      canTransition: (_from, to, _p, flow) => !(to === "UP" && flow?.direction === "down"),
    });

    const makePose = (angle, ts) => {
      const p = emptyPoseResult(ts);
      p.valid = true;
      p.angles.kneeL = angle;
      return p;
    };

    // Rep 1 selesai pada ts=500
    gated.update(makePose(170, 0));
    gated.update(makePose(90, 250));
    gated.update(makePose(170, 500));
    expect(gated.reps).toBe(1);

    // Lonjakan terlalu cepat (< 400 ms sejak ts=500) tidak boleh menambah hitungan
    gated.update(makePose(90, 600));
    gated.update(makePose(170, 700));
    expect(gated.reps).toBe(1);

    // Hook flow menolak transisi kembali ke UP saat flow masih "down"
    gated.update(makePose(90, 1200));
    gated.update(makePose(170, 1600), { valid: true, direction: "down" });
    expect(gated.reps).toBe(1);
    gated.update(makePose(170, 1700), { valid: true, direction: "up" });
    expect(gated.reps).toBe(2);
  });
});

describe("Aturan Squat, Push-up, dan Jumping Jack + Uji Sinus & Jitter (B8-B11)", () => {
  it("menghitung tepat 5 repetisi Squat pada sinyal sinus sintetis", () => {
    const counter = new SquatCounter();
    const series = generateSineSeries(5, 30, 175, 85, 33);

    for (const { value, ts } of series) {
      const p = emptyPoseResult(ts);
      p.valid = true;
      p.angles.kneeL = value;
      p.angles.kneeR = value;
      counter.update(p);
    }

    expect(counter.reps).toBe(5);
    expect(counter.phase).toBe("UP");
  });

  it("menghitung tepat 4 repetisi Push-up dengan satu sisi siku null (kamera samping)", () => {
    const counter = new PushupCounter();
    const series = generateSineSeries(4, 30, 175, 80, 33);

    for (const { value, ts } of series) {
      const p = emptyPoseResult(ts);
      p.valid = true;
      p.angles.elbowL = value;
      p.angles.elbowR = null; // sisi jauh tertutup kamera samping
      counter.update(p);
    }

    expect(counter.reps).toBe(4);
    expect(counter.phase).toBe("UP");
  });

  it("menghitung tepat 6 repetisi Jumping Jack pada sinyal sinus sintetis", () => {
    const counter = new JumpingJackCounter();
    const series = generateSineSeries(6, 30, 0.8, 1.85, 33);

    for (const { value, ts } of series) {
      const p = emptyPoseResult(ts);
      p.valid = true;
      p.features.feetApart = value;
      p.features.handsToHead = value;
      counter.update(p);
    }

    expect(counter.reps).toBe(6);
    expect(counter.phase).toBe("CLOSED");
  });

  it("tahan jitter di sekitar threshold atas maupun bawah tanpa double counting", () => {
    const squat = new SquatCounter();
    // Jitter di sekitar 160° (rest) lalu turun dengan jitter di sekitar 100° (active) lalu naik + jitter di 160°
    const noisyAngles = [
      165, 159, 161, 158, 162,
      130, 102, 98, 103, 97, 101, 99,
      135, 161, 159, 162, 158, 164,
    ];

    noisyAngles.forEach((angle, i) => {
      const p = emptyPoseResult(i * 120);
      p.valid = true;
      p.angles.kneeL = angle;
      p.angles.kneeR = angle;
      squat.update(p);
    });
    expect(squat.reps).toBe(1);

    const jj = new JumpingJackCounter();
    const noisyRatio = [
      0.9, 1.12, 1.08, 1.15, 1.05,
      1.4, 1.62, 1.58, 1.65, 1.59, 1.63,
      1.3, 1.09, 1.12, 1.07, 1.0,
    ];
    noisyRatio.forEach((ratio, i) => {
      const p = emptyPoseResult(i * 120);
      p.valid = true;
      p.features.feetApart = ratio;
      jj.update(p);
    });
    expect(jj.reps).toBe(1);
  });

  it("memutar ulang contoh log JSON format PoseResult (simulasi format export A7)", () => {
    const sampleSquatJson = [
      { valid: true, angles: { kneeL: 172, kneeR: 171, elbowL: 165, elbowR: 166 }, features: { handsToHead: null, feetApart: null }, landmarks: null, ts: 0 },
      { valid: true, angles: { kneeL: 132, kneeR: 130, elbowL: 160, elbowR: 161 }, features: { handsToHead: null, feetApart: null }, landmarks: null, ts: 250 },
      { valid: true, angles: { kneeL: 92, kneeR: 94, elbowL: 158, elbowR: 159 }, features: { handsToHead: null, feetApart: null }, landmarks: null, ts: 520 },
      { valid: true, angles: { kneeL: 166, kneeR: 168, elbowL: 165, elbowR: 165 }, features: { handsToHead: null, feetApart: null }, landmarks: null, ts: 950 },
      { valid: true, angles: { kneeL: 95, kneeR: 96, elbowL: 160, elbowR: 160 }, features: { handsToHead: null, feetApart: null }, landmarks: null, ts: 1450 },
      { valid: true, angles: { kneeL: 169, kneeR: 170, elbowL: 165, elbowR: 165 }, features: { handsToHead: null, feetApart: null }, landmarks: null, ts: 1950 },
    ];

    const counter = new SquatCounter();
    const finalState = replayPoseLog(counter, sampleSquatJson);
    expect(finalState.reps).toBe(2);
    expect(finalState.phase).toBe("UP");
  });
});
