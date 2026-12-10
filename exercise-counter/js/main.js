// Menyambungkan kamera -> MediaPipe -> sesi -> gerakan terpilih -> tampilan.
// Semua file (library, wasm, model) dimuat dari folder lokal supaya bisa offline.
import { PoseLandmarker, FilesetResolver, DrawingUtils } from "../vendor/vision_bundle.mjs";
import { LM, jointAngle } from "./geometry.js";
import { Smoother } from "./smoothing.js";
import { Session, State } from "./session.js";
import { EXERCISE_FACTORIES } from "./exercises.js";

const $ = (id) => document.getElementById(id);
const video = $("video");
const canvas = $("overlay");
const ctx = canvas.getContext("2d");

// ------------------------------------------------------------ status & tampilan
function setStatus(text, level) {
  $("status").textContent = text;
  $("status").className = level;
}

function notice(text, level = "ok") {
  $("notice").textContent = text;
  $("notice").className = level;
}

// Teks angka ditaruh di HTML, bukan digambar di canvas, karena canvas dimirror lewat CSS.
const ANGLES = [
  { key: "lelbow", pts: [LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST] },
  { key: "relbow", pts: [LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST] },
  { key: "lknee", pts: [LM.L_HIP, LM.L_KNEE, LM.L_ANKLE] },
  { key: "rknee", pts: [LM.R_HIP, LM.R_KNEE, LM.R_ANKLE] },
];
const angleSmoothers = Object.fromEntries(ANGLES.map((a) => [a.key, new Smoother(0.5)]));

function updateAnglePanel(lm, w, h) {
  for (const { key, pts } of ANGLES) {
    const raw = lm ? jointAngle(lm, pts[0], pts[1], pts[2], w, h) : null;
    const v = angleSmoothers[key].update(raw);
    $(`a-${key}`).textContent = v === null ? "-" : `${v.toFixed(0)}°`;
  }
}

// ------------------------------------------------------------ sesi
const session = new Session(Object.keys(EXERCISE_FACTORIES));
let exercise = null;

const STATE_LABEL = {
  [State.SELECT]: "Pilih gerakan",
  [State.READY]: "Siap",
  [State.RUNNING]: "Berjalan",
  [State.PAUSED]: "Jeda",
};

function clearReadout() {
  $("reps").textContent = "0";
  $("phase").textContent = "-";
  $("metricLabel").textContent = "Ukuran";
  $("metric").textContent = "-";
}

function render() {
  $("stateLabel").textContent = STATE_LABEL[session.state];
  $("exName").textContent = exercise ? `· ${exercise.label}` : "";
  $("hint").textContent = exercise ? exercise.hint : "";
  document.querySelectorAll("[data-exercise]").forEach((b) => {
    b.classList.toggle("active", b.dataset.exercise === session.exercise);
    b.disabled = !session.can("select");
  });
  document.querySelectorAll("[data-cmd]").forEach((b) => {
    b.disabled = !session.can(b.dataset.cmd);
  });
}

/** Satu pintu untuk semua perintah. Tombol memakainya sekarang, perintah suara nanti. */
function run(cmd, arg) {
  const result = session.dispatch(cmd, arg);
  if (!result.ok) {
    notice(result.message, "warn");
    return result;
  }
  switch (result.action) {
    case "SELECT":
      exercise = EXERCISE_FACTORIES[arg]();
      clearReadout();
      break;
    case "START":
    case "RESET":
      exercise.reset();
      clearReadout();
      break;
    case "STOP":
      exercise = null;
      clearReadout();
      break;
  }
  notice(result.action === "START" && exercise.startNotice ? exercise.startNotice : result.message, "ok");
  render();
  return result;
}
window.command = run; // contoh di console: command("select", "squat"); command("start")

document.querySelectorAll("[data-exercise]").forEach((b) =>
  b.addEventListener("click", () => run("select", b.dataset.exercise))
);
document.querySelectorAll("[data-cmd]").forEach((b) => b.addEventListener("click", () => run(b.dataset.cmd)));

function showStep(r) {
  $("reps").textContent = r.reps;
  $("phase").textContent = r.phase;
  $("metricLabel").textContent = r.metricLabel;
  $("metric").textContent = r.metric;
  if (r.event === "REP") {
    $("phase").classList.add("flash");
    setTimeout(() => $("phase").classList.remove("flash"), 300);
    notice("", "ok");
  } else if (r.event === "INCOMPLETE") {
    notice("Gerakan kurang penuh, tidak dihitung.", "warn");
  } else if (r.calibrating) {
    notice("Kalibrasi posisi atas... tahan sebentar.", "ok");
  }
}

// ------------------------------------------------------------ MediaPipe & kamera
async function createLandmarker() {
  const fileset = await FilesetResolver.forVisionTasks("./vendor/wasm");
  const build = (delegate) =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "./models/pose_landmarker_lite.task", delegate },
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  try {
    return await build("GPU");
  } catch (err) {
    console.warn("GPU delegate gagal, pindah ke CPU:", err);
    return await build("CPU");
  }
}

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
}

function cameraErrorMessage(err) {
  if (err.name === "NotAllowedError") return "Izin kamera ditolak. Izinkan kamera di browser lalu muat ulang.";
  if (err.name === "NotFoundError") return "Kamera tidak ditemukan.";
  if (err.name === "NotReadableError") return "Kamera sedang dipakai aplikasi lain.";
  return `Gagal memulai: ${err.message}`;
}

async function main() {
  render();

  let landmarker;
  try {
    landmarker = await createLandmarker();
  } catch (err) {
    console.error(err);
    setStatus("Model gagal dimuat. Cek folder vendor/ dan models/.", "err");
    return;
  }
  try {
    await startCamera();
  } catch (err) {
    console.error(err);
    setStatus(cameraErrorMessage(err), "err");
    return;
  }

  const drawing = new DrawingUtils(ctx);
  let lastVideoTime = -1;
  let fps = 0;
  let lastFrameAt = performance.now();

  function loop() {
    if (video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;

      const now = performance.now();
      const result = landmarker.detectForVideo(video, now);
      fps = 0.9 * fps + 0.1 * (1000 / (now - lastFrameAt));
      lastFrameAt = now;
      $("fps").textContent = `${fps.toFixed(0)} FPS`;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const lm = result.landmarks.length > 0 ? result.landmarks[0] : null;

      if (lm) {
        drawing.drawConnectors(lm, PoseLandmarker.POSE_CONNECTIONS, { color: "#4cc38a", lineWidth: 3 });
        drawing.drawLandmarks(lm, { color: "#ffffff", fillColor: "#e5604d", radius: 3 });
        setStatus("Pose terdeteksi", "ok");
      } else {
        setStatus("Badan tidak terdeteksi. Mundur sampai seluruh badan terlihat.", "warn");
      }

      updateAnglePanel(lm, canvas.width, canvas.height);

      // Hanya menghitung saat sesi RUNNING. Saat jeda, tampilan dan hitungan dibekukan.
      if (session.state === State.RUNNING && exercise) {
        showStep(exercise.step(lm, canvas.width, canvas.height));
      }
    }
    requestAnimationFrame(loop);
  }
  loop();
}

main();
