const { app } = require("electron");
const { autoUpdater } = require("electron-updater");

// Windows: imzasız (EV sertifikasız) build için doğrulamayı atla.
// publisherName yoksa electron-updater zaten doğrulama yapmaz; bu bağlama ek güvence.
// Dönüş değeri null = doğrulama başarılı kabul edilir.
if (process.platform === "win32") {
  autoUpdater.verifyUpdateCodeSignature = async () => null;
}

autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.allowDowngrade = false;
autoUpdater.logger = {
  info: (m) => console.log("[updater]", m),
  warn: (m) => console.warn("[updater]", m),
  error: (m) => console.error("[updater]", m),
  debug: () => {},
};

let hooks = {
  send: () => {},
  log: () => {},
  isBusy: () => false,
  serverRunning: () => false,
  stopServer: async () => true,
  prepareQuit: () => {},
};

let manualCheck = false;
let checking = false;
let state = {
  status: "idle",
  currentVersion: app.getVersion(),
  version: null,
  notes: "",
  releaseDate: null,
  percent: 0,
  bytesPerSecond: 0,
  transferred: 0,
  total: 0,
  message: "",
  manual: false,
};

function plainNotes(raw) {
  let text = "";
  if (typeof raw === "string") text = raw;
  else if (Array.isArray(raw)) text = raw.map((n) => n?.note ?? "").join("\n");
  return text
    .replace(/<[^>]*>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 600);
}

function setState(patch) {
  state = { ...state, ...patch, currentVersion: app.getVersion(), manual: manualCheck };
  hooks.send(state);
}

function init(h) {
  hooks = { ...hooks, ...h };

  autoUpdater.on("checking-for-update", () => {
    checking = true;
    if (state.status === "downloading" || state.status === "downloaded") return;
    setState({ status: "checking", message: "" });
  });

  autoUpdater.on("update-available", (info) => {
    checking = false;
    if (state.status === "downloading" || state.status === "downloaded") return;
    setState({
      status: "available",
      version: info.version,
      notes: plainNotes(info.releaseNotes),
      releaseDate: info.releaseDate ?? null,
      percent: 0,
      message: "",
    });
  });

  autoUpdater.on("update-not-available", () => {
    checking = false;
    if (state.status === "downloading" || state.status === "downloaded") return;
    setState({ status: "not-available", message: "" });
  });

  autoUpdater.on("download-progress", (p) => {
    setState({
      status: "downloading",
      percent: Math.round(p.percent * 10) / 10,
      bytesPerSecond: p.bytesPerSecond,
      transferred: p.transferred,
      total: p.total,
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    setState({
      status: "downloaded",
      version: info.version ?? state.version,
      percent: 100,
      message: "",
    });
  });

  autoUpdater.on("error", (err) => {
    checking = false;
    const message = String(err?.message ?? err).split("\n")[0].slice(0, 200);
    hooks.log(`Güncelleme hatası: ${message}`);
    // Arka plan kontrolünde hata kullanıcıyı rahatsız etmesin; yalnızca manuel
    // kontrol veya indirme sırasında arayüze bildir.
    if (manualCheck || state.status === "downloading") {
      setState({ status: "error", message: "Güncelleme sırasında bir sorun oluştu. Ağ bağlantınızı kontrol edip tekrar deneyin." });
    }
  });
}

function state_() {
  return state;
}

async function check(manual = false) {
  if (checking || state.status === "downloading" || state.status === "downloaded") return state;
  if (!app.isPackaged) {
    if (manual) {
      manualCheck = true;
      setState({ status: "error", message: "Geliştirme modunda güncelleme kontrolü yapılmaz" });
    }
    return state;
  }
  manualCheck = manual;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    checking = false;
    hooks.log(`Güncelleme kontrolü başarısız: ${err.message}`);
    if (manual) setState({ status: "error", message: "Güncellemeler denetlenemedi. Bağlantınızı kontrol edin." });
  }
  return state;
}

function scheduleStartupCheck(ms = 4000) {
  setTimeout(() => {
    check(false).catch(() => {});
  }, ms);
}

async function download() {
  if (state.status !== "available") throw new Error("İndirilecek bir güncelleme yok");
  setState({ status: "downloading", percent: 0, bytesPerSecond: 0, transferred: 0, total: 0 });
  try {
    await autoUpdater.downloadUpdate();
  } catch (err) {
    hooks.log(`İndirme başarısız: ${err.message}`);
    setState({ status: "error", message: "Güncelleme indirilemedi. Tekrar deneyin." });
  }
  return state;
}

async function install() {
  if (state.status !== "downloaded") throw new Error("Güncelleme henüz indirilmedi");
  if (hooks.isBusy()) {
    throw new Error("Yedek alınıyor veya mod paketi kuruluyor, bitince tekrar deneyin");
  }

  if (hooks.serverRunning()) {
    setState({ status: "installing", message: "Sunucu kapatılıyor..." });
    hooks.log("Güncelleme için aktif sunucu kapatılıyor");
    const exited = await hooks.stopServer();
    if (!exited) {
      setState({ status: "downloaded", message: "" });
      throw new Error("Sunucu zamanında kapanmadı. Sunucuyu elle durdurup tekrar deneyin.");
    }
  }

  setState({ status: "installing", message: "Uygulama yeniden başlatılıyor..." });
  hooks.log(`CraftMind ${state.version} kuruluyor`);
  hooks.prepareQuit();
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return true;
}

module.exports = { init, check, download, install, state: state_, scheduleStartupCheck };
