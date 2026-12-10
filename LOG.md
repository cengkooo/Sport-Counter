# Log Perubahan Proyek

Catatan kronologis perubahan kode, panduan integrasi antar-PIC (**Orang A: Vision/UI** dan **Orang B: Audio/Logic**), serta riwayat pengujian pada repositori **Exercise Repetition Counter**.

---

## Panduan Cepat untuk Rekan Tim (Orang A / Vision & UI)

Bagian ini merangkum hal yang perlu diketahui Orang A saat menyambungkan modul **Pose**, **Optical Flow**, dan **UI** dengan pekerjaan Orang B di branch `Audio-Logics-Branch`.

### 1. Cara Menyambungkan Modul Orang A via Event Bus (`src/core/eventBus.js`)
Orang A tidak perlu mengimpor modul `src/logic/` atau `src/modules/audio/` secara langsung. Cukup pakai `bus` dan enum `Events` dari `src/core/types.js`:
- **Dari `PoseModule` (`A7` / `I1`)**:
  - Pancarkan `bus.emit(Events.POSE, poseResult)` di setiap frame sesuai tipe `PoseResult` pada [src/core/types.js](src/core/types.js).
  - `wireSessionBus` di [src/logic/sessionBridge.js](src/logic/sessionBridge.js) sudah mendengarkan `Events.POSE` dan otomatis meneruskannya ke `SessionManager` saat status sesi `ACTIVE`.
  - **Penting untuk `B11` Tahap 2**: saat `A7` (export log sudut JSON) sudah jadi, format array `[PoseResult, ...]` sudah bisa langsung diputar ulang ke `SquatCounter`, `PushupCounter`, dan `JumpingJackCounter` untuk mengkalibrasi threshold awal di [src/core/config.js](src/core/config.js).
- **Dari `FlowModule` (`A12` / `I1`)**:
  - Pancarkan `bus.emit(Events.FLOW, flowResult)`. Nilai terbaru sudah disimpan oleh `wireSessionBus` (`getLatestFlow()`) dan `RepCounter` sudah memiliki hook `canTransition(fromPhase, toPhase, poseResult, flowResult)` untuk tahap validasi gabungan **`I3` (Bareng)**.
- **Untuk Panel Status `U2` (`src/ui/`)**:
  - Dengarkan `bus.on(Events.SESSION, (state) => ...)` untuk menerima `{ exercise, status, reps, phase, lastCommand }`.
  - Dengarkan `bus.on(Events.REP, ({ exercise, count, ts }) => ...)` untuk animasi/notifikasi tiap repetisi baru.
  - Dengarkan `bus.on(Events.COMMAND, ({ command, transcript, ts }) => ...)` jika UI ingin menampilkan transkrip perintah suara terakhir.

### 2. Audit Batas Pekerjaan terhadap `track.md` (Orang A vs Orang B)
- **Area Orang A yang tetap bersih**: direktori `src/modules/pose/`, `src/modules/flow/`, dan `src/ui/` tidak disentuh sama sekali (masih `.gitkeep`).
- **Kontrak bersama tetap utuh**: [src/core/types.js](src/core/types.js) tidak diubah; [src/core/config.js](src/core/config.js) hanya ditambah field di bawah `CONFIG.audio` dan `CONFIG.exercises.minRepIntervalMs` tanpa mengubah parameter `camera`, `pose`, maupun `flow`.
- **Catatan irisan di `index.html` & `src/main.js` (terkait `U2` milik Orang A)**:
  - Di [index.html](index.html) dan [src/main.js](src/main.js), Orang B membuat **panel status sementara** (`Status Sesi Olahraga` + `Uji Audio & Voice`) agar pipeline suara dan state machine bisa langsung dites di browser sebelum `U1`/`U2` selesai.
  - Karena job **`U2` (Panel Status)** adalah milik **Orang A**, saat Orang A mengerjakan `src/ui/` (`U1`, `U2`) dan `I1`, tampilan panel sementara di [index.html](index.html) dan [src/main.js](src/main.js) dapat langsung diganti atau dipindahkan ke `src/ui/` milik Orang A. Cukup pertahankan pemanggilan `createAudioModule`, `createSessionManager`, dan `wireSessionBus` di `src/main.js`.

### 3. Cara Menjalankan & Menguji Secara Lokal
```bash
npm install
npm test        # menjalankan 10 file unit test Vitest (40 test)
npm run dev     # membuka halaman uji di localhost (izin mic/kamera aktif)
npm run build   # memeriksa build produksi ke dist/
```
- **Catatan model suara Vosk**: untuk mengetes tombol **Aktifkan Mikrofon & Vosk** secara langsung, letakkan arsip `vosk-model-small-en-us-0.15.tar.gz` ke `public/models/` (lihat catatan di [src/modules/audio/README.md](src/modules/audio/README.md)). Tanpa file model tersebut, tombol **Uji Mic + VAD Saja**, **Uji Matcher**, dan **Simulasi 1 Rep (Pose)** tetap bisa langsung dipakai.

---

## 2026-12-10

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
