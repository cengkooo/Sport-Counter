# Log Perubahan Proyek

Catatan kronologis perubahan kode, panduan integrasi antar-PIC (**Orang A: Vision/UI** dan **Orang B: Audio/Logic**), serta riwayat pengujian pada repositori **Exercise Repetition Counter**.

---

## Panduan Cepat & Status Integrasi Saat Ini (Branch `Audio-Logics-Branch`)

Bagian ini merangkum arsitektur terpadu setelah penyelesaian **Fase 0 sampai Fase 4** (implementasi teknis & pembersihan duplikasi; menyisakan pengujian lapangan berbasis video/mic fisik dan Mac Safari).

### 1. Arsitektur Terpadu via Event Bus (`src/core/eventBus.js`)
Seluruh modul tetap terisolasi dan berkomunikasi melalui `bus` serta kontrak bersama di [src/core/types.js](src/core/types.js) dan [src/core/config.js](src/core/config.js):
- **Vision Pose (`PoseModule` di `src/modules/pose/`)**:
  - Memancarkan `bus.emit(Events.POSE, poseResult)` tiap frame (beserta `angles` dan `features` seperti `handsToHead`, `feetApart`, `jumpingJackProgress`, `noseY`, `shoulderWidth`), mendukung sumber kamera maupun file video lokal (`I4`), serta mendeteksi kamera terputus di tengah sesi (`I5`).
  - Aset MediaPipe disimpan lokal di [public/models/pose_landmarker_lite.task](public/models/pose_landmarker_lite.task), [public/mediapipe/wasm/](public/mediapipe/wasm/), dan [src/modules/pose/vendor/](src/modules/pose/vendor/).
- **Optical Flow (`FlowModule` di `src/modules/flow/` & `public/opencv/flowWorker.js`)**:
  - Memuat OpenCV.js lokal ([public/opencv/opencv.js](public/opencv/opencv.js)) di dalam Web Worker klasik ([public/opencv/flowWorker.js](public/opencv/flowWorker.js)), memproses frame kecil (`160x120` atau `128x96` pada Mode Ringan) tiap `everyNthFrame` (`2` atau `3`) dengan `Transferable` `ArrayBuffer` dan guard backpressure `workerBusy`, menghitung `cv.calcOpticalFlowFarneback`, menyaring noise, menggambar visualisasi panah ter-batch ke `#flow-overlay`, serta memancarkan `Events.FLOW`.
- **Audio & Voice (`AudioModule` di `src/modules/audio/`)**:
  - Memancarkan `bus.emit(Events.COMMAND, { command, transcript, ts })` untuk `9` perintah: `start`, `pause`, `stop`, `resume`, `reset`, `howMany`, `switchSquat`, `switchPushup`, `switchJumpingJack`, serta menangani mikrofon terputus (`I5`).
- **Logika Sesi & Penghitung (`src/logic/`)**:
  - [src/logic/sessionBridge.js](src/logic/sessionBridge.js) mendengarkan `Events.POSE`, `Events.FLOW`, dan `Events.COMMAND`, lalu meneruskannya ke `SessionManager`.
  - [src/logic/flowValidator.js](src/logic/flowValidator.js) (`I3`) memvalidasi kecocokan arah `FlowResult` terhadap transisi fase `RepCounter` dengan fallback aman ke Pose saat `flowResult.valid === false`.
  - `SessionManager` memancarkan `Events.SESSION` (`{ exercise, status, reps, phase, lastCommand, calibrating, calibrationProgress, notice }`) dan `Events.REP` (`{ exercise, count, ts }`).
- **Tampilan UI (`src/ui/` & `index.html`)**:
  - Terdiri dari [src/ui/poseStageView.js](src/ui/poseStageView.js) (termasuk kontrol upload video lokal `I4`, evaluator `P vs G` untuk `T3`, toggle visualisasi Flow, validasi `I3`, dan Mode Ringan), [src/ui/statusPanelView.js](src/ui/statusPanelView.js), [src/ui/audioDebugView.js](src/ui/audioDebugView.js), [src/ui/videoUploadHelper.js](src/ui/videoUploadHelper.js), dan [src/ui/styles.css](src/ui/styles.css) yang dirangkai di [src/main.js](src/main.js).
- **Area yang masih menunggu pengujian fisik/perangkat nyata**:
  - Perekaman video uji nyata (`0.5`), kalibrasi threshold `CONFIG.exercises` dari JSON nyata (`B11` Tahap 2), uji suara manusia live (`T2`), uji akurasi upload video `T3`, serta uji lintas browser di Mac Chrome + Safari (`T1`, `T4`, `T5`).

