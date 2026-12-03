import { APP_NAME, APP_VERSION } from "./core/config.js";

const status = document.getElementById("status");
status.textContent = `${APP_NAME} v${APP_VERSION}: setup berhasil. Modul belum terpasang.`;
