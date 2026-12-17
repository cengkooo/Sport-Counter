🔗 **Aplikasi (live):** **https://sport-counter.vercel.app/**

# Exercise Repetition Counter

Penghitung repetisi olahraga (**squat**, **push-up**, dan **jumping jack**) yang berjalan langsung di peramban dalam tampilan **layar penuh (*full-screen*)** dengan seluruh tombol, status, dan penghitung tampil sebagai **HUD *glassmorphism* melayang**. Nyalakan kamera dan mikrofon, lalu berolahraga di depan layar: sistem menghitung repetisi otomatis, menampilkan hitungan di pojok kiri atas, dan menerima 9 perintah suara tanpa perlu menyentuh layar.

Tiga modalitas digabung dan divalidasi silang: **pose** (MediaPipe Pose Landmarker), **gerak** (optical flow Farneback), dan **suara** (Web Speech API dengan cadangan Vosk offline). Seluruh pengolahan citra berjalan lokal di perangkat pengguna tanpa mengirim frame video ke server.

**Tugas Besar Sistem Teknologi Multimedia (IF25-40305) — Institut Teknologi Sumatera.**

## Tampilan Aplikasi

| Desktop (Full-Screen HUD) | Mobile (Responsif) |
|---|---|
| ![Tampilan desktop full-screen dengan HUD glassmorphism melayang](docs/desktop.png) | ![Tampilan mobile responsif dengan HUD glassmorphism melayang](docs/mobile.png) |

---

## Tim & Pembagian Tugas