### 2. Cara Menjalankan & Menguji Secara Lokal
```bash
npm install
npm test        # menjalankan 13 file unit test Vitest (64 test)
npm run dev     # menjalankan aplikasi Vite terpadu (kamera/video + Pose + Flow + Audio + UI)
npm run build   # memeriksa build produksi ke dist/
```
- **Status model suara Vosk**: arsip resmi [public/models/vosk-model-small-en-us-0.15.tar.gz](public/models/vosk-model-small-en-us-0.15.tar.gz) (`41,160,787` byte) sudah disiapkan secara lokal untuk pengujian browser dan di-ignore Git agar ukuran repositori tetap ringan. Model tidak lagi dipra-muat otomatis saat kamera menyala (`autoPreloadOnCameraStart: false`), dan bisa dimuat/dilepas lewat tombol **Aktifkan Mic & Vosk**, **Preload Model**, serta **Lepas Model (~300 MB)**.

---

## 2026-12-10

### Optimasi Performa, OpenCV Web Worker, & Perbaikan Loop `Module.then`
Menyelesaikan seluruh fase pada [PLAN_OPTIMASI.md](PLAN_OPTIMASI.md) dan perbaikan status Flow:
- **Code-splitting & penghapusan auto-preload Vosk**:
  - Mengubah impor `"vosk-browser"` di [src/modules/audio/voskEngine.js](src/modules/audio/voskEngine.js) menjadi dynamic `import("vosk-browser")` dan menyetel `CONFIG.audio.autoPreloadOnCameraStart = false` di [src/core/config.js](src/core/config.js) serta [src/main.js](src/main.js).
  - Ukuran entry chunk JS produksi (`dist/assets/index-CmaI44jF.js`) turun dari `5,983.73 kB` menjadi `203.63 kB` (`64.06 kB` gzip) dengan chunk `vosk-D2y_xhFm.js` (`5,785.88 kB`) terpisah.
- **OpenCV.js Web Worker & perbaikan infinite `Module.then` loop**:
  - Menambahkan Web Worker klasik same-origin [public/opencv/flowWorker.js](public/opencv/flowWorker.js) dan memperbarui [src/modules/flow/flowModule.js](src/modules/flow/flowModule.js) untuk transfer buffer `160x120` (`Transferable` `ArrayBuffer`) + guard `workerBusy`, serta fallback ke main thread untuk test Node.
  - Mengatasi bug loop mikrotask `PromiseResolveThenableJob` yang dipicu oleh metode `Module.then` pada OpenCV 4.10.0 di [public/opencv/flowWorker.js](public/opencv/flowWorker.js) dan [src/modules/flow/opencvLoader.js](src/modules/flow/opencvLoader.js).
- **Optimasi canvas, DOM, & label status UI**:
  - Mengoptimalkan `summarizeOpticalFlow` (mengganti `Math.hypot` dengan kuadrat jarak) dan mem-batch panah `drawFlowOverlay` menjadi 1 draw call di [src/modules/flow/flowAnalyzer.js](src/modules/flow/flowAnalyzer.js).
  - Menambahkan cache pembaruan DOM pada [src/ui/poseStageView.js](src/ui/poseStageView.js) dan [src/ui/audioDebugView.js](src/ui/audioDebugView.js), mengganti `rmsBar` ke `transform: scaleX(...)` di [src/ui/styles.css](src/ui/styles.css), membatasi `maxRecordedFrames: 5000` di [src/modules/pose/poseModule.js](src/modules/pose/poseModule.js), melaporkan delegate `GPU`/`CPU` dari [src/modules/pose/poseLandmarker.js](src/modules/pose/poseLandmarker.js), serta mengubah badge error Flow menjadi `Flow: Off (Mode Pose)` dengan tooltip alasan error.
- **Verifikasi**: `npm test` (`13` file, `64` test) lulus, `npm run build` sukses, dan uji live Chrome headless pada `vite preview` menunjukkan kamera + Pose GPU (`36 FPS`) serta `flowWorker.js` (`Flow: none (0.00)`) aktif tanpa timeout.

