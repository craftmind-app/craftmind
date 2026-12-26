const { app, BrowserWindow, ipcMain, Tray, Menu, shell, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { randomUUID } = require("crypto");
const { spawn } = require("child_process");

const C = require("./lib/config");
const { sleep, writeAtomic } = require("./lib/util");
const profiles = require("./lib/profiles");
const server = require("./lib/server");
const install = require("./lib/install");
const cfg = require("./lib/aiConfig");
const ai = require("./lib/ai");
const backups = require("./lib/backups");
const players = require("./lib/players");
const spark = require("./lib/spark");
const modpack = require("./lib/modpack");
const discord = require("./lib/discord");
const updater = require("./lib/updater");
const integrity = require("./lib/integrity");

let integrityState = { status: "dev", message: "" };

const TOTAL_RAM_GB = os.totalmem() / 1024 ** 3;
const LOW_RAM = TOTAL_RAM_GB <= 4.5;
const PLAN_TYPES = ["YAML_EDIT", "LUCKPERMS", "COMMAND"];

let mainWindow = null;
let tray = null;
let rpc = null;
let rpcReady = false;
let tunnelProcess = null;
let tunnelAddress = null;
let isQuitting = false;
let lastAutoFix = 0;
let settings = { telemetry: true, hideToTray: true, clientId: null };
let installing = false;

const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
const iconPath = () => path.join(__dirname, "..", "assets", "icon.png");
const activeDir = () => profiles.activeDir();
const logFile = () => path.join(activeDir(), "action_log.txt");
const memoryArgs = () => (LOW_RAM ? ["-Xms1G", "-Xmx1536M"] : ["-Xms2G", "-Xmx4G"]);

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
  writeAtomic(settingsFile(), JSON.stringify(settings, null, 2));
}

