# Catatan Spike Audio & Voice (B4 / R1)

## Keputusan Engine
- **Pilihan**: `vosk-browser` (`0.0.8`) dengan model `vosk-model-small-en-us-0.15.tar.gz`.
- **Alasan**:
  - Mendukung *restricted grammar* lewat argumen kedua `new model.KaldiRecognizer(sampleRate, JSON.stringify(COMMAND_GRAMMAR))` sehingga kosakata bisa dibatasi ke 8 perintah olahraga + `[unk]`.
  - Menerima `Float32Array` langsung melalui `recognizer.acceptWaveformFloat(frame, sampleRate)` tanpa perlu mengonversi ulang ke `AudioBuffer`.
  - Menjalankan inferensi WASM di Web Worker terpisah sehingga tidak memblokir main thread UI/pose estimation.

## Strategi Loading & Caching Model (Risiko R1)
1. **Hosting same-origin**: simpan arsip `vosk-model-small-en-us-0.15.tar.gz` (~40 MB) di `public/models/` agar ikut tersaji statis melalui `./models/vosk-model-small-en-us-0.15.tar.gz` tanpa kendala CORS.
2. **Resolusi URL di blob Worker**: `voskEngine.js` mengubah path relatif menjadi URL absolut via `new URL(modelUrl, location.href).href` sebelum mengirim ke `vosk-browser`, karena worker `vosk-browser` dijalankan dari `blob:` URL.
3. **Cache browser**: ukuran ~40 MB masih di bawah batas file tunggal GitHub Pages (100 MB) dan otomatis di-cache browser via header HTTP standar setelah unduhan pertama.
4. **Indikator loading & fallback**: `AudioModule` memancarkan status `loading_model` selama unduhan/ekstraksi awal dan menampilkan pesan error jelas jika file model belum diletakkan di `public/models/`.

## Dua Mesin ASR (`CONFIG.audio.engine`)

`AudioModule` mendukung dua mesin dengan antarmuka transkrip yang sama (`handleTranscript` → `commandMatcher` → `Events.COMMAND`), sehingga logika sesi dan penghitung tidak berubah:

| Nilai | Perilaku |
|---|---|
| `"auto"` (default) | Coba **Web Speech API** dulu (0 MB, instan), otomatis jatuh ke **Vosk offline** bila layanan browser bermasalah (mis. `network`) |
| `"webspeech"` | Paksa Web Speech API (`SpeechRecognition`, `lang` dari `CONFIG.audio.speechLang`) |
| `"vosk"` | Paksa Vosk offline (model lokal, pipeline DSP + VAD internal) |

Catatan penting untuk laporan:
- **Web Speech API tidak offline** — Chrome/Edge mengirim audio ke layanan vendor. Jangan diklaim sebagai pemrosesan lokal.
- **Vosk** adalah jalur offline yang sesungguhnya (WASM + model di `public/models/`, ~40 MB, butuh ~300 MB RAM saat jalan).
- Bila izin mikrofon ditolak (`not-allowed`/`service-not-allowed`), modul **tidak** melakukan fallback karena Vosk pun akan gagal dengan sebab yang sama.
