# Exercise Repetition Counter

Penghitung repetisi olahraga (squat, push-up, jumping jack) berbasis webcam + mikrofon.
Semua diproses di browser. Tugas Besar Sistem Multimedia Interaktif.

## Menjalankan
```bash
npm install
npm run dev      # buka alamat yang tampil (localhost boleh memakai kamera/mic)
npm test         # unit test
npm run build    # hasil di dist/
```
Butuh Node.js 22+ (Vite versi baru menolak Node lama). Cek dengan `node -v`.

## Struktur
```
src/core/      kontrak data (types.js), konfigurasi (config.js), eventBus.js
src/modules/   pose/ (A), flow/ (A), audio/ (B)
src/logic/     state machine & session (B)
src/ui/        tampilan (A)
tests/         unit test (Vitest)
data/          ground_truth.csv (video uji TIDAK di-commit, simpan di Drive)
```

## Aturan kerja bareng
- Branch per orang: `feat/vision-*` (A), `feat/audio-logic-*` (B). Merge ke `main` lewat Pull Request.
- `src/core/types.js` hanya diubah setelah disepakati berdua.
- Angka threshold hanya di `src/core/config.js`.
- Squat, Push-up, dan Jumping Jack direkam dari DEPAN (push-up mengkalibrasi posisi atas kepala & kedua bahu).
