const { app, BrowserWindow, ipcMain, Tray, Menu, shell, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");
const { randomUUID } = require("crypto");

const WORKER_URL = "https://craftmind-api.erendev.workers.dev";
const DISCORD_CLIENT_ID = "1579157105590534269";
const HOSTING_URL = "https://craftmind-app.xyz/hosting";
const AI_PARTNER_URL = "https://craftmind-app.xyz/ai";
const SUPPORT_URL = "https://craftmind-app.xyz/destek";
const SERVER_PORT = 25565;
const USER_AGENT = "CraftMind/1.0.0";
const DEFAULT_VERSION = "1.20.4";

const TOTAL_RAM_GB = os.totalmem() / 1024 ** 3;
const LOW_RAM = TOTAL_RAM_GB <= 4.5;

let mainWindow = null;
let tray = null;
let rpc = null;
let rpcReady = false;
let serverProcess = null;
let serverStartedAt = null;
let serverVersion = DEFAULT_VERSION;
let tunnelProcess = null;
let tunnelAddress = null;
let isQuitting = false;
let lastAutoFix = 0;
const consoleBuffer = [];
let settings = { telemetry: true, hideToTray: true, clientId: null };

const dataDir = () => app.getPath("userData");
const serverDir = () => path.join(dataDir(), "server");
const pluginsDir = () => path.join(serverDir(), "plugins");
const jarPath = () => path.join(serverDir(), "paper.jar");
const logFile = () => path.join(serverDir(), "action_log.txt");
const metaFile = () => path.join(serverDir(), "craftmind.json");
const settingsFile = () => path.join(dataDir(), "settings.json");
const iconPath = () => path.join(__dirname, "..", "assets", "icon.png");

function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")) };
  } catch {}
  if (!settings.clientId) {
    settings.clientId = randomUUID();
    saveSettings();
  }
}

function saveSettings() {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

function loadMeta() {
  try {
    serverVersion = JSON.parse(fs.readFileSync(metaFile(), "utf8")).version || DEFAULT_VERSION;
  } catch {}
}

function saveMeta() {
  fs.mkdirSync(serverDir(), { recursive: true });
  fs.writeFileSync(metaFile(), JSON.stringify({ version: serverVersion }, null, 2));
}

function logAction(text) {
  fs.mkdirSync(serverDir(), { recursive: true });
  const time = new Date().toLocaleTimeString("tr-TR", { hour12: false });
  const entry = `[${time}] ${text}`;
  fs.appendFileSync(logFile(), entry + "\n");
  mainWindow?.webContents.send("log:append", entry);
}

function readActionLog(max = 4000) {
  try {
    return fs.readFileSync(logFile(), "utf8").slice(-max);
  } catch {
    return "";
  }
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`İstek başarısız (${res.status}): ${url}`);
  return res.json();
}

async function downloadTo(url, file) {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`İndirme hatası (${res.status})`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

async function ensurePaper(version) {
  if (!/^\d+\.\d+(\.\d+)?$/.test(version)) throw new Error("Geçersiz sürüm");
  fs.mkdirSync(serverDir(), { recursive: true });

  const builds = await fetchJson(`https://fill.papermc.io/v3/projects/paper/versions/${version}/builds`);
  const latest = builds.find((b) => b.channel === "STABLE") ?? builds[0];
  if (!latest) throw new Error(`Paper ${version} için build bulunamadı`);

  await downloadTo(latest.downloads["server:default"].url, jarPath());

  fs.writeFileSync(path.join(serverDir(), "eula.txt"), "eula=true\n");
  serverVersion = version;
  saveMeta();
}

async function installPlugin(slug) {
  if (!/^[a-z0-9-_]{1,64}$/i.test(slug)) throw new Error(`Geçersiz eklenti adı: ${slug}`);
  fs.mkdirSync(pluginsDir(), { recursive: true });

  const loaders = encodeURIComponent(JSON.stringify(["paper"]));
  const versions = encodeURIComponent(JSON.stringify([serverVersion]));
  const list = await fetchJson(
    `https://api.modrinth.com/v2/project/${slug}/version?loaders=${loaders}&game_versions=${versions}`
  );
  if (!list.length) throw new Error(`${slug} için ${serverVersion} uyumlu sürüm yok`);

  const file = list[0].files.find((f) => f.primary) ?? list[0].files[0];
  await downloadTo(file.url, path.join(pluginsDir(), file.filename));
  return file.filename;
}

function listPlugins() {
  try {
    return fs.readdirSync(pluginsDir()).filter((f) => f.endsWith(".jar"));
  } catch {
    return [];
  }
}

function updateProperties(changes) {
  fs.mkdirSync(serverDir(), { recursive: true });
  const file = path.join(serverDir(), "server.properties");
  const map = new Map();

  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const i = line.indexOf("=");
      if (i > 0 && !line.startsWith("#")) map.set(line.slice(0, i), line.slice(i + 1));
    }
  }

  if (LOW_RAM) map.set("view-distance", "6");
  for (const [k, v] of Object.entries(changes)) map.set(k, String(v));

  fs.writeFileSync(file, [...map].map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
}

