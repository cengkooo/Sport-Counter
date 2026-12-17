import { describe, it, expect, vi } from "vitest";
import { createEventBus } from "../src/core/eventBus.js";
import { Events } from "../src/core/types.js";
import { createAudioFeedback } from "../src/logic/audioFeedback.js";
import { createAudioModule } from "../src/modules/audio/audioModule.js";
import { matchCommand } from "../src/modules/audio/commandMatcher.js";

/**
 * Regresi untuk bug "perintah terbaca berulang": sistem mengucapkan responnya
 * sendiri lewat speechSynthesis, lalu mikrofon mendengar ucapan itu dan
 * mencocokkannya kembali sebagai perintah — berputar tanpa henti sehingga
 * penghitung repetisi tidak pernah berjalan.
 */

// Semua kalimat yang diucapkan sistem (lihat src/logic/sessionManager.js).
const SPOKEN_PHRASES = [
  "Mode changed",
  "Counting",
  "Active",
  "Waiting",
  "Finished",
  "Cleared",
  "0 repetitions",
  "3 repetitions",
  "12 repetitions",
];

function createStubEngine() {
  return {
    load: async () => ({ loadTimeMs: 1, grammarActive: true }),
    acceptWaveformFloat: () => {},
    retrieveFinalResult: () => {},
    onResult: () => () => {},
    onPartialResult: () => () => {},
    dispose: () => {},
    getStats: () => ({ ready: false }),
  };
}

describe("Anti-loop umpan balik suara", () => {
  it("tidak ada kalimat ucapan sistem yang cocok dengan perintah mana pun", () => {
    for (const phrase of SPOKEN_PHRASES) {
      expect(matchCommand(phrase), `ucapan sistem "${phrase}" tidak boleh jadi perintah`).toBeNull();
    }
  });

  it("membisukan mikrofon membuat transkrip diabaikan", () => {
    const bus = createEventBus();
    const commands = [];
    bus.on(Events.COMMAND, (payload) => commands.push(payload.command));

    const module = createAudioModule({
      eventBus: bus,
      engineFactory: () => createStubEngine(),
    });

    // Kontrol: perintah normal tetap diteruskan.
    module.handleTranscript("pause");
    expect(commands).toEqual(["pause"]);

    // Selama sistem bersuara, transkrip apa pun dibuang.
    module.setMuted(true);
    expect(module.isMuted()).toBe(true);
    expect(module.handleTranscript("stop")).toBeNull();
    expect(module.handleTranscript("start")).toBeNull();
    expect(commands).toEqual(["pause"]);

    // Setelah dibunyikan kembali, perintah diteruskan lagi.
    module.setMuted(false);
    expect(module.isMuted()).toBe(false);
    module.handleTranscript("how many");
    expect(commands).toEqual(["pause", "howMany"]);
  });

  it("frame audio dibuang saat mikrofon bisu", () => {
    const bus = createEventBus();
    const module = createAudioModule({
      eventBus: bus,
      engineFactory: () => createStubEngine(),
    });

    const frame = new Float32Array(480);
    module.setMuted(true);
    expect(module.handleFrame(frame, 1000)).toBeNull();
    module.setMuted(false);
    expect(module.handleFrame(frame, 1030)).not.toBeNull();
  });

  it("AudioFeedback melaporkan status bicara agar mikrofon bisa dibisukan", () => {
    let utterance = null;
    const fakeSpeech = { cancel: vi.fn(), speak: (u) => { utterance = u; } };
    class FakeUtterance {
      constructor(text) {
        this.text = text;
      }
    }

    const feedback = createAudioFeedback({
      speechSynth: fakeSpeech,
      UtteranceClass: FakeUtterance,
    });

    const changes = [];
    feedback.onSpeakingChange((speaking) => changes.push(speaking));

    expect(feedback.isSpeaking()).toBe(false);

    feedback.speak("Counting");
    expect(feedback.isSpeaking()).toBe(true);
    expect(utterance.text).toBe("Counting");

    // onend menutup jendela bisu.
    utterance.onend();
    expect(feedback.isSpeaking()).toBe(false);
    expect(changes).toEqual([true, false]);
  });
});