### Implementasi Fase 4: Optical Flow, Validasi Gabungan `I3`, Mode Upload Video `I4`, Error Handling `I5`, & Pembersihan Repo
Menyelesaikan seluruh implementasi teknis Fase 4 pada proyek Vite terpadu `src/`:
- **Optical Flow (`A8`-`A12`, `src/modules/flow/`)**:
  - Menempatkan OpenCV.js 4.10.0 same-origin di [public/opencv/opencv.js](public/opencv/opencv.js) (`10,378,211` byte).
  - Menambahkan [src/modules/flow/opencvLoader.js](src/modules/flow/opencvLoader.js) (`loadOpenCv` lazy + deduplikasi + timeout), [src/modules/flow/flowAnalyzer.js](src/modules/flow/flowAnalyzer.js) (`summarizeOpticalFlow`, `classifyFlowDirection` untuk `up`/`down`/`out`/`in`/`none`, `drawFlowOverlay`), [src/modules/flow/flowModule.js](src/modules/flow/flowModule.js) (proses tiap `everyNthFrame` dengan `try/finally` memanggil `mat.delete()` pada seluruh `cv.Mat`), dan [src/modules/flow/index.js](src/modules/flow/index.js).
- **Loop Terpadu `I1` & Validasi Gabungan `I3`**:
  - Menambahkan [src/logic/flowValidator.js](src/logic/flowValidator.js) (`validateTransitionWithFlow`) dan menghubungkannya ke [src/logic/index.js](src/logic/index.js) serta [src/logic/sessionManager.js](src/logic/sessionManager.js) (dengan fallback otomatis saat `flowResult.valid === false` atau kedaluwarsa, serta toggle runtime via UI).
  - Menyatukan eksekusi `flowModule.processFrame()` sebelum `PoseLandmarker` dalam loop `poseModule.js` (`onBeforePose`) serta menyinkronkan `Events.FLOW` dan `Events.POSE` pada simulasi rep di [src/main.js](src/main.js).
- **Mode Upload Video `I4` & Error Handling Terpadu `I5`**:
  - Menambahkan [src/ui/videoUploadHelper.js](src/ui/videoUploadHelper.js) (validasi allow-list MIME/ekstensi, sanitasi nama berkas, kalkulator metrik `P vs G` / MAE / Akurasi untuk `T3`), kontrol video lokal (`#video-bar`, `#flow-overlay`, toggle visualisasi/validasi/mode ringan) di [index.html](index.html), [src/ui/poseStageView.js](src/ui/poseStageView.js), dan [src/ui/styles.css](src/ui/styles.css) dengan manajemen `URL.createObjectURL`/`revokeObjectURL`.
  - Menambahkan deteksi kamera dan mikrofon terputus di tengah sesi (`track.onended`) pada [src/modules/pose/camera.js](src/modules/pose/camera.js) dan [src/modules/audio/micStream.js](src/modules/audio/micStream.js), serta guard error per-frame dan video codec di [src/modules/pose/poseModule.js](src/modules/pose/poseModule.js) dan [src/modules/audio/audioModule.js](src/modules/audio/audioModule.js).
- **Pembersihan Duplikasi & Pengujian**:
  - Menghapus folder duplikat `exercise-counter/` dan membersihkan aturan sementara di [.gitignore](.gitignore).
  - Menambahkan [tests/flowModule.test.js](tests/flowModule.test.js) (`6` test) dan [tests/fase4Integration.test.js](tests/fase4Integration.test.js) (`5` test); total seluruh test Vitest menjadi `13` file (`61` test).

### Optimasi & Penyiapan Model Vosk Lokal untuk Browser
Menyiapkan model pengenalan suara lokal dan mengoptimalkan memori serta latensi Vosk di browser:
- **Aset model lokal**: mengemas model resmi `vosk-model-small-en-us-0.15.tar.gz` (`41,160,787` byte) ke [public/models/vosk-model-small-en-us-0.15.tar.gz](public/models/vosk-model-small-en-us-0.15.tar.gz) sambil tetap meng-ignore file tersebut di [.gitignore](.gitignore).
- **Kanonisasi URL & cache `IDBFS`**: menambahkan `resolveModelUrl()` pada engine Vosk agar URL model konsisten saat disimpan/dimuat ulang dari cache `IDBFS` browser, disertai metode `preload()` dan `dispose()`.
- **Batching & cutoff audio ([src/core/config.js](src/core/config.js), [src/modules/audio/audioModule.js](src/modules/audio/audioModule.js))**:
  - Mengubah `vadHangoverMs` dari `300` menjadi `240` ms, menambahkan `workerBatchFrames: 4` untuk mengirim frame terbatch ke worker, dan menambahkan `maxSpeechUtteranceMs: 3500` untuk memutus segmen ucapan yang terlalu panjang.