function sendTelemetry(payload) {
  if (!settings.telemetry || WORKER_URL.includes("YOUR-WORKER")) return;
  fetch(`${WORKER_URL}/telemetry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, client_id: settings.clientId }),
  }).catch(() => {});
}

async function callAI(userPrompt, extraContext = "") {
  const actionLog = readActionLog(3000) + (extraContext ? `\n--- KONSOL ---\n${extraContext}` : "");
  const res = await fetch(`${WORKER_URL}/ai`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userPrompt: userPrompt.slice(0, 500), actionLog }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "AI hatası");
  return data;
}

async function applyAI(result) {
  const { action, version, properties, plugins, commands } = result;

  if (action === "COMMAND") {
    if (!serverProcess) throw new Error("Sunucu çalışmıyor");
    commands.forEach(sendCommand);
    return;
  }

  if (action === "CREATE") {
    if (serverProcess) throw new Error("Önce sunucuyu durdurun");
    logAction(`Paper ${version} indiriliyor...`);
    await ensurePaper(version);
    logAction(`Paper ${version} kuruldu, EULA kabul edildi`);

    updateProperties(properties);
    for (const p of plugins) {
      logAction(`Eklenti kuruldu: ${await installPlugin(p)}`);
    }

    sendTelemetry({ event: "server_created" });
    startServer();
    return;
  }

  if (Object.keys(properties).length) {
    updateProperties(properties);
    logAction(`server.properties güncellendi: ${Object.keys(properties).join(", ")}`);
    if (serverProcess) logAction("Ayar değişikliği için sunucuyu yeniden başlatın");
  }

  for (const p of plugins) {
    logAction(`Eklenti kuruldu: ${await installPlugin(p)}`);
    if (serverProcess) logAction("Eklenti için sunucuyu yeniden başlatın");
  }

  if (serverProcess && commands.length) commands.forEach(sendCommand);
}

function startServer() {
  if (serverProcess) return;
  if (!fs.existsSync(jarPath())) throw new Error("Önce bir sunucu oluşturun");

  const memory = LOW_RAM ? ["-Xms1G", "-Xmx1536M"] : ["-Xms2G", "-Xmx4G"];
  serverProcess = spawn("java", [...memory, "-jar", "paper.jar", "nogui"], { cwd: serverDir() });
  serverStartedAt = Date.now();

  const handleChunk = (chunk) =>
    chunk.toString().split(/\r?\n/).filter(Boolean).forEach(onServerLine);

  serverProcess.stdout.on("data", handleChunk);
  serverProcess.stderr.on("data", handleChunk);

  serverProcess.on("error", (err) => {
    logAction(`Java başlatılamadı: ${err.message}`);
    serverProcess = null;
    broadcastStatus();
  });

  serverProcess.on("exit", (code) => {
    const minutes = Math.round((Date.now() - serverStartedAt) / 60000);
    if (minutes > 0) sendTelemetry({ event: "uptime_minutes", minutes });
    logAction(`Sunucu durdu (kod ${code})`);
    serverProcess = null;
    serverStartedAt = null;
    broadcastStatus();
    updatePresence();
  });

  logAction(`Sunucu başlatıldı (Paper ${serverVersion}, ${LOW_RAM ? "akıllı mod" : "standart mod"})`);
  broadcastStatus();
  updatePresence();
}

function stopServer() {
  if (!serverProcess) return;
  serverProcess.stdin.write("stop\n");
  const proc = serverProcess;
  setTimeout(() => {
    if (proc && !proc.killed && proc.exitCode === null) proc.kill();
  }, 20000);
}

function sendCommand(cmd) {
  if (!serverProcess) throw new Error("Sunucu çalışmıyor");
  const clean = String(cmd).replace(/[\r\n]/g, "").slice(0, 200);
  serverProcess.stdin.write(clean + "\n");
  logAction(`Komut: ${clean}`);
}

function onServerLine(line) {
  consoleBuffer.push(line);
  if (consoleBuffer.length > 200) consoleBuffer.shift();
  mainWindow?.webContents.send("console:line", line);

  const isError = /ERROR|Exception/.test(line);
  if (isError && serverProcess && Date.now() - lastAutoFix > 60000) {
    lastAutoFix = Date.now();
    logAction("Konsol hatası algılandı, AI analiz ediyor");
    const context = consoleBuffer.slice(-20).join("\n");
    callAI("Son konsol hatalarını analiz et ve çözüm aksiyonu üret", context)
      .then(applyAI)
      .catch((err) => logAction(`Hata çözücü: ${err.message}`));
  }
}

function startTunnel() {
  if (tunnelProcess) return;

  tunnelProcess = spawn("ssh", [
    "-p", "443",
    "-o", "StrictHostKeyChecking=no",
    "-R0:localhost:" + SERVER_PORT,
    "tcp@free.pinggy.io",
  ]);

  const handleChunk = (chunk) => {
    const match = chunk.toString().match(/tcp:\/\/([a-z0-9.-]+:\d+)/i);
    if (match && !tunnelAddress) {
      tunnelAddress = match[1];
      broadcastStatus();
    }
  };

  tunnelProcess.stdout.on("data", handleChunk);
  tunnelProcess.stderr.on("data", handleChunk);

  tunnelProcess.on("error", (err) => {
    logAction(`Tünel başlatılamadı: ${err.message}`);
    tunnelProcess = null;
    tunnelAddress = null;
    broadcastStatus();
  });

  tunnelProcess.on("exit", () => {
    tunnelProcess = null;
    tunnelAddress = null;
    broadcastStatus();
  });

  broadcastStatus();
}

function stopTunnel() {
  if (!tunnelProcess) return;
  tunnelProcess.kill();
  tunnelProcess = null;
  tunnelAddress = null;
  broadcastStatus();
}

function initRPC() {
  if (DISCORD_CLIENT_ID.startsWith("YOUR_")) return;
  try {
    const { Client } = require("@xhayper/discord-rpc");
    rpc = new Client({ clientId: DISCORD_CLIENT_ID });
    rpc.on("ready", () => {
      rpcReady = true;
      updatePresence();
    });
    rpc.on("disconnected", () => {
      rpcReady = false;
    });
    rpc.login().catch(() => {
      rpc = null;
    });
  } catch {
    rpc = null;
  }
}

function updatePresence() {
  if (!rpc || !rpcReady) return;
  try {
    if (serverProcess && serverStartedAt) {
      rpc.setActivity({
        details: `CraftMind ile ${serverVersion} Sunucusunu Yönetiyor`,
        startTimestamp: serverStartedAt,
        largeImageKey: "craftmind",
        largeImageText: "CraftMind",
      });
    } else {
      rpc.setActivity({
        details: "CraftMind",
        state: "Sunucu kapalı",
        largeImageKey: "craftmind",
        largeImageText: "CraftMind",
      });
    }
  } catch {}
}

function currentStatus() {
  return {
    running: !!serverProcess,
    version: serverVersion,
    tunnel: tunnelAddress,
    tunnelRunning: !!tunnelProcess,
    ramGb: Number(TOTAL_RAM_GB.toFixed(1)),
    lowRam: LOW_RAM,
    serverExists: fs.existsSync(jarPath()),
  };
}

function broadcastStatus() {
  mainWindow?.webContents.send("status:update", currentStatus());
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#09090b",
    title: "CraftMind",
    icon: iconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));

  mainWindow.on("close", (e) => {
    if (!isQuitting && settings.hideToTray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(iconPath()));
  tray.setToolTip("CraftMind");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Göster", click: () => mainWindow.show() },
      { label: "Sunucuyu Durdur", click: () => stopServer() },
      { type: "separator" },
      {
        label: "Çıkış",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on("double-click", () => mainWindow.show());
}

function registerIPC() {
  ipcMain.handle("system:info", () => ({
    ramGb: Number(TOTAL_RAM_GB.toFixed(1)),
    lowRam: LOW_RAM,
    appVersion: app.getVersion(),
  }));

  ipcMain.handle("status:get", () => currentStatus());

  ipcMain.handle("settings:get", () => settings);

  ipcMain.handle("settings:set", (_e, patch) => {
    settings = {
      ...settings,
      telemetry: !!patch.telemetry,
      hideToTray: !!patch.hideToTray,
    };
    saveSettings();
    return settings;
  });

  ipcMain.handle("ai:prompt", async (_e, prompt) => {
    const text = String(prompt ?? "").trim().slice(0, 500);
    if (!text) throw new Error("Boş istek");
    const result = await callAI(text);
    await applyAI(result);
    return result;
  });

  ipcMain.handle("server:start", () => {
    startServer();
    return currentStatus();
  });

  ipcMain.handle("server:stop", () => {
    stopServer();
    return currentStatus();
  });

  ipcMain.handle("server:command", (_e, cmd) => {
    sendCommand(String(cmd));
    return true;
  });

  ipcMain.handle("tunnel:toggle", () => {
    tunnelProcess ? stopTunnel() : startTunnel();
    return currentStatus();
  });

  ipcMain.handle("log:read", () => readActionLog(20000));

  ipcMain.handle("plugins:list", () => listPlugins());

  ipcMain.handle("external:open", (_e, key) => {
    const urls = { hosting: HOSTING_URL, ai: AI_PARTNER_URL, support: SUPPORT_URL };
    if (urls[key]) shell.openExternal(urls[key]);
  });
}

function boot() {
  loadSettings();
  loadMeta();
  registerIPC();
  createWindow();
  createTray();
  initRPC();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(boot);

  app.on("activate", () => mainWindow?.show());

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" && !settings.hideToTray) app.quit();
  });

  app.on("before-quit", () => {
    isQuitting = true;
    stopServer();
    stopTunnel();
  });
}
