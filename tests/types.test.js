import { describe, it, expect } from "vitest";
import {
  Command, Exercise, SessionStatus,
  emptyPoseResult, emptyFlowResult, initialSessionState,
} from "../src/core/types.js";

describe("kontrak data", () => {
  it("PoseResult kosong tidak valid dan punya semua field", () => {
    const p = emptyPoseResult(5);
    expect(p.valid).toBe(false);
    expect(Object.keys(p.angles)).toEqual(["kneeL", "kneeR", "elbowL", "elbowR"]);
    expect(p.ts).toBe(5);
  });

  it("FlowResult kosong tidak valid dan tidak bergerak", () => {
    const f = emptyFlowResult();
    expect(f.valid).toBe(false);
    expect(f.magnitude).toBe(0);
  });

  it("SessionState awal: squat, IDLE, 0 repetisi", () => {
    const s = initialSessionState();
    expect(s.exercise).toBe(Exercise.SQUAT);
    expect(s.status).toBe(SessionStatus.IDLE);
    expect(s.reps).toBe(0);
  });

  it("enum Command berisi 8 perintah", () => {
    expect(Object.keys(Command)).toHaveLength(8);
  });
});