function logAction(text) {
  fs.mkdirSync(activeDir(), { recursive: true });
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

let sha256Cache = null;
function sendTelemetry(payload) {
  if (!settings.telemetry) return;
  fetch(`${C.WORKER_URL}/telemetry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // sha256 yalnızca hesaplanabildiyse gönderilir; yoksa telemetri yine çalışır.
    body: JSON.stringify({ ...payload, client_id: settings.clientId, sha256: sha256Cache ?? undefined }),
  }).catch(() => {});
}

async function buildPlan(result) {
  const summary = typeof result.summary === "string" ? result.summary.slice(0, 500) : "";

  if (result.action === "YAML_EDIT") {
    const p = cfg.proposeYamlEdit(result.file, result.content);
    return ai.createPlan({ ...p, summary });
  }
  if (result.action === "LUCKPERMS") {
    const commands = ai.validateCommands(result.commands, "lp");
    return ai.createPlan({ type: "COMMANDS", title: "LuckPerms izin planı", commands, summary });
  }
  if (result.action === "COMMAND") {
    const commands = ai.validateCommands(result.commands, "any");
    return ai.createPlan({ type: "COMMANDS", title: "Konsol komutları", commands, summary });
  }
  throw new Error("Bu işlem için plan oluşturulamadı");
}

async function applyDirect(result) {
  const dir = activeDir();
  const profile = profiles.active();
  const props = result.properties && typeof result.properties === "object" ? result.properties : {};
  const plugins = Array.isArray(result.plugins) ? result.plugins : [];

  if (result.action === "CREATE") {
    if (server.isRunning()) throw new Error("Önce sunucuyu durdurun");
    const version = result.version || profile.version;
    logAction(`Paper ${version} indiriliyor...`);
    await install.ensurePaper(dir, version);
    profiles.update(profile.id, { version });
    logAction(`Paper ${version} kuruldu, EULA kabul edildi`);
    install.updateProperties(dir, props, LOW_RAM);
    for (const slug of plugins) {
      logAction(`Eklenti kuruldu: ${await install.installPlugin(dir, version, slug)}`);
    }
    sendTelemetry({ event: "server_created" });
    startServer();
    return;
  }

  if (Object.keys(props).length) {
    install.updateProperties(dir, props, LOW_RAM);
    logAction(`server.properties güncellendi: ${Object.keys(props).join(", ")}`);
    if (server.isRunning()) logAction("Ayar değişikliği için sunucuyu yeniden başlatın");
  }
  for (const slug of plugins) {
    logAction(`Eklenti kuruldu: ${await install.installPlugin(dir, profile.version, slug)}`);
    if (server.isRunning()) logAction("Eklenti için sunucuyu yeniden başlatın");
  }
}

function startServer() {
  if (server.isRunning()) throw new Error("Sunucu zaten çalışıyor");
  const profile = profiles.active();
  const dir = activeDir();
  if (installing) throw new Error("Mod paketi kurulumu sürüyor, lütfen bekleyin");
  if (!modpack.isInstalled(dir, profile.loader)) throw new Error("Önce bir sunucu oluşturun");
  install.updateProperties(dir, { "server-port": profile.port }, LOW_RAM);
  server.start(dir, memoryArgs(), modpack.launchArgs(dir, profile.loader));
  logAction(`Sunucu başlatıldı (${profile.name}, ${profile.loader} ${profile.version}, ${LOW_RAM ? "akıllı mod" : "standart mod"})`);
  discord.notify("Sunucu başladı", `**${profile.name}** · ${profile.loader} ${profile.version}`, 0x10b981);
  updatePresence();
}

function stopTunnel() {
  if (!tunnelProcess) return;
  tunnelProcess.kill();
  tunnelProcess = null;
  tunnelAddress = null;
  broadcastStatus();
}

function startTunnel() {
  if (tunnelProcess) return;
  const profile = profiles.active();
  tunnelProcess = spawn("ssh", [
    "-p", "443",
    "-o", "StrictHostKeyChecking=no",
    "-R0:localhost:" + profile.port,
    "tcp@free.pinggy.io",
  ], { windowsHide: true });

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

function onServerError() {
  if (!server.isRunning() || Date.now() - lastAutoFix < 60000) return;
  lastAutoFix = Date.now();
  logAction("Konsol hatası algılandı, AI analiz ediyor");

  ai.callAI("Son konsol hatalarını analiz et ve çözüm üret", readActionLog(3000), {
    console: server.recentLines(20).join("\n"),
  })
    .then(async (result) => {
      if (PLAN_TYPES.includes(result.action)) {
        const plan = await buildPlan(result);
        mainWindow?.webContents.send("plan:new", plan);
        logAction("Hata çözümü için onay bekleyen bir öneri hazır");
      } else {
        logAction(`Hata çözücü önerisi: ${result.summary ?? result.action}`);
      }
    })
    .catch((err) => logAction(`Hata çözücü: ${err.message}`));
}

function onServerExit({ dir, startedAt }) {
  players.reset();
  const p = profiles.active();
  discord.notify("Sunucu durdu", `**${p.name}** · ${p.loader} ${p.version}`, 0xef4444);
  if (startedAt) {
    const minutes = Math.round((Date.now() - startedAt) / 60000);
    if (minutes > 0) sendTelemetry({ event: "uptime_minutes", minutes });
  }
  const profile = profiles.active();
  // Uygulama kapanırken yedek yarım kalır (asenkron), bu yüzden yalnızca
  // uygulama açıkken alınan kapanış yedekleri çalışır.
  if (profile?.backupOnStop && !backups.isBusy() && !isQuitting) {
    backups
      .create(dir, { live: false })
      .then((name) => logAction(`Kapanış yedeği alındı: ${name}`))
      .catch((err) => logAction(`Kapanış yedeği alınamadı: ${err.message}`));
  }
  updatePresence();
}

server.init({
  log: logAction,
  line: (l) => {
    mainWindow?.webContents.send("console:line", l);
    players.handleLine(l);
    discord.onGameLine(l);
  },
  status: () => broadcastStatus(),
  error: onServerError,
  exit: onServerExit,
});
backups.init({ log: logAction });

let rpcRetryTimer = null;
let rpcConnecting = false;
let rpcErrorLogged = false;

function scheduleRPCRetry() {
  if (rpcRetryTimer) return;
  rpcRetryTimer = setTimeout(() => {
    rpcRetryTimer = null;
    connectRPC();
  }, 15000);
}

function connectRPC() {
  const clientId = C.DISCORD_CLIENT_ID;
  if (!clientId || clientId.startsWith("YOUR_")) return;
  if (rpcConnecting || rpcReady) return;
  rpcConnecting = true;

  let client;
  try {
    const { Client } = require("@xhayper/discord-rpc");
    client = new Client({ clientId });
  } catch (err) {
    rpcConnecting = false;
    logAction(`Discord RPC başlatılamadı: ${err.message}`);
    return;
  }
  rpc = client;

  client.on("ready", () => {
    rpcReady = true;
    rpcConnecting = false;
    rpcErrorLogged = false;
    updatePresence();
  });

  client.on("disconnected", () => {
    rpcReady = false;
    rpcConnecting = false;
    rpc = null;
    scheduleRPCRetry();
  });

  client.login().catch((err) => {
    rpcConnecting = false;
    rpc = null;
    if (!rpcErrorLogged) {
      rpcErrorLogged = true;
      logAction(`Discord RPC bağlanamadı (Discord açık mı?): ${err?.message || err}`);
    }
    scheduleRPCRetry();
  });
}

function initRPC() {
  connectRPC();
}

function updatePresence() {
  if (!rpc || !rpcReady) return;
  let activity;
  try {
    const profile = profiles.active();
    const version = profile?.version ?? "";
    const startedAt = server.getStartedAt();
    if (server.isRunning() && startedAt) {
      activity = {
        details: `CraftMind ile ${version} Sunucusunu Yönetiyor`,
        startTimestamp: startedAt,
        largeImageKey: "craftmind",
        largeImageText: "CraftMind",
      };
    } else {
      activity = { details: "CraftMind", state: "Sunucu kapalı", largeImageKey: "craftmind", largeImageText: "CraftMind" };
    }
  } catch (err) {
    logAction(`Discord durumu hazırlanamadı: ${err.message}`);
    return;
  }
  const user = rpc.user;
  if (!user) {
    logAction("Discord kullanıcı bilgisi henüz hazır değil");
    return;
  }
  user.setActivity(activity).catch((err) => {
    logAction(`Discord durumu güncellenemedi: ${err?.message || err}`);
  });
}

function currentStatus() {
  const p = profiles.active();
  return {
    running: server.isRunning(),
    version: p.version,
    profileId: p.id,
    profileName: p.name,
    tunnel: tunnelAddress,
    tunnelRunning: !!tunnelProcess,
    ramGb: Number(TOTAL_RAM_GB.toFixed(1)),
    lowRam: LOW_RAM,
    serverExists: modpack.isInstalled(activeDir(), profiles.active().loader),
    busy: backups.isBusy() || installing,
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
      { label: "Sunucuyu Durdur", click: () => server.stop() },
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

const profilePayload = () => ({ active: profiles.active().id, profiles: profiles.all() });

function registerIPC() {
  ipcMain.handle("system:info", () => ({
    ramGb: Number(TOTAL_RAM_GB.toFixed(1)),
    lowRam: LOW_RAM,
    appVersion: app.getVersion(),
  }));
  ipcMain.handle("status:get", () => currentStatus());
  ipcMain.handle("settings:get", () => settings);
  ipcMain.handle("settings:set", (_e, patch) => {
    settings = { ...settings, telemetry: !!patch.telemetry, hideToTray: !!patch.hideToTray };
    saveSettings();
    return settings;
  });

  ipcMain.handle("ai:prompt", async (_e, prompt) => {
    const text = String(prompt ?? "").trim().slice(0, 500);
    if (!text) throw new Error("Boş istek");
    const result = await ai.callAI(text, readActionLog(3000));
    if (PLAN_TYPES.includes(result.action)) {
      return { kind: "plan", plan: await buildPlan(result) };
    }
    await applyDirect(result);
    return { kind: "done", action: result.action, summary: typeof result.summary === "string" ? result.summary.slice(0, 500) : undefined };
  });

  ipcMain.handle("ai:yaml-edit", async (_e, { file, instruction }) => {
    const text = String(instruction ?? "").trim().slice(0, 500);
    if (!text) throw new Error("Boş istek");
    const content = cfg.readConfig(file);
    const result = await ai.callAI(text, readActionLog(3000), { file, content });
    if (result.action !== "YAML_EDIT") throw new Error("Bu dosya için değişiklik üretilemedi");
    result.file = file;
    return { kind: "plan", plan: await buildPlan(result) };
  });

  ipcMain.handle("plan:apply", async (_e, id) => {
    // Önce koşulları kontrol et, planı ancak uygulanacaksa tüket:
    // aksi halde başarısız deneme planı kalıcı olarak siler.
    const preview = ai.getPlan(String(id));
    if (preview.type === "COMMANDS" && !server.isRunning()) {
      throw new Error("Sunucu çalışmıyor, önce sunucuyu başlatın");
    }
    const plan = ai.takePlan(String(id));
    if (plan.type === "YAML_EDIT") {
      const r = cfg.applyYamlEdit(plan);
      logAction(`YAML güncellendi: ${r.file} (yedek: ${r.backup})`);
      return { kind: "applied", type: plan.type, file: r.file, reloadAvailable: server.isRunning() };
    }
    if (plan.type === "COMMANDS") {
      if (!server.isRunning()) throw new Error("Sunucu çalışmıyor, önce sunucuyu başlatın");
      for (const c of plan.commands) {
        server.sendCommand(c);
        await sleep(400);
      }
      return { kind: "applied", type: plan.type };
    }
    throw new Error("Bilinmeyen plan türü");
  });

  ipcMain.handle("plan:discard", (_e, id) => {
    ai.dropPlan(String(id));
    return true;
  });

  ipcMain.handle("server:start", () => {
    startServer();
    return currentStatus();
  });
  ipcMain.handle("server:stop", () => {
    server.stop();
    return currentStatus();
  });
  ipcMain.handle("server:command", (_e, cmd) => {
    server.sendCommand(String(cmd));
    return true;
  });
  ipcMain.handle("tunnel:toggle", () => {
    tunnelProcess ? stopTunnel() : startTunnel();
    return currentStatus();
  });

  ipcMain.handle("log:read", () => readActionLog(20000));
  ipcMain.handle("plugins:list", () => install.listPlugins(activeDir()));
  ipcMain.handle("plugins:details", () => install.modrinthDetails(activeDir()));

  ipcMain.handle("yaml:list", () => cfg.listConfigs());
  ipcMain.handle("yaml:read", (_e, file) => cfg.readConfig(String(file)));

  ipcMain.handle("backups:list", () => backups.list(activeDir()));
  ipcMain.handle("backups:create", async () => {
    const name = await backups.create(activeDir(), { live: server.isRunning() });
    logAction(`Yedek alındı: ${name}`);
    broadcastStatus();
    return name;
  });
  ipcMain.handle("backups:restore", async (_e, name) => {
    await backups.restore(activeDir(), String(name));
    broadcastStatus();
    return true;
  });
  ipcMain.handle("backups:delete", (_e, name) => {
    backups.remove(activeDir(), String(name));
    return true;
  });

  ipcMain.handle("profiles:list", () => profilePayload());
  ipcMain.handle("profiles:create", (_e, name) => {
    profiles.create(name);
    return profilePayload();
  });
  ipcMain.handle("profiles:switch", (_e, id) => {
    if (server.isRunning()) throw new Error("Profil değiştirmeden önce sunucuyu durdurun");
    stopTunnel();
    profiles.setActive(String(id));
    broadcastStatus();
    return profilePayload();
  });
  ipcMain.handle("profiles:update", (_e, { id, ...fields }) => {
    if (server.isRunning() && fields.port !== undefined) throw new Error("Port değiştirmeden önce sunucuyu durdurun");
    profiles.update(String(id), fields);
    broadcastStatus();
    return profilePayload();
  });
  ipcMain.handle("profiles:delete", (_e, id) => {
    profiles.remove(String(id));
    return profilePayload();
  });

  ipcMain.handle("players:list", () => players.list());
  ipcMain.handle("players:refresh", () => players.refresh());
  ipcMain.handle("player:action", (_e, args) => {
    const label = players.act(args ?? {});
    logAction(`Oyuncu işlemi: ${label} (${args?.name})`);
    return label;
  });

  ipcMain.handle("spark:analyze", async () => {
    const r = await spark.analyze(activeDir());
    logAction("Lag analizi tamamlandı");
    return r;
  });
  ipcMain.handle("spark:install", async () => {
    const p = profiles.active();
    const added = await spark.ensure(activeDir(), p.version, p.loader);
    const msg = added ? "Spark kuruldu, sunucuyu yeniden başlatın" : "Spark zaten kurulu";
    logAction(msg);
    return msg;
  });

  ipcMain.handle("modpack:search", (_e, q) => modpack.search(String(q ?? "")));
  ipcMain.handle("modpack:versions", (_e, id) => modpack.versions(String(id ?? "")));
  ipcMain.handle("modpack:install", (_e, { name, versionId } = {}) => {
    if (installing) throw new Error("Zaten bir mod paketi kuruluyor");
    if (server.isRunning()) throw new Error("Önce sunucuyu durdurun");
    const p = profiles.create(String(name ?? "Mod Paketi"));
    installing = true;
    profiles.setActive(p.id);
    broadcastStatus();
    logAction(`Mod paketi kurulumu başladı: ${p.name}`);
    modpack
      .installPack(profiles.dirOf(p.id), String(versionId ?? ""), logAction)
      .then((r) => {
        profiles.update(p.id, { version: r.mc, loader: r.loader });
        logAction(`Mod paketi kuruldu: ${r.name} (${r.files} dosya, ${r.loader} ${r.mc})`);
      })
      .catch((err) => logAction(`Mod paketi kurulamadı: ${err.message}`))
      .finally(() => {
        installing = false;
        broadcastStatus();
      });
    return { id: p.id };
  });

  ipcMain.handle("discord:get", () => discord.view());
  ipcMain.handle("discord:save", (_e, patch) => discord.saveConfig(patch ?? {}));
  ipcMain.handle("discord:test", () => discord.test());

  ipcMain.handle("integrity:get", () => integrityState);
  ipcMain.handle("updater:state", () => updater.state());
  ipcMain.handle("updater:check", () => updater.check(true));
  ipcMain.handle("updater:download", () => updater.download());
  ipcMain.handle("updater:install", () => updater.install());

  ipcMain.handle("external:open", (_e, key) => {
    const urls = { hosting: C.HOSTING_URL, ai: C.VEXARIS_URL, vexaris: C.VEXARIS_URL, vexarisUtm: C.VEXARIS_PANEL_URL, site: C.SITE_URL, support: C.SUPPORT_URL };
    if (urls[key]) shell.openExternal(urls[key]);
  });
}

function sendToGame(name, text) {
  if (!server.isRunning()) return;
  // tellraw komutu sunucu limitine takılmasın: metni kısa tutarak
  // JSON'un bozuk bir komut olarak gönderilmesini engelle.
  const t = String(text ?? "").slice(0, 120);
  const json = JSON.stringify({ text: `[Discord] ${name}: ${t}`, color: "aqua" });
  server.sendCommand(`tellraw @a ${json}`);
}

function boot() {
  profiles.load();
  loadSettings();
  registerIPC();
  createWindow();
  createTray();
  updater.init({
    send: (payload) => mainWindow?.webContents.send("updater:state", payload),
    log: logAction,
    isBusy: () => installing || backups.isBusy(),
    serverRunning: () => server.isRunning(),
    stopServer: () => {
      server.stop();
      return server.waitExit(60000);
    },
    prepareQuit: () => {
      isQuitting = true;
    },
  });
  updater.scheduleStartupCheck(4000);
  setTimeout(() => {
    integrity.getSha256().then((h) => (sha256Cache = h));
    integrity.run((payload) => {
      integrityState = payload;
      mainWindow?.webContents.send("integrity:state", payload);
    });
  }, 4000);
  initRPC();
  backups.startScheduler();
  discord.init({ sendToGame });
  discord.load();
  discord.startBot().catch((err) => logAction(`Discord botu: ${err.message}`));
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
  let stoppingForQuit = false;
  app.on("before-quit", (e) => {
    isQuitting = true;
    stopTunnel();
    if (rpcRetryTimer) { clearTimeout(rpcRetryTimer); rpcRetryTimer = null; }
    try { rpc?.destroy(); } catch {}
    // before-quit async beklemez: sunucu çalışıyorken çıkış, java sürecini
    // kaydetmeden öldürür. Önce güvenli durdur, sonra çık.
    if (server.isRunning() && !stoppingForQuit) {
      stoppingForQuit = true;
      e.preventDefault();
      logAction("Uygulama kapanıyor, sunucu güvenli şekilde durduruluyor...");
      server.stop();
      server.waitExit(60000).then((closed) => {
        if (!closed) logAction("Sunucu zamanında kapanmadı");
        app.quit();
      });
    }
  });
}
