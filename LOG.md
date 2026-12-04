# Log Perubahan Proyek

Catatan kronologis perubahan kode, penambahan fitur, konfigurasi, dan dokumentasi pada repositori **Exercise Repetition Counter**.

---

## 2026-12-04

### Implementasi Fase 3: Integrasi Event Bus (`I2`)
- **Bridge & Orkestrasi Event Bus**:
  - Menambahkan [src/logic/sessionBridge.js](src/logic/sessionBridge.js) (`wireSessionBus`) dan mengekspornya melalui [src/logic/index.js](src/logic/index.js) untuk menghubungkan `Events.COMMAND`, `Events.POSE`, dan `Events.FLOW` (persiapan koordinasi `I3`) ke `SessionManager` melalui `bus`.
- **Integrasi Aplikasi & Panel Status Web**:
  - Memperbarui [src/main.js](src/main.js) dan [index.html](index.html) agar `AudioModule` dan `SessionManager` terhubung *end-to-end* lewat `bus`, lengkap dengan panel status sesi (`exercise`, `status`, `reps`, `phase`, `lastCommand`) serta tombol **Simulasi 1 Rep (Pose)** untuk menguji alur event tanpa menunggu `PoseModule` (`A7`).
- **Pengujian & Verifikasi**:
  - Menambahkan tes integrasi [tests/integrationAudioSession.test.js](tests/integrationAudioSession.test.js) yang memverifikasi alur penuh `AudioModule` -> `Events.COMMAND` -> `wireSessionBus` -> `SessionManager` -> `Events.SESSION` / `Events.REP` untuk seluruh 8 perintah suara.
  - Verifikasi `npm test` (`vitest run`): 9 file test (37 test) lulus.
  - Verifikasi `npm run build` (`vite build`): bundle produksi terbangun ke `dist/`.

### Implementasi Fase 2: State Machine Repetisi & Session (`B7` sampai `B12`)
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
  - Verifikasi `npm test` (`vitest run`): 8 file test (36 test) lulus. Catatan: kalibrasi dengan data export JSON nyata dari `A7` (`B11` tahap 2) menunggu penyelesaian `A7` oleh Orang A.
  - Verifikasi `npm run build` (`vite build`): bundle produksi terbangun ke `dist/`.

### Dokumentasi & Perencanaan Kerja (`todolistaudio.md`, `LOG.md`)
- Menambahkan bagian **Expected Output** (mencakup output kode dan tampilan/perilaku di web) di bawah setiap fase pada [todolistaudio.md](todolistaudio.md).
- Memperbarui status job `B1` sampai `B10` dan `B12` pada [todolistaudio.md](todolistaudio.md) menjadi selesai (serta `B11` tahap 1 selesai, menunggu export JSON `A7`).
- Menambahkan job `B13` (**Fase Tambahan: Folder Suara Kustom & Pemilih Suara di Web**) ke [todolistaudio.md](todolistaudio.md) beserta rincian tugas dan *Expected Output* untuk implementasi berikutnya.
- Membuat berkas `LOG.md` di root repositori untuk mencatat riwayat perubahan kode dan penambahan fitur.

### Implementasi Fase 1: Audio & Voice (`B1` sampai `B6`, Commit `70d0f5c`)
- **Dependensi & Konfigurasi**:
  - Menambahkan paket `vosk-browser` (`^0.0.8`) pada [package.json](package.json) dan [package-lock.json](package-lock.json).
  - Menambahkan parameter kalibrasi audio, VAD, *pre-roll*, *fuzzy matching*, cooldown perintah, dan `modelUrl` di [src/core/config.js](src/core/config.js) tanpa mengubah kontrak data di [src/core/types.js](src/core/types.js).
- **Pipeline Mikrofon & AudioWorklet (`B1`)**:
  - Menambahkan [src/modules/audio/pcmWorklet.js](src/modules/audio/pcmWorklet.js) (`PcmFrameProcessor`) untuk mengirim frame PCM mono dari audio thread ke main thread.
  - Menambahkan [src/modules/audio/micStream.js](src/modules/audio/micStream.js) (`createMicStream`, `formatMicError`) untuk menangkap mikrofon via `getUserMedia`, `AudioContext` 16 kHz, penanganan *user gesture* (`resume()`), *linear resampling* jika sample rate perangkat berbeda, framing tetap 30 ms (480 sampel), dan pesan error izin/perangkat.
- **Ekstraksi Fitur DSP & VAD (`B2`, `B3`)**:
  - Menambahkan [src/modules/audio/dsp.js](src/modules/audio/dsp.js) (`computeRms`, `computeZcr`, `extractAudioFeatures`, `resampleLinear`).
  - Menambahkan [src/modules/audio/vad.js](src/modules/audio/vad.js) (`createVad`) berbasis energi RMS dengan kalibrasi *noise floor* awal, adaptasi lambat saat senyap, dan *hangover* 300 ms (`speech_start` / `speech_end`).
- **Engine Vosk, Command Matcher, & AudioModule (`B4`, `B5`, `B6`)**:
  - Menambahkan [src/modules/audio/voskEngine.js](src/modules/audio/voskEngine.js) (`createVoskEngine`, `resolveModelUrl`) dengan dukungan *restricted grammar* dan pengukuran waktu muat model.
  - Mencatat keputusan engine `vosk-browser` serta strategi pemuatan dan caching model (`R1`) di [src/modules/audio/README.md](src/modules/audio/README.md).
  - Menambahkan [src/modules/audio/commandMatcher.js](src/modules/audio/commandMatcher.js) (`matchCommand`, `normalizeTranscript`, `COMMAND_GRAMMAR`) untuk memetakan transkrip ke seluruh 8 enum `Command` melalui pencocokan exact, batas frasa, dan *fuzzy match*.
  - Menambahkan [src/modules/audio/audioModule.js](src/modules/audio/audioModule.js) (`createAudioModule`) yang menggabungkan stream mic, DSP, gerbang VAD + *pre-roll*, Vosk, cooldown perintah, dan pemancaran `Events.COMMAND` ke `bus`.
- **Halaman Uji Web Fase 1**:
  - Memperbarui [index.html](index.html) dan [src/main.js](src/main.js) dengan panel uji audio interaktif: tombol **Aktifkan Mikrofon & Vosk**, tombol **Uji Mic + VAD Saja**, tombol **Hentikan**, meter RMS/ZCR/threshold VAD real-time, simulasi transkrip (**Uji Matcher**), dan log event `Events.COMMAND`.
- **Pengujian & Verifikasi**:
  - Menambahkan suite unit test [tests/dsp.test.js](tests/dsp.test.js), [tests/vad.test.js](tests/vad.test.js), [tests/commandMatcher.test.js](tests/commandMatcher.test.js), dan [tests/audioModule.test.js](tests/audioModule.test.js).
  - Verifikasi `npm test` (`vitest run`): 6 file test (26 test) lulus.
  - Verifikasi `npm run build` (`vite build`): bundle produksi terbangun ke `dist/`.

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
