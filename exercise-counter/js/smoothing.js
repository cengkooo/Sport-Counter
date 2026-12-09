// Exponential Moving Average (EMA) untuk menghaluskan nilai yang bergetar.
//   hasil = alpha * nilaiBaru + (1 - alpha) * hasilSebelumnya
// alpha kecil  -> lebih halus tapi lebih lambat mengikuti gerakan
// alpha besar  -> lebih responsif tapi masih agak bergetar
// Nilai awal 0.3 cocok untuk webcam ~30 FPS; tuning di sini.

export class Smoother {
  /**
   * @param {number} alpha       0-1, bobot nilai terbaru
   * @param {number} maxMissing  berapa frame berturut-turut nilai boleh hilang (null)
   *                             sebelum hasil dianggap hilang; mencegah kedip "-"
   */
  constructor(alpha = 0.3, maxMissing = 5) {
    this.alpha = alpha;
    this.maxMissing = maxMissing;
    this.value = null;
    this.missing = 0;
  }

  /** @param {number|null} raw  nilai mentah frame ini (null jika tidak valid) */
  update(raw) {
    if (raw === null || raw === undefined || Number.isNaN(raw)) {
      this.missing++;
      if (this.missing > this.maxMissing) this.value = null; // tracking benar-benar hilang
      return this.value; // gap singkat: pertahankan nilai terakhir
    }
    this.missing = 0;
    // Nilai pertama (atau setelah hilang) langsung dipakai, tidak dicampur nilai lama
    this.value = this.value === null ? raw : this.alpha * raw + (1 - this.alpha) * this.value;
    return this.value;
  }

  reset() {
    this.value = null;
    this.missing = 0;
  }
}
