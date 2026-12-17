import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CONFIG } from "../src/core/config.js";
import { createEventBus } from "../src/core/eventBus.js";
import { createAudioModule } from "../src/modules/audio/audioModule.js";

/**
 * Regresi: sesi Web Speech memang ditutup berkala oleh Chrome/Edge (jeda hening,
 * batas layanan), dan penutupan itu bisa muncul sebagai galat sesaat seperti
 * "network". Sebelumnya satu galat saja langsung membuang Web Speech dan memuat
 * Vosk (~41 MB) walaupun internet pengguna sehat. Sekarang harus tahan beberapa
 * kegagalan berturut-turut lebih dulu.
 */

class FakeSpeechRecognition {
  start() {}
  stop() {}
  abort() {}
}

function createStubVoskEngine() {
  return {
    load: vi.fn(async () => ({ loadTimeMs: 5, grammarActive: true })),
    acceptWaveformFloat: vi.fn(),
    retrieveFinalResult: vi.fn(),
    onResult: () => () => {},
    onPartialResult: () => () => {},
    dispose: vi.fn(),
    getStats: () => ({ ready: false }),
  };
}

function createFakeWebSpeech() {
  const resultListeners = new Set();
  const errorListeners = new Set();
  return {
    startCount: 0,
    start() {
      this.startCount += 1;
      return Promise.resolve();
    },
    stop: vi.fn(() => Promise.resolve()),
    dispose: vi.fn(),
    onResult(listener) {
      resultListeners.add(listener);
      return () => resultListeners.delete(listener);
    },
    onError(listener) {
      errorListeners.add(listener);
      return () => errorListeners.delete(listener);
    },
    isRunning: () => true,
    fireError(code) {
      for (const fn of errorListeners) fn(code);
    },
    fireResult(text) {
      for (const fn of resultListeners) fn(text);
    },
  };
}

describe("Ketahanan mesin Web Speech sebelum jatuh ke Vosk", () => {
  const originalDelay = CONFIG.audio.webSpeechRestartDelayMs;
  const originalMax = CONFIG.audio.webSpeechMaxFailures;

  beforeEach(() => {
    globalThis.SpeechRecognition = FakeSpeechRecognition;
    CONFIG.audio.webSpeechRestartDelayMs = 5;
    CONFIG.audio.webSpeechMaxFailures = 3;
  });

  afterEach(() => {
    delete globalThis.SpeechRecognition;
    CONFIG.audio.webSpeechRestartDelayMs = originalDelay;
    CONFIG.audio.webSpeechMaxFailures = originalMax;
  });

  it("galat layanan sesaat tidak langsung memuat Vosk", async () => {
    const bus = createEventBus();
    const voskEngine = createStubVoskEngine();
    const webSpeech = createFakeWebSpeech();
    const statuses = [];

    const module = createAudioModule({
      eventBus: bus,
      engineFactory: () => voskEngine,
      webSpeechFactory: () => webSpeech,
      micFactory: async () => ({ stop: async () => {} }),
      onStatus: (status) => statuses.push(status),
    });

    await module.start();
    expect(module.getEngineInfo().active).toBe("webspeech");
    expect(voskEngine.load).not.toHaveBeenCalled();

    // Dua gangguan berturut-turut: masih bertahan di Web Speech.
    webSpeech.fireError("network");
    webSpeech.fireError("network");
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(module.getEngineInfo().active).toBe("webspeech");
    expect(voskEngine.load).not.toHaveBeenCalled();
    expect(statuses.some((s) => s.detail?.retrying === true)).toBe(true);

    // Kegagalan ketiga barulah memicu perpindahan ke Vosk offline.
    webSpeech.fireError("network");
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(module.getEngineInfo().active).toBe("vosk");
    expect(voskEngine.load).toHaveBeenCalledTimes(1);
  });

  it("izin mikrofon ditolak langsung dilaporkan tanpa memuat Vosk", async () => {
    const bus = createEventBus();
    const voskEngine = createStubVoskEngine();
    const webSpeech = createFakeWebSpeech();
    const statuses = [];

    const module = createAudioModule({
      eventBus: bus,
      engineFactory: () => voskEngine,
      webSpeechFactory: () => webSpeech,
      micFactory: async () => ({ stop: async () => {} }),
      onStatus: (status) => statuses.push(status),
    });

    await module.start();
    webSpeech.fireError("not-allowed");
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(voskEngine.load).not.toHaveBeenCalled();
    expect(statuses.some((s) => s.state === "error" && s.detail === "not-allowed")).toBe(true);
  });

  it("hasil transkrip yang berhasil mereset penghitung kegagalan", async () => {
    const bus = createEventBus();
    const voskEngine = createStubVoskEngine();
    const webSpeech = createFakeWebSpeech();

    const module = createAudioModule({
      eventBus: bus,
      engineFactory: () => voskEngine,
      webSpeechFactory: () => webSpeech,
      micFactory: async () => ({ stop: async () => {} }),
    });

    await module.start();

    webSpeech.fireError("network");
    webSpeech.fireError("network");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(module.getEngineInfo().active).toBe("webspeech");

    // Transkrip sukses mengembalikan hitungan ke nol, sehingga dua galat berikutnya
    // tidak langsung menghabiskan jatah.
    webSpeech.fireResult("pause");
    webSpeech.fireError("network");
    webSpeech.fireError("network");
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(module.getEngineInfo().active).toBe("webspeech");
    expect(voskEngine.load).not.toHaveBeenCalled();
  });

  it("membisukan transkrip tidak menghentikan pengenal (penyebab sesi mati permanen)", async () => {
    const bus = createEventBus();
    const webSpeech = createFakeWebSpeech();

    const module = createAudioModule({
      eventBus: bus,
      engineFactory: () => createStubVoskEngine(),
      webSpeechFactory: () => webSpeech,
      micFactory: async () => ({ stop: async () => {} }),
    });

    await module.start();
    const startCountAfterStart = webSpeech.startCount;

    module.setMuted(true);
    expect(module.isMuted()).toBe(true);
    module.setMuted(false);
    expect(module.isMuted()).toBe(false);

    // Pengenal harus tetap hidup: sebelumnya stop()+start() di sini yang membuat
    // perintah suara hanya bisa dipakai sekali.
    expect(webSpeech.stop).not.toHaveBeenCalled();
    expect(webSpeech.startCount).toBe(startCountAfterStart);
    expect(module.getEngineInfo().active).toBe("webspeech");
  });

  it("gema ucapan sistem masih dibuang sesaat setelah bunyi selesai", async () => {
    const bus = createEventBus();
    const webSpeech = createFakeWebSpeech();
    const commands = [];
    bus.on("command", (payload) => commands.push(payload.command));

    const module = createAudioModule({
      eventBus: bus,
      engineFactory: () => createStubVoskEngine(),
      webSpeechFactory: () => webSpeech,
      micFactory: async () => ({ stop: async () => {} }),
    });

    await module.start();

    // Saat sistem bersuara: transkrip dibuang.
    module.setMuted(true);
    webSpeech.fireResult("stop");

    // Tepat setelah bunyi berhenti: gema yang baru tiba masih dibuang.
    module.setMuted(false);
    webSpeech.fireResult("pause");
    expect(commands).toEqual([]);

    // Setelah jendela penjaga lewat, perintah normal kembali diterima.
    await new Promise((resolve) =>
      setTimeout(resolve, (CONFIG.audio.voiceResumeGuardMs ?? 800) + 120),
    );
    webSpeech.fireResult("reset");
    expect(commands).toEqual(["reset"]);
  });
});
