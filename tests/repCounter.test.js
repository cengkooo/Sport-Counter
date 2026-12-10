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

    // Berdiri -> turun setengah (125°) -> berdiri lagi -> 0 rep dan flag incomplete=true
    const halfSquat = [170, 140, 125, 145, 170];
    let sawIncomplete = false;
    halfSquat.forEach((angle, i) => {
      const p = emptyPoseResult(i * 100);
      p.valid = true;
      p.angles.kneeL = angle;
      p.angles.kneeR = angle;
      const out = counter.update(p);
      if (out.incomplete) sawIncomplete = true;
    });
    expect(counter.reps).toBe(0);
    expect(counter.phase).toBe("UP");
    expect(sawIncomplete).toBe(true);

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

  it("mengkalibrasi 20 frame posisi atas lalu menghitung tepat 4 repetisi Push-up tampak depan", () => {
    const counter = new PushupCounter({ alpha: 1 });
    expect(counter.isCalibrating()).toBe(true);
    expect(counter.phase).toBe("CALIBRATING");

    for (let i = 0; i < 20; i += 1) {
      const p = emptyPoseResult(i * 33);
      p.valid = true;
      p.features.noseY = 120;
      p.features.shoulderWidth = 100;
      const res = counter.update(p);
      if (i < 19) {
        expect(res.calibrating).toBe(true);
      } else {
        expect(res.calibrating).toBe(false);
        expect(res.phase).toBe("UP");
      }
    }

    const series = generateSineSeries(4, 30, 120, 175, 33);
    for (const { value, ts } of series) {
      const p = emptyPoseResult(1000 + ts);
      p.valid = true;
      p.features.noseY = value;
      p.features.shoulderWidth = 100;
      counter.update(p);
    }

    expect(counter.reps).toBe(4);
    expect(counter.phase).toBe("UP");

    counter.reset();
    expect(counter.isCalibrating()).toBe(true);
    expect(counter.reps).toBe(0);
  });

  it("menghitung tepat 6 repetisi Jumping Jack gabungan dan menolak jika tangan diam", () => {
    const counter = new JumpingJackCounter();

    // Kaki terbuka lebar tapi tangan masih di bawah -> progres ~0.5 (< peakAbove 0.80) -> tidak dihitung
    const legsOnly = [
      { feetApart: 0.7, handsToHead: -0.7, ts: 0 },
      { feetApart: 1.9, handsToHead: -0.7, ts: 300 },
      { feetApart: 0.7, handsToHead: -0.7, ts: 800 },
    ];
    for (const item of legsOnly) {
      const p = emptyPoseResult(item.ts);
      p.valid = true;
      p.features.feetApart = item.feetApart;
      p.features.handsToHead = item.handsToHead;
      counter.update(p);
    }
    expect(counter.reps).toBe(0);

    // Kaki + tangan bergerak penuh -> 6 repetisi
    const series = generateSineSeries(6, 30, 0.05, 0.95, 33);
    for (const { value, ts } of series) {
      const p = emptyPoseResult(2000 + ts);
      p.valid = true;
      p.features.jumpingJackProgress = value;
      counter.update(p);
    }

    expect(counter.reps).toBe(6);
    expect(counter.phase).toBe("CLOSED");
  });

  it("tahan jitter di sekitar threshold atas/bawah dengan hysteresis 4-titik tanpa double counting", () => {
    const squat = new SquatCounter();
    // Jitter di 155°-162° tidak boleh memicu GOING_DOWN karena leaveUpAngle = 150°
    for (const [idx, angle] of [165, 159, 155, 161, 154].entries()) {
      const p = emptyPoseResult(idx * 50);
      p.valid = true;
      p.angles.kneeL = angle;
      p.angles.kneeR = angle;
      squat.update(p);
      expect(squat.phase).toBe("UP");
    }

    const noisyAngles = [
      165, 159, 161, 158, 162,
      130, 102, 98, 103, 97, 101, 99,
      135, 161, 159, 162, 158, 164,
    ];

    noisyAngles.forEach((angle, i) => {
      const p = emptyPoseResult(1000 + i * 120);
      p.valid = true;
      p.angles.kneeL = angle;
      p.angles.kneeR = angle;
      squat.update(p);
    });
    expect(squat.reps).toBe(1);

    const jj = new JumpingJackCounter();
    const noisyProgress = [
      0.05, 0.2, 0.14, 0.25, 0.1,
      0.5, 0.82, 0.75, 0.85, 0.72, 0.83,
      0.4, 0.14, 0.2, 0.12, 0.05,
    ];
    noisyProgress.forEach((prog, i) => {
      const p = emptyPoseResult(i * 120);
      p.valid = true;
      p.features.jumpingJackProgress = prog;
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