| Nama | NIM | GitHub | Peran | Tanggung jawab utama |
|---|---|---|---|---|
| Andryano Shevchenko Limbong | 123140205 | [@cengkooo](https://github.com/cengkooo) |  Penangkapan mikrofon, DSP (RMS/ZCR), VAD, mesin ASR (Web Speech + Vosk), pencocok perintah, penghitung per olahraga, `SessionManager`, validasi silang, umpan balik audio |
| Revolusi Al-Ghifari | 123140199 | [@lucyber99](https://github.com/lucyber99) | Deteksi pose, geometri sudut, penghalusan (EMA), optical flow + Web Worker, panggung kamera, HUD, panel petunjuk, tata letak |
| — | — | — | **Bersama** | Kontrak data (`types.js`), ambang terpusat (`config.js`), integrasi, uji Vitest, deploy, dokumentasi |

Aturan kerja: setiap orang memakai cabang sendiri (`feat/vision-*` untuk A, `feat/audio-logic-*` untuk B) dan menggabungkan lewat *pull request*. `src/core/types.js` hanya diubah setelah disepakati bersama; seluruh angka ambang dikunci di `src/core/config.js` supaya penyetelan tidak memicu konflik.

---

## Cara Pakai

1. Buka **https://sport-counter.vercel.app/** memakai **Chrome atau Edge** (Firefox belum mendukung Web Speech API).
2. Klik **Nyalakan Kamera** pada dock HUD bawah, lalu **izinkan kamera dan mikrofon** saat peramban meminta.
3. Tunggu pill status di kanan atas menunjukkan **`Suara: siap (Web Speech)`** atau **`Suara: siap (Vosk offline)`**.
4. Pilih latihan dari dock bawah (**Squat**, **Push-up**, **Jumping Jack**), lalu klik tombol shutter **Mulai** (atau ucapkan `"start"`). Hitungan muncul melayang di kiri atas layar.
5. Kendalikan sesi (`pause`, `resume`, `reset`, `how many`, `stop`) atau ganti latihan lewat ucapan maupun tombol HUD melayang.
6. Klik tombol **Panel** di dock kanan untuk membuka laci *glassmorphism* berisi panduan kamera, kontrol **Audio & Voice**, **Sudut sendi**, toggle **Optical Flow / Pose+Flow / Mode Ringan**, alat uji developer, serta **Log Event**. Untuk menguji video rekaman lokal (`.mp4`/`.webm`/`.mov`) beserta evaluasi *Ground Truth*, klik **Uji Video (I4)** di dock.

### Perintah suara

Ucapkan dalam **Bahasa Inggris**, jelas, dan beri jeda ±1 detik antar perintah.

| Perintah | Fungsi |
|---|---|
| `start` | mulai menghitung |
| `pause` / `resume` | jeda / lanjutkan |
| `stop` | akhiri sesi |
| `reset` | nol-kan hitungan |
| `how many` | sebutkan jumlah repetisi |
| `switch squat` | ganti ke Squat |
| `switch push up` | ganti ke Push-up |
| `switch jumping jack` | ganti ke Jumping Jack |

> Setelah sistem membalas dengan suara, perintah berikutnya baru diproses sekitar **0,8 detik** kemudian — jeda ini disengaja untuk membuang gema suara sistem agar tidak terbaca sebagai perintah baru.

### Petunjuk posisi kamera

- **Squat** & **Jumping Jack** — dari **depan**, seluruh badan terlihat.
- **Push-up** — dari **samping**; kepala dan kedua bahu harus terlihat, tahan posisi atas ±1 detik untuk kalibrasi.

---

## Menjalankan Secara Lokal

Butuh **Node.js 22+** (versi Vite yang dipakai menolak Node lama). Cek dengan `node -v`.

```bash
npm install
npm run dev        # buka alamat yang tampil (localhost boleh memakai kamera/mikrofon)
npm test           # 15 berkas / 73 unit test (Vitest)
npm run build      # hasil produksi ke dist/
npm run preview    # sajikan hasil build
```

**Jalur suara offline (opsional).** Model Vosk (±41 MB) sengaja tidak di-commit karena ukurannya. Agar jalur cadangan offline berjalan, letakkan berkas model di:

```
public/models/vosk-model-small-en-us-0.15.tar.gz
```

Unduh dari `https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.tar.gz` (SHA-256: `35c339de572da3fb8a52d6b8267c282df683f370d36a9f7a661cd447e15594dc`). Tanpa berkas ini aplikasi tetap jalan memakai Web Speech; badge di panel teknis akan menampilkan *"Model Vosk belum ada"*.

### Struktur folder

```
src/core/       kontrak data (types.js), konfigurasi (config.js), eventBus.js
src/modules/    pose/ (A), flow/ (A), audio/ (B)
src/logic/      state machine, SessionManager, penghitung, validator (B)
src/ui/         tampilan (A)
tests/          15 berkas uji Vitest
data/           ground_truth.csv (video uji TIDAK di-commit)
docs/           dokumentasi & gambar
report/         laporan LaTeX (main.tex, Figure/, Referensi.bib)
```

---

## Efek → Pemicunya

Setiap efek di antarmuka hanya muncul kalau ada pemicu tertentu, sehingga tidak ada animasi yang berjalan tanpa alasan.

| # | Efek | Pemicu | Sumber |
|---|---|---|---|
| 1 | Kerangka pose di atas video | Setiap frame saat `PoseResult.valid === true` | `poseLandmarker` → `poseStageView` |
| 2 | Panah visualisasi optical flow | Toggle **Visualisasi Flow** aktif **dan** `FlowResult.valid === true` | `flowAnalyzer.drawFlowOverlay` |
| 3 | Bunyi *beep* 880 Hz / 110 ms | Event `REP` — satu repetisi dinyatakan sah | `audioFeedback.playBeep` |
| 4 | Balasan suara (TTS) | Perintah suara diterima, atau tombol perintah ditekan | `audioFeedback.speak` |
| 5 | HUD berkedip hijau & bola 🏀 memantul | Event `REP` (bersamaan dengan beep) | `statusPanelView.flashRep` |
| 6 | Bilah kalibrasi push-up | Status sesi `ACTIVE` **dan** `calibrating === true` (20 frame kalibrasi) | `sessionManager` → `statusPanelView` |
| 7 | Teks pemberitahuan (*notice*) | Gerakan belum penuh, sesi dijeda, hitungan di-reset, atau olahraga diganti | `sessionManager.handleCommand` |
| 8 | Badge status Flow | Perubahan status `FlowModule`: memuat / siap / nonaktif / galat | `flowModule.onStatus` |
| 9 | Baris `Suara: …` | Perubahan status `AudioModule`: memuat model / siap / sambung ulang / galat | `audioModule.onStatus` |
| 10 | Baris status kamera | Status `PoseModule`: berjalan, `"Pose terdeteksi"`, `"Badan tidak terdeteksi"` | `poseModule.onStatus` |
| 11 | Angka FPS | Pembaruan berkala dari loop pose | `poseModule.onFps` |
| 12 | Nilai sudut sendi | Hanya saat lipatan **Sudut sendi (untuk debugging)** di dalam Panel dibuka | `poseStageView.setAngles` |
| 13 | Log event & highlight tombol suara | Setiap event `COMMAND` dan `REP` (perintah suara memicu efek tekan tombol) | `bus.on(Events.COMMAND / Events.REP)` |
| 14 | Ring suara shutter & bilah RMS | Mikrofon aktif (`listening`/`Bicara`) dan pemrosesan frame audio 30 ms | `audioDebugView.updateMetrics` |
| 15 | Trofi 🏆 selesai latihan | Sesi dihentikan (`stop`) dengan jumlah repetisi lebih dari 0 | `statusPanelView.showStopCelebration` |

---

## Rancangan Pipeline

```mermaid
flowchart LR
    subgraph AKUISISI["1. Akuisisi"]
        CAM["Kamera /<br/>video uji"]
        MIC["Mikrofon"]
    end

    subgraph PERSEPSI["2. Persepsi"]
        POSE["PoseModule<br/><i>MediaPipe Pose Landmarker</i>"]
        FLOW["FlowModule<br/><i>Farneback · Web Worker</i>"]
        AUDIO["AudioModule<br/><i>Web Speech | Vosk + VAD</i>"]
    end

    subgraph LOGIKA["3. Logika"]
        MATCH["CommandMatcher<br/><i>exact → frasa → fuzzy</i>"]
        BUS{{"EventBus<br/>POSE · FLOW · COMMAND"}}
        SM["SessionManager<br/>RepCounter · Validator · AudioFeedback"]
    end

    subgraph PRESENTASI["4. Presentasi"]
        UI["UI · HUD repetisi · Panel petunjuk"]
    end

    CAM --> POSE
    CAM --> FLOW
    MIC --> AUDIO --> MATCH --> BUS
    POSE -->|"POSE"| BUS
    FLOW -->|"FLOW"| BUS
    POSE -.->|"validasi arah fase"| FLOW
    BUS --> SM
    SM -->|"SESSION · REP"| UI
    SM -.->|"balasan suara"| MIC
```

**Aturan yang dipegang:** setiap modul hanya boleh berkomunikasi lewat `EventBus`; `src/core/types.js` adalah satu-satunya kontrak data; dan semua ambang tinggal di `src/core/config.js`.

> **Alasan perancangan pipeline:** aplikasi menerima dua masukan yang berjalan berbarengan, yaitu citra video dari kamera dan sinyal suara dari mikrofon. Pola `EventBus` membuat modul pose, optical flow, dan audio dapat bekerja paralel tanpa saling mengunci. Optical flow melengkapi estimasi sudut pose sebagai validasi arah gerakan, sedangkan jalur suara mendahulukan Web Speech API yang ringan lalu otomatis beralih ke model Vosk offline saat koneksi atau layanan peramban gagal.

---

## FPS & Latensi

Diukur pada Chrome desktop, jendela 1440×900, memakai penghitung FPS internal modul pose dan pewaktu internal modul flow.

| Komponen | Metode ukur | Hasil |
|---|---|---|
| FPS modul pose (delegate GPU) | FPS meter internal | **± 36 FPS** (target 30 FPS) |
| Anggaran waktu per frame | 1000 / FPS | ± 28 ms |
| Optical flow per frame @ 160×120 | Pewaktu internal | **8,4 ms** |
| Optical flow per frame @ 320×240 (sebelum optimasi) | Pewaktu internal | 35,1 ms |
| Ukuran entry JS produksi | Vite build | 214,86 kB (gzip 67,85 kB) |
| Chunk Vosk (dimuat *lazy*) | Vite build | 5.785,88 kB (gzip 2.384,38 kB) |
| VAD *hangover* (finalisasi ujaran) | Konfigurasi | 240 ms |
| Jeda anti-duplikat perintah | Konfigurasi | 800 ms |
| Jeda buang-gema setelah TTS | Konfigurasi | 800 ms |
| Finalisasi Web Speech → perintah | *timestamp* transkrip | _belum diukur_ |
| Pemuatan model Vosk (pertama kali) | Badge status | _belum diukur_ |
| Perintah suara → HUD berubah | *timestamp* UI | _belum diukur_ |

Sel optik: penurunan resolusi flow dari 320×240 ke 160×120 memotong biaya per frame dari 35,1 ms menjadi 8,4 ms — inilah optimasi performa terbesar pada loop visual.

---

## Logbook Mingguan

Sumber: [spreadsheet perencanaan tim](https://docs.google.com/spreadsheets/d/1nvUWd1pxgQwKnu7PBKDuID1TuRsF4loe4Xgxh8llCxg/edit) — 45 baris pekerjaan (42 job inti + 3 job opsional), total estimasi **36 hari-orang** untuk job inti.

| Minggu | Fokus | Job | PIC | Estimasi (hari-orang) |
|---|---|---|---|---|
| **M1** | Setup & pondasi | `0.1`–`0.5` setup, `A1`–`A3` kamera/pose/sudut, `B1` mic stream | Bareng, A, B | 6,0 |
| **M2** | Pose lanjutan & audio dasar | `A4`–`A8` sudut–smoothing–fitur–flow, `B2`–`B6` RMS/ZCR, VAD, spike Vosk, matcher | A, B | 9,5 |
| **M3** | Optical flow & penghitung | `A9`–`A12` Farneback–arah–visualisasi, `B7`–`B11` RepCounter & aturan tiap olahraga, `U1`–`U2` UI | A, B | 10,5 |
| **M4** | Integrasi | `B12` SessionManager, `I1` loop terpadu, `I2` wiring event bus, `I3` validasi gabungan, `I4` mode video, `I5` error handling, `T1`–`T2` uji FPS & audio | Bareng, A, B | 6,0 |
| **M5** | Uji & deploy | `T3` uji counting P vs G, `T4` uji lintas peramban, `T5` deploy + README, `T6` dokumentasi | Bareng | 4,0 |
| *opsional* | Pyodide (belum dikerjakan) | `P1`–`P3` spike Python di peramban | Bareng, B | 4,5 |

> ⚠️ **Perlu dirapikan:** pada spreadsheet, kolom **Status** untuk seluruh 42 job inti masih bernilai *"Belum mulai"* dan ringkasan masih menampilkan **0% selesai**, padahal aplikasi sudah berjalan dan ter-deploy. Perbarui kolom Status agar Ringkasan dan logbook ini mencerminkan kondisi sebenarnya.

---

## Keterbatasan

1. **Versi daring hanya memakai Web Speech API.** Model Vosk (±41 MB) tidak disertakan di repositori, sehingga `https://sport-counter.vercel.app/models/vosk-model-small-en-us-0.15.tar.gz` mengembalikan **404**. Jalur suara offline hanya aktif bila model diletakkan manual di `public/models/` sebelum build. Konsekuensinya versi daring **membutuhkan internet**.
2. **Web Speech API bukan pemrosesan lokal.** Chrome dan Edge mengirim audio ke layanan vendor untuk dikenali. Klaim "semua diproses di peramban" hanya berlaku untuk pengolahan citra dan untuk jalur Vosk.
3. **Hanya satu orang yang dilacak.** `numPoses = 1`, jadi bila ada orang kedua yang lebih dekat ke kamera ia dapat mengambil alih *tracking* dan hitungan berpindah subjek.
4. **Ambang visibilitas 0,5** membuat landmark menghilang saat pencahayaan sangat rendah; pada kondisi itu hitungan berhenti (bukan salah hitung).
5. **Uji ketahanan belum lengkap.** Pengujian pencahayaan sudah dilakukan (terang 10/10, redup 9/10, *backlight* 6/10), sedangkan variasi **jarak** dan **kehadiran lebih dari satu orang** belum diukur.
6. **Dukungan peramban belum merata.** Uji lintas peramban (Safari/macOS) belum tuntas; Firefox belum mendukung Web Speech API.
7. **Perintah suara berbahasa Inggris.** Model Vosk yang dipakai (`small-en-us`) hanya mengenali kosakata Inggris.
8. **Browser otomasi tidak bisa dipakai untuk menguji mikrofon** — verifikasi jalur suara harus dilakukan manual di peramban asli.

---

## Bagian yang Dibantu AI

Dikerjakan manusia: pemilihan dan implementasi awal seluruh modul (pose, optical flow, audio DSP/VAD, penghitung per olahraga, SessionManager), perekaman video uji, pengukuran FPS/latensi, serta seluruh keputusan rancangan dan pembagian kerja.

Dibantu AI (asisten pengkodean), dan tetap ditinjau serta diuji oleh tim:

| Area | Bentuk bantuan |
|---|---|
| Integrasi mesin suara kedua | Menambahkan `webSpeechEngine.js` dan memilih mesin secara otomatis (`engine: "auto"` → Web Speech lalu Vosk) di `audioModule` |
| Perbaikan *feedback loop* TTS | Menemukan bahwa balasan suara sistem terbaca ulang sebagai perintah, lalu membisukan transkrip + mengganti kalimat balikan menjadi kata netral |
| Ketahanan sesi Web Speech | Toleransi galat sesaat (3× berturut-turut) dan jeda coba-ulang bertahap, menggantikan perilaku lama yang langsung memuat Vosk |
| Tenggat pemuatan Vosk | Menambahkan *timeout* 180 detik agar tidak menggantung tanpa akhir, plus penghitung detik di antarmuka |
| Penataan antarmuka | Merestrukturisasi `index.html`/`styles.css` menjadi kanvas layar penuh dengan seluruh tombol & kontrol sebagai HUD *glassmorphism* melayang serta laci panel responsif (desktop & mobile) |
| Unit test regresi | Menambahkan `tests/voiceFeedbackLoop.test.js` dan `tests/audioEngineFallback.test.js` |
| Dokumentasi | Menyusun tabel efek–pemicu, tabel FPS/latensi, dan bagian keterbatasan di README ini |
| Laporan LaTeX | Merapikan galat `\hline` di dalam sel tabel serta memperbaiki lebar kolom tabel ketahanan |

---

## Sumber Aset

| Aset | Pemilik / asal | Lisensi | Ukuran | Cara memperoleh |
|---|---|---|---|---|
| `public/models/pose_landmarker_lite.task` | Google — MediaPipe Pose Landmarker | Apache 2.0 | 5,78 MB | ikut di repositori |
| `public/opencv/opencv.js` | OpenCV.js 4.10.0 | Apache 2.0 | 10,38 MB | ikut di repositori |
| `public/mediapipe/wasm/*` | Google — MediaPipe WASM | Apache 2.0 | — | ikut di repositori |
| `public/models/vosk-model-small-en-us-0.15.tar.gz` | Alpha Cephei — Vosk | Apache 2.0 | 41,12 MB | **diunduh manual**, tidak di-commit |
| `vosk-browser` 0.0.8 | Ciaran O'Reilly | Apache 2.0 | npm | `npm install` |
| Web Speech API | Bawaan peramban Chrome/Edge | — | — | tidak ada aset |
| Vite 8 | Evan You & kontributor | MIT | npm | `npm install` |
| Vitest 5 | Vitest team | MIT | npm | `npm install` |
| `report/Figure/ifitera-header.png` | Template LaTeX IF ITERA (Martin Manullang) | Lisensi template kampus | — | ikut di repositori |

Tidak ada aset berlisensi berbayar, tidak ada musik, dan tidak ada gambar pihak ketiga di luar yang tercantum di atas. Font memakai `system-ui` peramban dan Bera Mono (paket LaTeX `beramono`) untuk laporan.
