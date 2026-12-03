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
  },
  // Threshold awal (derajat) hanya tebakan, WAJIB dikalibrasi dengan video uji.
  exercises: {
    squat: { upAngle: 160, downAngle: 100 },
    pushup: { upAngle: 160, downAngle: 90 },
    jumpingJack: { openThreshold: 1.6, closedThreshold: 1.1 }, // rasio terhadap lebar bahu
  },
  lightMode: false, // true = resolusi lebih kecil, flow lebih jarang (untuk Mac lama)
};