- **Koordinasi preload, timer & lifecycle UI ([src/ui/audioDebugView.js](src/ui/audioDebugView.js), [index.html](index.html), [src/main.js](src/main.js))**:
  - Menjadwalkan preload Vosk setelah kamera aktif, menambahkan tombol **Preload Model** dan **Lepas Model (~300 MB)**, menampilkan timer muat live serta metrik `loadTimeMs`, serta melepas worker secara otomatis saat event `pagehide`.
- **Pengujian**: menambahkan `tests/audioModule.test.js` (`7` unit test) sehingga total pengujian mencapai `11` file (`50` test).

### Integrasi Fase 3: Penyatuan UI, Kontrol Kamera & Panel Audio (`I2`, `U1`, `U2`)
Menyatukan seluruh tampilan web di bawah Vite `src/` dan menghubungkan pose + audio + sesi:
- **Modul UI (`src/ui/`)**: membuat [src/ui/styles.css](src/ui/styles.css), [src/ui/poseStageView.js](src/ui/poseStageView.js) (stage video, canvas overlay skeleton, pemilih gerakan), [src/ui/statusPanelView.js](src/ui/statusPanelView.js) (repetisi, fase, progres kalibrasi, kontrol tombol), dan [src/ui/audioDebugView.js](src/ui/audioDebugView.js) (status mic, level RMS/ZCR, simulasi transkrip, status Vosk).
- **Wiring utama ([index.html](index.html), [src/main.js](src/main.js), [README.md](README.md))**: menghubungkan `PoseModule`, `AudioModule`, `SessionManager`, `sessionBridge.js`, dan seluruh view UI via `bus`, serta memperbarui dokumentasi pemakaian di [README.md](README.md).

### Integrasi Fase 2: Pemisahan `PAUSE`/`STOP`, Kalibrasi Push-up Depan & Counter Terpadu
Menyesuaikan aturan perintah suara dan logika repetisi hasil kesepakatan desain:
- **9 perintah suara (`PAUSE` vs `STOP`)**: memisahkan `Command.PAUSE` (`"pause"`, `"hold"`, `"wait"` -> `PAUSED`, menjaga jumlah repetisi dan dapat dilanjutkan lewat `start` atau `resume`) dari `Command.STOP` (`"stop"`, `"stop counting"` -> berhenti total ke `IDLE` dan mereset repetisi). `Command.RESET` dan tiga perintah `SWITCH_*` tetap berdiri sendiri.
- **Counter & Hysteresis 4-titik ([src/logic/](src/logic/))**: memperbarui `RepCounter` dengan hysteresis 4-titik dan guard `incomplete`; `PushupCounter` beralih ke kamera depan menggunakan penurunan `noseY` terhadap `shoulderWidth` dan kalibrasi `20` frame (`calibFrames: 20`); `JumpingJackCounter` menggabungkan bukaan kaki (`feetApart`) dan tinggi tangan (`handsToHead`) ke `jumpingJackProgress`.
- **Session & Benchmark Audio**: memperbarui `SessionManager` (`calibrating`, `calibrationProgress`, `notice`), benchmark `tests/voiceBenchmark.test.js`, dan [docs/T2_AUDIO_EVALUATION.md](docs/T2_AUDIO_EVALUATION.md) dengan skor otomatis `90/90` (`9` perintah x `10` ucapan).

### Integrasi Fase 1: Implementasi `PoseModule` & Ekstraksi Fitur Geometri (`A1`-`A7`)
Memindahkan serta merapikan modul vision pose dari prototipe rekan tim ke arsitektur Event Bus:
- **Modul Pose (`src/modules/pose/`)**: menambahkan `geometry.js`, `smoothing.js`, `camera.js`, `poseLandmarker.js`, `poseModule.js`, dan `index.js` untuk menjalankan MediaPipe Pose Landmarker secara lokal dan memancarkan `Events.POSE` dengan sudut sendi (`kneeL`, `kneeR`, dll.) serta fitur ternormalisasi (`handsToHead`, `feetApart`, `jumpingJackProgress`, `noseY`, `shoulderWidth`).
- **Pengujian**: menambahkan `tests/poseGeometry.test.js` (`8` test) untuk memvalidasi perhitungan sudut dan fitur pose.

