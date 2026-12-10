// Penghitung siklus umum untuk gerakan yang diukur sebagai "progres" 0..1
// (0 = posisi istirahat, 1 = gerakan penuh). Dipakai push-up dan jumping jack.
// Logikanya sama dengan SquatCounter: dua threshold berbeda di tiap perpindahan (hysteresis).
//
//   REST --(p > startAbove)--> OUT --(p >= peakAbove)--> PEAK
//   PEAK --(p < returnBelow)--> BACK --(p <= restBelow)--> REST  (+1 repetisi)

export const CYCLE_CONFIG = {
  restBelow: 0.15,   // di bawah ini = sudah kembali ke posisi istirahat
  startAbove: 0.30,  // di atas ini = gerakan dimulai
  peakAbove: 0.80,   // di atas ini = gerakan sudah penuh
  returnBelow: 0.65, // di bawah ini = mulai kembali
};

export const CyclePhase = Object.freeze({ REST: "REST", OUT: "OUT", PEAK: "PEAK", BACK: "BACK" });

export class CycleCounter {
  constructor(cfg = CYCLE_CONFIG) {
    this.t = cfg;
    this.reset();
  }

  reset() {
    this.phase = CyclePhase.REST;
    this.reps = 0;
  }

  /** @param {number|null} p progres 0..1 (null = data tidak valid, state ditahan) */
  update(p) {
    let event = null;
    if (p === null || p === undefined) return { phase: this.phase, reps: this.reps, event };

    const t = this.t;
    switch (this.phase) {
      case CyclePhase.REST:
        if (p > t.startAbove) this.phase = CyclePhase.OUT;
        break;
      case CyclePhase.OUT:
        if (p >= t.peakAbove) {
          this.phase = CyclePhase.PEAK;
        } else if (p <= t.restBelow) {
          this.phase = CyclePhase.REST; // mulai tapi tidak sampai penuh: tidak dihitung
          event = "INCOMPLETE";
        }
        break;
      case CyclePhase.PEAK:
        if (p < t.returnBelow) this.phase = CyclePhase.BACK;
        break;
      case CyclePhase.BACK:
        if (p <= t.restBelow) {
          this.phase = CyclePhase.REST;
          this.reps += 1;
          event = "REP";
        } else if (p >= t.peakAbove) {
          this.phase = CyclePhase.PEAK; // memantul di puncak: tidak dihitung dobel
        }
        break;
    }
    return { phase: this.phase, reps: this.reps, event };
  }
}
