import { describe, it, expect } from "vitest";
import { Command } from "../src/core/types.js";
import {
  COMMAND_GRAMMAR,
  matchCommand,
  normalizeTranscript,
} from "../src/modules/audio/commandMatcher.js";

describe("commandMatcher & restricted grammar (B5)", () => {
  it("mengenali seluruh 9 enum Command dengan benar", () => {
    expect(matchCommand("start")?.command).toBe(Command.START);
    expect(matchCommand("pause")?.command).toBe(Command.PAUSE);
    expect(matchCommand("stop")?.command).toBe(Command.STOP);
    expect(matchCommand("resume")?.command).toBe(Command.RESUME);
    expect(matchCommand("reset")?.command).toBe(Command.RESET);
    expect(matchCommand("how many")?.command).toBe(Command.HOW_MANY);
    expect(matchCommand("switch squat")?.command).toBe(Command.SWITCH_SQUAT);
    expect(matchCommand("switch push up")?.command).toBe(Command.SWITCH_PUSHUP);
    expect(matchCommand("switch jumping jack")?.command).toBe(Command.SWITCH_JUMPING_JACK);
  });

  it("menangani variasi tanda baca, token [unk], dan frasa pengantar", () => {
    expect(normalizeTranscript("  [unk] Switch   Push-Ups! ")).toBe("switch push ups");
    expect(matchCommand("How many?")?.command).toBe(Command.HOW_MANY);
    expect(matchCommand("[unk] please switch to push-up")?.command).toBe(Command.SWITCH_PUSHUP);
    expect(matchCommand("switch to jumping jacks")?.command).toBe(Command.SWITCH_JUMPING_JACK);
    expect(matchCommand("squats")?.command).toBe(Command.SWITCH_SQUAT);
  });

  it("melakukan fuzzy match untuk salah eja/transkrip ringan", () => {
    expect(matchCommand("resum")?.command).toBe(Command.RESUME);
    expect(matchCommand("swich squat")?.command).toBe(Command.SWITCH_SQUAT);
    expect(matchCommand("how manny")?.command).toBe(Command.HOW_MANY);
    expect(matchCommand("jumping jac")?.command).toBe(Command.SWITCH_JUMPING_JACK);
  });

  it("mengembalikan null untuk ucapan tak dikenal atau noise kosong", () => {
    expect(matchCommand("")).toBeNull();
    expect(matchCommand("[unk]")).toBeNull();
    expect(matchCommand("hello world")).toBeNull();
    expect(matchCommand("banana water")).toBeNull();
    expect(matchCommand("top")).toBeNull();
  });

  it("menyertakan token [unk] dalam daftar grammar terbatas", () => {
    expect(COMMAND_GRAMMAR).toContain("[unk]");
    expect(COMMAND_GRAMMAR).toContain("start");
    expect(COMMAND_GRAMMAR).toContain("switch push up");
  });
});
