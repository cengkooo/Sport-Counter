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
    angleMaxMissingFrames: 5, // tahan nilai sudut terakhir sementara saat tracking berkedip
    minVisibility: 0.5, // landmark di bawah nilai ini dianggap tidak terdeteksi
    modelUrl: "./models/pose_landmarker_lite.task",
    wasmBaseUrl: "./mediapipe/wasm",
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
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
  // Threshold awal hanya tebakan/hasil prototipe, WAJIB dikalibrasi ulang pada B11 Tahap 2.
  exercises: {
    minRepIntervalMs: 400, // jeda minimum antar repetisi valid (anti double counting)
    squat: {
      upAngle: 160,
      leaveUpAngle: 150,
      downAngle: 100,
      leaveDownAngle: 120,
    },
    pushup: {
      // Field upAngle/downAngle dipertahankan sementara sampai Fase 2 memigrasi PushupCounter.
      upAngle: 160,
      downAngle: 90,
      calibFrames: 20,
      targetDepth: 0.5,
      alpha: 0.4,
      restBelow: 0.15,
      startAbove: 0.30,
      peakAbove: 0.80,
      returnBelow: 0.65,
    },
    jumpingJack: {
      // Field openThreshold/closedThreshold dipertahankan sementara sampai Fase 2 memigrasi JumpingJackCounter.
      openThreshold: 1.6,
      closedThreshold: 1.1,
      legLo: 0.7,
      legHi: 1.8,
      armLo: -0.7,
      armHi: 0.6,
      alpha: 0.5,
      restBelow: 0.15,
      startAbove: 0.30,
      peakAbove: 0.80,
      returnBelow: 0.65,
    },
  },
  lightMode: false, // true = resolusi lebih kecil, flow lebih jarang (untuk Mac lama)
};
