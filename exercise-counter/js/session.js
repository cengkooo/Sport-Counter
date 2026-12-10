// Status sesi + aturan perintah. Tombol di UI dan (nanti) perintah suara
// memanggil dispatch() yang sama, jadi aturannya cukup ditulis sekali.
//
//   SELECT --select--> READY --start--> RUNNING --pause--> PAUSED --resume--> RUNNING
//   READY / RUNNING / PAUSED --stop--> SELECT
//   reset: hitungan jadi 0, status tidak berubah

export const State = Object.freeze({ SELECT: "SELECT", READY: "READY", RUNNING: "RUNNING", PAUSED: "PAUSED" });

const RULES = {
  select: [State.SELECT, State.READY],
  start: [State.READY],
  pause: [State.RUNNING],
  resume: [State.PAUSED],
  reset: [State.READY, State.RUNNING, State.PAUSED],
  stop: [State.READY, State.RUNNING, State.PAUSED],
};

const REJECT = {
  select: "Gerakan hanya bisa diganti sebelum mulai. Klik/ucapkan 'berhenti' dulu.",
  start: "Pilih gerakan dulu, atau sesi sudah berjalan.",
  pause: "Tidak ada sesi yang sedang berjalan.",
  resume: "Tidak ada sesi yang sedang dijeda.",
  reset: "Belum ada sesi untuk di-reset.",
  stop: "Belum ada sesi untuk dihentikan.",
};

export class Session {
  constructor(exerciseIds) {
    this.ids = exerciseIds;
    this.state = State.SELECT;
    this.exercise = null;
  }

  can(cmd) {
    return !!RULES[cmd] && RULES[cmd].includes(this.state);
  }

  /** @returns {{ok:boolean, action?:string, message:string}} */
  dispatch(cmd, arg) {
    if (!RULES[cmd]) return { ok: false, message: "Perintah tidak dikenal." };
    if (!this.can(cmd)) return { ok: false, message: REJECT[cmd] };

    switch (cmd) {
      case "select":
        if (!this.ids.includes(arg)) return { ok: false, message: "Gerakan tidak dikenal." };
        this.exercise = arg;
        this.state = State.READY;
        return { ok: true, action: "SELECT", message: "Gerakan dipilih. Klik/ucapkan 'mulai' kalau sudah siap." };
      case "start":
        this.state = State.RUNNING;
        return { ok: true, action: "START", message: "Mulai!" };
      case "pause":
        this.state = State.PAUSED;
        return { ok: true, action: "PAUSE", message: "Dijeda." };
      case "resume":
        this.state = State.RUNNING;
        return { ok: true, action: "RESUME", message: "Lanjut." };
      case "reset":
        return { ok: true, action: "RESET", message: "Hitungan di-reset." };
      case "stop":
        this.state = State.SELECT;
        this.exercise = null;
        return { ok: true, action: "STOP", message: "Sesi ditutup. Pilih gerakan." };
    }
  }
}
