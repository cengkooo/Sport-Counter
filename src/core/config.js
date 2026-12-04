// Semua angka yang perlu dikalibrasi ada di sini, jangan hardcode di modul.
export const APP_NAME = "Exercise Repetition Counter";
export const APP_VERSION = "0.1.0";

export const CONFIG = {
  camera: {
    width: 640,
    height: 480,
    deviceId: null, // isi kalau mau memilih kamera tertentu (mis. bukan Continuity Camera di Mac)
  },
  pose: {
    smoothingAlpha: 0.4, // EMA: makin kecil makin halus tapi makin lambat
    minVisibility: 0.5, // landmark di bawah nilai ini dianggap tidak terdeteksi
  },
  flow: {
    width: 320, // frame di-resize sebelum Farneback supaya ringan
    height: 240,
    everyNthFrame: 2, // jalankan flow tiap N frame
    magnitudeThreshold: 0.3, // di bawah ini dianggap diam (kalibrasi)
  },
  audio: {
    sampleRate: 16000,
    frameMs: 30,
    vadHangoverMs: 300,
    vadCalibrationFrames: 15, // ~450 ms awal untuk kalibrasi noise floor
    vadMinRms: 0.015, // batas minimum RMS agar ruangan senyap tidak memicu suara
    vadMultiplier: 2.5, // threshold adaptif = max(vadMinRms, noiseFloor * vadMultiplier)
    vadPreRollFrames: 3, // jumlah frame sebelum speech_start yang ikut dikirim ke ASR
    fuzzyMinSimilarity: 0.77, // skor minimum fuzzy match (tuning T2: tangkap "how money", tahan false positive)
    commandCooldownMs: 800, // jeda anti duplikat perintah identik beruntun
    modelUrl: "./models/vosk-model-small-en-us-0.15.tar.gz",
  },
  // Threshold awal (derajat) hanya tebakan, WAJIB dikalibrasi dengan video uji.
  exercises: {
    minRepIntervalMs: 400, // jeda minimum antar repetisi valid (anti double counting)
    squat: { upAngle: 160, downAngle: 100 },
    pushup: { upAngle: 160, downAngle: 90 },
    jumpingJack: { openThreshold: 1.6, closedThreshold: 1.1 }, // rasio terhadap lebar bahu
  },
  lightMode: false, // true = resolusi lebih kecil, flow lebih jarang (untuk Mac lama)
};
