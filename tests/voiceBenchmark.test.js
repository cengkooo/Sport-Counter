import { describe, it, expect, vi } from "vitest";
import { createEventBus } from "../src/core/eventBus.js";
import { Command, Events } from "../src/core/types.js";
import { createAudioModule } from "../src/modules/audio/audioModule.js";
import { matchCommand } from "../src/modules/audio/commandMatcher.js";

/**
 * Matriks uji terstruktur T2: 8 perintah x 10 variasi ucapan/transkrip = 80 kasus.
 */
const T2_COMMAND_MATRIX = [
  {
    command: Command.START,
    utterances: [
      "start",
      "Start!",
      "start counting",
      "start workout",
      "ok start",
      "please start",
      "begin",
      "go",
      "[unk] start",
      "stard",
    ],
  },
  {
    command: Command.PAUSE,
    utterances: [
      "pause",
      "Pause!",
      "please pause",
      "wait",
      "please wait",
      "hold",
      "hold on",
      "[unk] pause",
      "pauze",
      "paused",
    ],
  },
  {
    command: Command.STOP,
    utterances: [
      "stop",
      "Stop.",
      "stop counting",
      "stop now",
      "please stop",
      "ok stop",
      "[unk] stop",
      "stopp",
      "stopp counting",
      "stop workout",
    ],
  },
  {
    command: Command.RESUME,
    utterances: [
      "resume",
      "Resume!",
      "continue",
      "carry on",
      "ok resume",
      "please continue",
      "resum",
      "resumed",
      "[unk] resume",
      "resume workout",
    ],
  },
  {
    command: Command.RESET,
    utterances: [
      "reset",
      "Reset!",
      "restart",
      "reset count",
      "zero",
      "re set",
      "resett",
      "please reset",
      "[unk] reset",
      "reset now",
    ],
  },
  {
    command: Command.HOW_MANY,
    utterances: [
      "how many",
      "How many?",
      "how many reps",
      "what is the count",
      "count",
      "total",
      "how manny",
      "how money",
      "tell me how many",
      "[unk] how many",
    ],
  },
  {
    command: Command.SWITCH_SQUAT,
    utterances: [
      "switch squat",
      "switch squats",
      "switch to squat",
      "switch to squats",
      "squat",
      "squats",
      "swich squat",
      "switch squad",
      "squat please",
      "[unk] switch squat",
    ],
  },
  {
    command: Command.SWITCH_PUSHUP,
    utterances: [
      "switch push up",
      "switch pushup",
      "switch pushups",
      "switch push ups",
      "switch to push up",
      "switch to pushup",
      "push up",
      "push ups",
      "swich push up",
      "[unk] switch to push-ups",
    ],
  },
  {
    command: Command.SWITCH_JUMPING_JACK,
    utterances: [
      "switch jumping jack",
      "switch jumping jacks",
      "switch to jumping jack",
      "switch to jumping jacks",
      "jumping jack",
      "jumping jacks",
      "swich jumping jack",
      "jumping jac",
      "jumping jack please",
      "[unk] jumping jack",
    ],
  },
];

const DISTRACTORS = [
  "",
  "[unk]",
  "hello",
  "hello world",
  "what",
  "old",
  "cold",
  "banana",
  "water please",
  "one two three",
  "music playing",
  "background noise",
  "nice weather",
  "testing microphone",
  "random chatter",
  "top",
  "star",
  "clean",
  "switch",
  "ok thanks",
];

function makeSineFrame(amplitude, length = 480) {
  const frame = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    frame[i] = amplitude * Math.sin((2 * Math.PI * 350 * i) / 16000);
  }
  return frame;
}

describe("Benchmark terstruktur T2: 9 perintah x 10 ucapan & false positive", () => {
  it("mencapai akurasi 90/90 pada matriks 9 perintah x 10 variasi transkrip", () => {
    let total = 0;
    let correct = 0;

    for (const row of T2_COMMAND_MATRIX) {
      expect(row.utterances).toHaveLength(10);
      for (const utterance of row.utterances) {
        total += 1;
        const matched = matchCommand(utterance);
        expect(matched?.command, `Gagal pada "${utterance}"`).toBe(row.command);
        if (matched?.command === row.command) correct += 1;
      }
    }

    expect(total).toBe(90);
    expect(correct).toBe(90);
  });

  it("menolak seluruh 20 distractor / kata latar tanpa false positive", () => {
    for (const phrase of DISTRACTORS) {
      const matched = matchCommand(phrase);
      expect(matched, `False positive pada "${phrase}"`).toBeNull();
    }
  });

  it("menjaga gerbang VAD di kondisi tenang dan berisik tanpa memicu perintah palsu", async () => {
    for (const condition of [
      { name: "tenang", noiseAmp: 0.006, jitterAmp: 0.008, speechAmp: 0.18 },
      { name: "berisik", noiseAmp: 0.056, jitterAmp: 0.075, speechAmp: 0.28 },
    ]) {
      const bus = createEventBus();
      const acceptedFrames = [];
      const emittedCommands = [];
      let onFrameCb = null;

      bus.on(Events.COMMAND, (c) => emittedCommands.push(c));

      const audio = createAudioModule({
        eventBus: bus,
        micFactory: async ({ onFrame }) => {
          onFrameCb = onFrame;
          return { stop: async () => {} };
        },
        engineFactory: () => ({
          load: async () => ({ loadTimeMs: 10, grammarActive: true }),
          acceptWaveformFloat: (f) => acceptedFrames.push(f),
          retrieveFinalResult: () => {},
          onResult: () => () => {},
          onPartialResult: () => () => {},
          dispose: () => {},
          getStats: () => ({ ready: true }),
        }),
        vadOptions: { calibrationFrames: 5, frameMs: 30, hangoverMs: 60 },
      });

      await audio.start();

      // 5 frame kalibrasi + 10 frame noise latar -> 0 frame boleh tembus ke Vosk
      for (let i = 0; i < 5; i += 1) onFrameCb(makeSineFrame(condition.noiseAmp), i * 30);
      for (let i = 0; i < 10; i += 1) onFrameCb(makeSineFrame(condition.jitterAmp), (5 + i) * 30);
      expect(acceptedFrames, `Noise tembus pada kondisi ${condition.name}`).toHaveLength(0);

      // Ucapan jelas -> tembus gerbang VAD
      onFrameCb(makeSineFrame(condition.speechAmp), 500);
      expect(acceptedFrames.length, `Speech tidak tembus pada ${condition.name}`).toBeGreaterThan(0);

      // Noise transkrip [unk] diabaikan aman
      audio.handleTranscript("[unk]");
      expect(emittedCommands).toHaveLength(0);
    }
  });
});
