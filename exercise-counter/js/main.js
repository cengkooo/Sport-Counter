// Tahap 1: webcam -> MediaPipe Pose Landmarker -> gambar skeleton.
// Semua file (library, wasm, model) diambil dari folder lokal supaya
// bisa jalan offline di Mac dosen.
import { PoseLandmarker, FilesetResolver, DrawingUtils } from "../vendor/vision_bundle.mjs";
import { LM, jointAngle } from "./geometry.js";
import { Smoother } from "./smoothing.js";

const video = document.getElementById("video");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const fpsEl = document.getElementById("fps");

// Teks angka sengaja ditaruh di panel HTML, bukan digambar di canvas,
// karena canvas dimirror lewat CSS sehingga teksnya akan terbalik.
const angleEls = {
  lelbow: document.getElementById("a-lelbow"),
  relbow: document.getElementById("a-relbow"),
  lknee: document.getElementById("a-lknee"),
  rknee: document.getElementById("a-rknee"),
};

function setStatus(text, level) {
  statusEl.textContent = text;
  statusEl.className = level;
}

function showAngle(el, value) {
  el.textContent = value === null ? "-" : `${value.toFixed(0)}°`;
}

// Satu smoother per sendi. Mulai dari alpha 0.3, ubah kalau terasa lambat/bergetar.
const smoothers = {
  lelbow: new Smoother(0.5),
  relbow: new Smoother(0.5),
  lknee: new Smoother(0.5),
  rknee: new Smoother(0.5),
};

function updateAngles(lm, w, h) {
  const raw = {
    lelbow: lm ? jointAngle(lm, LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST, w, h) : null,
    relbow: lm ? jointAngle(lm, LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST, w, h) : null,
    lknee: lm ? jointAngle(lm, LM.L_HIP, LM.L_KNEE, LM.L_ANKLE, w, h) : null,
    rknee: lm ? jointAngle(lm, LM.R_HIP, LM.R_KNEE, LM.R_ANKLE, w, h) : null,
  };
  for (const key of Object.keys(raw)) {
    showAngle(angleEls[key], smoothers[key].update(raw[key])); // tampilkan nilai yang sudah dihaluskan
  }
}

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
    // Proses hanya jika ada frame video baru
    if (video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;

      const now = performance.now();
      const result = landmarker.detectForVideo(video, now);

      fps = 0.9 * fps + 0.1 * (1000 / (now - lastFrameAt)); // dihaluskan
      lastFrameAt = now;
      fpsEl.textContent = `${fps.toFixed(0)} FPS`;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (result.landmarks.length > 0) {
        const lm = result.landmarks[0]; // 33 titik, x/y/z ternormalisasi (0-1) + visibility
        drawing.drawConnectors(lm, PoseLandmarker.POSE_CONNECTIONS, { color: "#4cc38a", lineWidth: 3 });
        drawing.drawLandmarks(lm, { color: "#ffffff", fillColor: "#e5604d", radius: 3 });
        updateAngles(lm, canvas.width, canvas.height);
        setStatus("Pose terdeteksi", "ok");
      } else {
        updateAngles(null);
        setStatus("Badan tidak terdeteksi. Mundur sampai seluruh badan terlihat.", "warn");
      }
    }
    requestAnimationFrame(loop);
  }
  loop();
}

main();