### Integrasi Fase 0 & Dokumen Analisis Integrasi
Menyusun analisis perbandingan kode dan rencana penggabungan bertahap sebelum memodifikasi modul inti:
- **Dokumen analisis & rencana**: menyusun [INTEGRASI.md](INTEGRASI.md) dan [PLAN_INTEGRASI.md](PLAN_INTEGRASI.md) (memilih integrasi bertahap berbasis Event Bus, serta mendokumentasikan alasan perbedaan prototipe `exercise-counter/` vs aplikasi Vite `src/`).
- **Penyiapan aset & kontrak**: menyalin model dan runtime MediaPipe ke [public/models/pose_landmarker_lite.task](public/models/pose_landmarker_lite.task), [public/mediapipe/wasm/](public/mediapipe/wasm/), dan `src/modules/pose/vendor/`; memperluas [src/core/types.js](src/core/types.js) dan [src/core/config.js](src/core/config.js) serta memperbarui [.gitignore](.gitignore).

### Pembaruan Modul Pose & Mode Olahraga oleh Rekan Tim (`lucyber99`)
Rekan tim (`Orang A`) mendorong tiga commit ke branch `main` (`e10bc65`, `32f6756`, `fb5cf0a`) yang membangun prototipe aplikasi web deteksi pose dan penghitung repetisi mandiri di folder `exercise-counter/` (terpisah dari root proyek Vite `src/`).

- **Setup MediaPipe Pose & Kamera (`e10bc65`)**:
  - Menambahkan halaman dan skrip utama [exercise-counter/index.html](exercise-counter/index.html) serta [exercise-counter/js/main.js](exercise-counter/js/main.js) untuk mengakses kamera (`640x480`), menjalankan MediaPipe `PoseLandmarker` (`runningMode: "VIDEO"`, `numPoses: 1`, delegate `GPU` dengan *fallback* `CPU`), menggambar kerangka landmark ke `<canvas>`, menghitung FPS, dan menampilkan panel debugging sudut sendi (siku kiri/kanan dan lutut kiri/kanan).
  - Menambahkan fungsi geometri sudut sendi di [exercise-counter/js/geometry.js](exercise-counter/js/geometry.js) (`LM`, `angleDeg`, `jointAngle` dengan konversi koordinat ke piksel dan batas `minVis = 0.5`) serta penghalus *Exponential Moving Average* di [exercise-counter/js/smoothing.js](exercise-counter/js/smoothing.js) (`Smoother`, default `alpha = 0.3`, `maxMissing = 5`).
  - Menyertakan aset lokal MediaPipe agar berjalan offline pada `exercise-counter/models/pose_landmarker_lite.task` dan `exercise-counter/vendor/` (`vision_bundle.mjs` serta berkas WASM).
  - Menambahkan berkas placeholder `exercise-counter/css/style.css`, `exercise-counter/js/draw.js`, dan `exercise-counter/js/pose.js`.

- **Pembaruan `.gitignore` (`32f6756`)**:
  - Menambahkan `exercise-counter/models` dan `exercise-counter/vendor` ke [.gitignore](.gitignore). Karena berkas di kedua folder tersebut sudah terlanjur masuk pada commit `e10bc65`, berkasnya masih tercatat di riwayat Git sampai dilepas dari indeks (`git rm --cached`).

- **Penambahan 2 Mode Olahraga & Pengelola Sesi (`fb5cf0a`)**:
  - Menambahkan penghitung Squat berbasis sudut lutut di [exercise-counter/js/counter.js](exercise-counter/js/counter.js) (`SQUAT_THRESHOLDS`, `Phase`, `SquatCounter`) dengan 4 fase (`STANDING`, `DOWN`, `BOTTOM`, `UP`), hysteresis dua threshold, dan deteksi repetisi tidak penuh (`event: "INCOMPLETE"`).
  - Menambahkan penghitung siklus umum berbasis progres `0..1` di [exercise-counter/js/cycle.js](exercise-counter/js/cycle.js) (`CYCLE_CONFIG`, `CyclePhase`, `CycleCounter`) dengan fase `REST`, `OUT`, `PEAK`, `BACK`.
  - Menambahkan definisi tiga gerakan di [exercise-counter/js/exercises.js](exercise-counter/js/exercises.js) (`EXERCISE_FACTORIES`):
    - **Squat** (`createSquat`): memakai rata-rata sudut lutut kiri/kanan lewat `SquatCounter`.
    - **Push-up** (`createPushUp`, `PUSHUP_CONFIG`): mengukur turunnya hidung relatif terhadap lebar bahu setelah kalibrasi posisi atas selama 20 frame (`calibFrames: 20`, `targetDepth: 0.5`) lewat `CycleCounter`.
    - **Jumping Jack** (`createJumpingJack`, `JJ_CONFIG`, `jumpingJackProgress`): menggabungkan rasio bukaan kaki terhadap lebar bahu (`legLo: 0.7`, `legHi: 1.8`) dan tinggi pergelangan tangan terhadap panjang torso (`armLo: -0.7`, `armHi: 0.6`) lewat `CycleCounter`.
  - Menambahkan manajemen status sesi di [exercise-counter/js/session.js](exercise-counter/js/session.js) (`State`: `SELECT`, `READY`, `RUNNING`, `PAUSED`; `Session.can()`, `Session.dispatch()`).
  - Memperbarui [exercise-counter/index.html](exercise-counter/index.html) dan [exercise-counter/js/main.js](exercise-counter/js/main.js) dengan tombol pilih olahraga, tombol kontrol sesi (`Mulai`, `Pause`, `Lanjut`, `Reset`, `Berhenti`), tampilan repetisi/fase/metrik, serta pintu perintah `window.command(cmd, arg)` untuk tombol UI dan integrasi perintah suara nanti.

