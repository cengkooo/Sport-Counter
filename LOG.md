# Log Perubahan Proyek

Catatan kronologis perubahan kode, penambahan fitur, konfigurasi, dan dokumentasi pada repositori **Exercise Repetition Counter**.

---

## 2026-12-04

### Dokumentasi & Perencanaan Kerja (`todolistaudio.md`, `LOG.md`)
- Menambahkan bagian **Expected Output** (mencakup output kode dan tampilan/perilaku di web) di bawah setiap fase pada [todolistaudio.md](todolistaudio.md).
- Memperbarui status job `B1` sampai `B6` pada [todolistaudio.md](todolistaudio.md) menjadi selesai setelah implementasi dan pengujian Fase 1 lulus.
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
