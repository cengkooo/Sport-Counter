# Laporan & Template Evaluasi Audio T2

Dokumen ini mencatat hasil benchmark terstruktur otomatis (`tests/voiceBenchmark.test.js`), temuan tuning grammar/*fuzzy match* untuk `T2`, serta lembar pencatatan untuk uji suara manusia secara langsung di browser.

---

## 1. Temuan & Tuning dari Benchmark Otomatis

Selama penyusunan matriks uji **9 perintah x 10 variasi transkrip** (`90` ucapan) dan `20` frasa *distractor*, ditemukan tiga kasus batas yang langsung diperbaiki:

1. **False positive `"clean"` -> `Command.RESET`**:
   - Sebelumnya daftar frasa `Command.RESET` memuat `"clear"`, sehingga kata latar `"clean"` memiliki skor kemiripan `0.80` terhadap `"clear"`.
   - **Perbaikan**: menghapus `"clear"` dari `Command.RESET` di [src/modules/audio/commandMatcher.js](../src/modules/audio/commandMatcher.js) dan membatasi kandidat *fuzzy match* minimal 5 karakter (menghindari kata 4 huruf seperti `"what"`, `"old"`, `"star"` memicu perintah keliru).
2. **Ketertukaran `"reset count"` -> `Command.HOW_MANY`**:
   - Sebelumnya frasa `"reset count"` cocok ke kata tunggal `"count"` (`HOW_MANY`) sebelum `"reset"` diperiksa.
   - **Perbaikan**: menambahkan `"reset count"` dan `"reset reps"` secara eksplisit ke `Command.RESET` agar frasa 2 kata menang atas `"count"`.
3. **Variasi pengenalan `"how money"` -> `Command.HOW_MANY`**:
   - Kemiripan `"how money"` terhadap `"how many"` bernilai `0.778`, sehingga terlewat saat ambang `0.78`.
   - **Perbaikan**: menyetel `CONFIG.audio.fuzzyMinSimilarity = 0.77` di [src/core/config.js](../src/core/config.js) dan menambahkan variasi `"switch pushups"`, `"switch to push ups"`, serta `"switch to pushups"`.

---

## 2. Hasil Benchmark Otomatis (`tests/voiceBenchmark.test.js`)

| Pengujian | Cakupan | Hasil Teramati | Catatan |
|---|---|---:|---|
| Matriks variasi perintah (`9 x 10`) | 90 ucapan (exact, tanda baca, `[unk]`, salah eja ringan) | 90 / 90 (100%) | Uji otomatis transkrip di Node |
| Uji *distractor* / kata latar | 20 frasa non-perintah (`"hello"`, `"what"`, `"clean"`, `"switch"`, dll.) | 0 / 20 *false positive* | Seluruh *distractor* mengembalikan `null` |
| Gerbang VAD tenang vs berisik | Simulasi frame noise (`0.006` & `0.056`) + jitter + speech | 0 frame noise tembus; 100% speech tembus | Uji VAD + `AudioModule` di Node |

---

## 3. Tabel Uji Suara Langsung di Browser (Belum Diisi)

> [!NOTE]
> Bagian ini membutuhkan pengujian suara manusia secara langsung di browser dengan model `vosk-model-small-en-us-0.15.tar.gz` di `public/models/`.

| Perintah | Target `Command` | Ruangan Tenang (Benar / 10) | Ruangan Berisik (Benar / 10) | False Positive | Sering Tertukar Dengan |
|---|---|---:|---:|---:|---|
| `"start"` | `start` | `/10` | `/10` | | |
| `"pause"` | `pause` | `/10` | `/10` | | |
| `"stop"` | `stop` | `/10` | `/10` | | |
| `"resume"` | `resume` | `/10` | `/10` | | |
| `"reset"` | `reset` | `/10` | `/10` | | |
| `"how many"` | `howMany` | `/10` | `/10` | | |
| `"switch squat"` | `switchSquat` | `/10` | `/10` | | |
| `"switch push up"` | `switchPushup` | `/10` | `/10` | | |
| `"switch jumping jack"` | `switchJumpingJack` | `/10` | `/10` | | |
| **Total / Rata-rata** | **9 perintah** | **`/90`** | **`/90`** | | |
