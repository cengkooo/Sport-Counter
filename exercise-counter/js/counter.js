// State machine penghitung repetisi squat (sesuai PRD bagian 5.1).
// Fungsi murni: input hanya sudut lutut per frame, tanpa kamera,
// jadi bisa diuji dengan data buatan.
//
//   STANDING --(sudut < leaveStanding)--> DOWN
//   DOWN     --(sudut <= bottom)--------> BOTTOM
//   BOTTOM   --(sudut > leaveBottom)----> UP
//   UP       --(sudut >= standing)------> STANDING   (+1 repetisi)
//
// Dua threshold berbeda di tiap perpindahan = hysteresis, supaya angka yang
// bergetar di sekitar batas tidak memicu perpindahan fase berulang-ulang.

export const SQUAT_THRESHOLDS = {
  standing: 160,       // di atas ini dianggap sudah berdiri tegak
  leaveStanding: 150,  // di bawah ini dianggap mulai turun
  bottom: 110,         // di bawah ini dianggap sudah cukup dalam
  leaveBottom: 120,    // di atas ini dianggap mulai naik
};

export const Phase = Object.freeze({
  STANDING: "STANDING",
  DOWN: "DOWN",
  BOTTOM: "BOTTOM",
  UP: "UP",
});

export class SquatCounter {
  constructor(thresholds = SQUAT_THRESHOLDS) {
    this.t = thresholds;
    this.reset();
  }

  reset() {
    this.phase = Phase.STANDING;
    this.reps = 0;
  }

  /**
   * @param {number|null} angle  sudut lutut (derajat) yang sudah dihaluskan
   * @returns {{phase:string, reps:number, event:string|null}}
   *   event: "REP" saat satu repetisi selesai, "INCOMPLETE" saat turun tapi
   *   kembali berdiri tanpa mencapai dasar, selain itu null
   */
  update(angle) {
    let event = null;
    if (angle === null || angle === undefined) {
      return { phase: this.phase, reps: this.reps, event }; // data tidak valid: tahan state
    }

    const t = this.t;
    switch (this.phase) {
      case Phase.STANDING:
        if (angle < t.leaveStanding) this.phase = Phase.DOWN;
        break;

      case Phase.DOWN:
        if (angle <= t.bottom) {
          this.phase = Phase.BOTTOM;
        } else if (angle >= t.standing) {
          this.phase = Phase.STANDING; // turun setengah lalu berdiri lagi: tidak dihitung
          event = "INCOMPLETE";
        }
        break;

      case Phase.BOTTOM:
        if (angle > t.leaveBottom) this.phase = Phase.UP;
        break;

      case Phase.UP:
        if (angle >= t.standing) {
          this.phase = Phase.STANDING;
          this.reps += 1;
          event = "REP";
        } else if (angle <= t.bottom) {
          this.phase = Phase.BOTTOM; // memantul di dasar: kembali ke BOTTOM, tidak dihitung dobel
        }
        break;
    }
    return { phase: this.phase, reps: this.reps, event };
  }
}