- **Status Integrasi (`exercise-counter/` vs `src/`)**:
  - Direktori `src/modules/pose/`, `src/modules/flow/`, dan `src/ui/` pada proyek Vite utama masih kosong (`.gitkeep`), karena implementasi Orang A saat ini berjalan mandiri di `exercise-counter/`.
  - Untuk integrasi penuh (`I1` dan `I2`), perlu disepakati apakah pipeline `PoseLandmarker` + `geometry.js` + `smoothing.js` di `exercise-counter/` dipindahkan ke `src/modules/pose/` agar memancarkan `Events.POSE` ke `bus`, atau `AudioModule` di `src/modules/audio/` dihubungkan ke `window.command` pada `exercise-counter/`.

---

## 2026-12-04

### Daftar Todo Belum Terchecklist di [todolistaudio.md](todolistaudio.md) & Alasannya
- **`B11` Tahap 2 (Replay data JSON nyata dari `A7` & kalibrasi `CONFIG.exercises`)**:
  - **Alasan belum terchecklist**: bergantung pada job **`A7`** (export log sudut JSON dari `PoseModule`) milik Orang A. Direktori `src/modules/pose/` saat ini masih kosong (hanya `.gitkeep`), sehingga data sudut nyata dari video/webcam belum tersedia untuk kalibrasi. Tahap 1 (`B11`: uji sinyal sinus sintetis, *jitter*, dan replay contoh JSON) sudah selesai dan lulus di [tests/repCounter.test.js](tests/repCounter.test.js).
