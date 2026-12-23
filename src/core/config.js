// Semua angka yang perlu dikalibrasi ada di sini, jangan hardcode di modul.
export const APP_NAME = "Exercise Repetition Counter";
export const APP_VERSION = "0.1.0";

export const CONFIG = {
  camera: {
    width: 1280,
    height: 720,
    portraitWidth: 720,
    portraitHeight: 960,
    preferWidestZoom: true,
    deviceId: null, // isi kalau mau memilih kamera tertentu (mis. bukan Continuity Camera di Mac)
  },
  pose: {
    smoothingAlpha: 0.4, // EMA: makin kecil makin halus tapi makin lambat
    angleMaxMissingFrames: 5, // tahan nilai sudut terakhir sementara saat tracking berkedip
    minVisibility: 0.5, // landmark di bawah nilai ini dianggap tidak terdeteksi
    maxRecordedFrames: 5000, // batas buffer rekaman A7 (~2,7 menit pada 30 FPS)
    modelUrl: "./models/pose_landmarker_lite.task",
    wasmBaseUrl: "./mediapipe/wasm",
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  },
  flow: {
    width: 160, // frame di-resize sebelum Farneback supaya ringan (~8.4 ms vs 35.1 ms di 320x240)
    height: 120,
    lightModeWidth: 128,
    lightModeHeight: 96,
    everyNthFrame: 2, // jalankan flow tiap N frame
    lightModeEveryNthFrame: 3,
    magnitudeThreshold: 0.3, // di bawah ini dianggap diam (kalibrasi)
    minActiveRatio: 0.015, // minimal 1.5% piksel bergerak di atas threshold untuk buang noise
    maxFlowAgeMs: 400, // batas usia FlowResult untuk validasi gabungan I3
    opencvUrl: "./opencv/opencv.js",
    workerUrl: "./opencv/flowWorker.js",
    loadTimeoutMs: 30000,
    visualizationGridStep: 10,
    farneback: {
      pyrScale: 0.5,
      levels: 2,
      winsize: 11,
      iterations: 2,
      polyN: 5,
      polySigma: 1.1,
      flags: 0,
    },
  },
  audio: {
    sampleRate: 16000,
    frameMs: 30,
    vadHangoverMs: 240, // jeda akhir ucapan sebelum finalize (responsif namun tetap tahan jeda antar kata)
    vadCalibrationFrames: 15, // ~450 ms awal untuk kalibrasi noise floor
    vadMinRms: 0.015, // batas minimum RMS agar ruangan senyap tidak memicu suara
    vadMultiplier: 2.5, // threshold adaptif = max(vadMinRms, noiseFloor * vadMultiplier)
    vadPreRollFrames: 3, // jumlah frame sebelum speech_start yang ikut dikirim ke ASR
    workerBatchFrames: 4, // gabung 4 frame (120 ms) per postMessage agar hemat transfer Worker
    maxSpeechUtteranceMs: 3500, // batas segmen bicara agar buffer Kaldi tidak membengkak oleh noise
    fuzzyMinSimilarity: 0.77, // skor minimum fuzzy match (tuning T2: tangkap "how money", tahan false positive)
    commandCooldownMs: 800, // jeda anti duplikat perintah identik beruntun
    autoPreloadOnCameraStart: false, // muat Vosk hanya saat tombol Mic atau Preload ditekan
    modelUrl: "./models/vosk-model-small-en-us-0.15.tar.gz",
    modelLoadTimeoutMs: 180000, // batas tunggu pemuatan model; lewat ini dianggap gagal (bukan menggantung)
    // Pilih mesin ASR: "auto" = Web Speech dulu lalu Vosk, "webspeech" = paksa browser, "vosk" = paksa offline
    engine: "auto",
    speechLang: "en-US", // bahasa untuk Web Speech API
    webSpeechRestartDelayMs: 700, // jeda sebelum menyalakan ulang Web Speech setelah sesi berakhir
    webSpeechMaxFailures: 3, // kegagalan layanan berturut-turut sebelum beralih ke Vosk
    voiceResumeGuardMs: 800, // tahan transkrip sekian ms setelah sistem selesai bersuara (buang gema)
  },
  // Threshold awal hanya tebakan/hasil prototipe, WAJIB dikalibrasi ulang pada B11 Tahap 2.
  exercises: {
    minRepIntervalMs: 400, // jeda minimum antar repetisi valid (anti double counting)
    useFlowValidation: true, // validasi gabungan Pose + Optical Flow (I3)
    squat: {
      upAngle: 160,
      leaveUpAngle: 150,
      downAngle: 100,
      leaveDownAngle: 120,
    },
    pushup: {
      calibFrames: 20,
      targetDepth: 0.5,
      alpha: 0.4,
      restBelow: 0.15,
      startAbove: 0.30,
      peakAbove: 0.80,
      returnBelow: 0.65,
    },
    jumpingJack: {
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