- **`T2` (Pengujian akurasi voice command: uji suara live di browser, tenang vs berisik)**:
  - **Alasan belum terchecklist penuh**: benchmark otomatis 8 perintah x 10 variasi transkrip, simulasi gerbang VAD tenang/berisik, serta tuning grammar/*fuzzy match* sudah selesai ([tests/voiceBenchmark.test.js](tests/voiceBenchmark.test.js) dan [docs/T2_AUDIO_EVALUATION.md](docs/T2_AUDIO_EVALUATION.md)), tetapi bagian uji suara manusia secara langsung di browser belum bisa dijalankan karena belum ada rekaman suara live dan arsip model `vosk-model-small-en-us-0.15.tar.gz` di `public/models/`.
- **`B13` (Fase Tambahan: Folder Suara Kustom & Pemilih Suara di Web)**:
  - **Alasan belum terchecklist**: merupakan fitur tambahan di luar lingkup inti [track.md](track.md) yang baru dicatat ke [todolistaudio.md](todolistaudio.md) dan belum masuk tahap implementasi.
- **`P3` (Fase Opsional: Pyodide `logic/*.py` & `dsp.py`)**:
  - **Alasan belum terchecklist**: bersifat opsional dan bergantung pada keputusan `0.1`, spike `P1`, serta selesainya bridge Web Worker `P2`. Hingga saat ini belum ada keputusan memakai Pyodide maupun implementasi `P1`/`P2`.

### Implementasi Fase 4: Benchmark & Tuning Audio (`T2` Tahap Otomatis)
- **Tuning Grammar & Fuzzy Matching**:
  - Menyetel `CONFIG.audio.fuzzyMinSimilarity` menjadi `0.77` pada [src/core/config.js](src/core/config.js) untuk menangkap variasi pengenalan seperti `"how money"`.
  - Memperbarui [src/modules/audio/commandMatcher.js](src/modules/audio/commandMatcher.js): menghapus alias `"clear"` yang memicu false positive `"clean" -> reset`, membatasi kandidat fuzzy minimal 5 karakter, menambah frasa `"reset count"` / `"reset reps"` agar tidak tertukar dengan `"count"`, serta melengkapi variasi `"switch pushups"` / `"switch to push ups"`.
- **Suite Benchmark & Laporan Evaluasi `T2`**:
  - Menambahkan [tests/voiceBenchmark.test.js](tests/voiceBenchmark.test.js) (matriks 8 perintah x 10 variasi ucapan = 80 kasus, 20 *distractor* non-perintah, dan simulasi gerbang VAD tenang vs berisik).
  - Menambahkan [docs/T2_AUDIO_EVALUATION.md](docs/T2_AUDIO_EVALUATION.md) berisi hasil benchmark otomatis, catatan tuning, dan tabel template uji suara manusia langsung di browser (tenang vs berisik).
  - Verifikasi `npm test` (`vitest run`): 10 file test (40 test) lulus; `npm run build` (`vite build`) berhasil membangun ke `dist/`.

### Implementasi Fase 3: Integrasi Event Bus (`I2`)
- **Bridge & Orkestrasi Event Bus**:
  - Menambahkan [src/logic/sessionBridge.js](src/logic/sessionBridge.js) (`wireSessionBus`) dan mengekspornya melalui [src/logic/index.js](src/logic/index.js) untuk menghubungkan `Events.COMMAND`, `Events.POSE`, dan `Events.FLOW` (persiapan koordinasi `I3`) ke `SessionManager` melalui `bus`.
- **Integrasi Aplikasi & Panel Status Web**:
  - Memperbarui [src/main.js](src/main.js) dan [index.html](index.html) agar `AudioModule` dan `SessionManager` terhubung *end-to-end* lewat `bus`, lengkap dengan panel status sementara (`exercise`, `status`, `reps`, `phase`, `lastCommand`) serta tombol **Simulasi 1 Rep (Pose)** untuk menguji alur event sebelum `PoseModule` (`A7`) dan `U2` tersedia.
- **Pengujian & Verifikasi**:
  - Menambahkan tes integrasi [tests/integrationAudioSession.test.js](tests/integrationAudioSession.test.js) yang memverifikasi alur penuh `AudioModule` -> `Events.COMMAND` -> `wireSessionBus` -> `SessionManager` -> `Events.SESSION` / `Events.REP` untuk seluruh 8 perintah suara.
  - Verifikasi `npm test` (`vitest run`): 9 file test (37 test) lulus; `npm run build` (`vite build`) berhasil.

### Implementasi Fase 2: State Machine Repetisi & Session (`B7` sampai `B12`, Commit `09def13`)
- **Konfigurasi ([src/core/config.js](src/core/config.js))**:
  - Menambahkan `CONFIG.exercises.minRepIntervalMs` (`400` ms) sebagai guard jeda minimum antar repetisi valid.
- **Base Class & Aturan Olahraga (`B7` sampai `B10`)**:
  - Menambahkan [src/logic/repCounter.js](src/logic/repCounter.js) (`RepCounter`, `pickValidAverage`, `DEFAULT_PHASES`) dengan state machine 4 fase, *hysteresis* dua threshold, guard anti hitung ganda (`minRepIntervalMs`), penanganan frame tidak valid, serta hook `canTransition` untuk integrasi validasi flow (`I3`).
  - Menambahkan [src/logic/squatCounter.js](src/logic/squatCounter.js) (`SquatCounter`), [src/logic/pushupCounter.js](src/logic/pushupCounter.js) (`PushupCounter`), [src/logic/jumpingJackCounter.js](src/logic/jumpingJackCounter.js) (`JumpingJackCounter`), dan [src/logic/index.js](src/logic/index.js) (`createExerciseCounter`).
- **SessionManager & Audio Feedback (`B12`)**:
  - Menambahkan [src/logic/audioFeedback.js](src/logic/audioFeedback.js) (`createAudioFeedback`) untuk bunyi beep via Web Audio API oscillator dan pengumuman respon perintah via `speechSynthesis`.
  - Menambahkan [src/logic/sessionManager.js](src/logic/sessionManager.js) (`createSessionManager`) untuk mengelola `SessionState` (`IDLE`, `ACTIVE`, `PAUSED`) terhadap seluruh 8 `Command`, memancarkan `Events.SESSION` dan `Events.REP` ke `bus`, serta memicu beep/TTS.
- **Pengujian & Verifikasi (`B11`)**:
  - Menambahkan [tests/repCounter.test.js](tests/repCounter.test.js) (sinyal sinus sintetis, kasus *jitter* di sekitar threshold, validasi sisi tunggal, hook `canTransition`, dan replay contoh log JSON format `PoseResult`) serta [tests/sessionManager.test.js](tests/sessionManager.test.js).
  - Verifikasi `npm test` (`vitest run`): 8 file test (36 test) lulus; `npm run build` (`vite build`) berhasil.

### Dokumentasi & Perencanaan Kerja (`todolistaudio.md`, `LOG.md`, Commit `be978fe`)
- Menambahkan bagian **Expected Output** (kode dan tampilan/perilaku di web) di bawah setiap fase pada [todolistaudio.md](todolistaudio.md).
- Memperbarui status job `B1`–`B10`, `B12`, dan `I2` pada [todolistaudio.md](todolistaudio.md), serta menambahkan job tambahan `B13` (*Folder Suara Kustom & Pemilih Suara di Web*).
- Membuat berkas `LOG.md` di root repositori.

### Implementasi Fase 1: Audio & Voice (`B1` sampai `B6`, Commit `70d0f5c`)
- **Dependensi & Konfigurasi**:
  - Menambahkan paket `vosk-browser` (`^0.0.8`) pada [package.json](package.json) dan [package-lock.json](package-lock.json).
  - Menambahkan parameter audio, VAD, *pre-roll*, *fuzzy matching*, cooldown perintah, dan `modelUrl` di [src/core/config.js](src/core/config.js).
- **Pipeline Mikrofon & AudioWorklet (`B1`)**:
  - Menambahkan [src/modules/audio/pcmWorklet.js](src/modules/audio/pcmWorklet.js) dan [src/modules/audio/micStream.js](src/modules/audio/micStream.js) (`AudioContext` 16 kHz, *user gesture* `resume()`, *linear resampling*, framing 30 ms / 480 sampel, serta error handling mic).
- **Ekstraksi Fitur DSP & VAD (`B2`, `B3`)**:
  - Menambahkan [src/modules/audio/dsp.js](src/modules/audio/dsp.js) (`computeRms`, `computeZcr`, `extractAudioFeatures`, `resampleLinear`).
  - Menambahkan [src/modules/audio/vad.js](src/modules/audio/vad.js) (`createVad`) dengan kalibrasi *noise floor* awal dan *hangover* 300 ms.
- **Engine Vosk, Command Matcher, & AudioModule (`B4`, `B5`, `B6`)**:
  - Menambahkan [src/modules/audio/voskEngine.js](src/modules/audio/voskEngine.js), [src/modules/audio/README.md](src/modules/audio/README.md), [src/modules/audio/commandMatcher.js](src/modules/audio/commandMatcher.js), dan [src/modules/audio/audioModule.js](src/modules/audio/audioModule.js).
- **Halaman Uji Web & Pengujian**:
  - Menambahkan kontrol uji audio pada [index.html](index.html) dan [src/main.js](src/main.js).
  - Menambahkan unit test [tests/dsp.test.js](tests/dsp.test.js), [tests/vad.test.js](tests/vad.test.js), [tests/commandMatcher.test.js](tests/commandMatcher.test.js), dan [tests/audioModule.test.js](tests/audioModule.test.js) (6 file test, 26 test lulus; `vite build` berhasil).

---

## 2026-12-03

### Scaffold Proyek & Modul Core (Commit `37c9708`)
- Menyiapkan proyek Vite + Vitest ([package.json](package.json), [vite.config.js](vite.config.js), [index.html](index.html), [src/main.js](src/main.js)) dan workflow deploy GitHub Pages ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)).
- Membuat kontrak data bersama dan konfigurasi awal di [src/core/types.js](src/core/types.js), [src/core/config.js](src/core/config.js), dan [src/core/eventBus.js](src/core/eventBus.js).
- Menyiapkan kerangka direktori `src/modules/{pose,flow,audio}`, `src/logic`, `src/ui`, `public/models`, serta `data/ground_truth.csv` dan `data/videos/`.
- Menambahkan unit test dasar [tests/types.test.js](tests/types.test.js) dan [tests/eventBus.test.js](tests/eventBus.test.js).

---

## 2026-11-24

### Inisialisasi Repositori (Commit `01f6616`)
- Commit awal repositori (`Initial commit`).
