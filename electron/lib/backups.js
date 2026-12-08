const fs = require("fs");
const path = require("path");
const archiver = require("archiver");
const AdmZip = require("adm-zip");
const server = require("./server");
const profiles = require("./profiles");
const { stamp } = require("./util");

const WORLDS = ["world", "world_nether", "world_the_end"];
const NAME_RE = /^[\w.-]+\.zip$/;

let busy = false;
let logFn = () => {};
let lastAuto = 0;

const isBusy = () => busy;
const backupsDir = (dir) => path.join(dir, "backups");
const worldsIn = (dir) => WORLDS.filter((w) => fs.existsSync(path.join(dir, w)));

function assertName(name) {
  if (typeof name !== "string" || !NAME_RE.test(name) || name.includes("..")) throw new Error("Geçersiz yedek adı");
}

function list(dir) {
  let files = [];
  try {
    files = fs.readdirSync(backupsDir(dir));
  } catch {
    return [];
  }
  return files
    .filter((f) => NAME_RE.test(f))
    .map((f) => {
      try {
        const st = fs.statSync(path.join(backupsDir(dir), f));
        return { name: f, size: st.size, createdAt: st.mtimeMs };
      } catch {
        // readdir ile stat arasında silinmiş olabilir; listeyi düşürmesin.
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt);
}

function zipWorlds(dir, worlds, target) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(target);
    const arc = archiver("zip", { zlib: { level: 6 } });
    out.on("close", resolve);
    out.on("error", reject);
    arc.on("error", reject);
    arc.pipe(out);
    for (const w of worlds) arc.directory(path.join(dir, w), w);
    arc.finalize();
  });
}

async function snapshot(dir, label, live) {
  const worlds = worldsIn(dir);
  if (!worlds.length) throw new Error("Yedeklenecek dünya bulunamadı");

  const outDir = backupsDir(dir);
  fs.mkdirSync(outDir, { recursive: true });
  const name = `${label}${stamp()}.zip`;
  const target = path.join(outDir, name);
  const part = target + ".part";

  try {
    if (live) {
      server.sendCommand("save-off");
      server.sendCommand("save-all flush");
      await server.waitFor(/Saved the game|Saved the world/i, 120000).catch(() => {});
    }
    await zipWorlds(dir, worlds, part);
    fs.renameSync(part, target);
  } catch (err) {
    fs.rmSync(part, { force: true });
    throw err;
  } finally {
    if (live && server.isRunning()) {
      try {
        server.sendCommand("save-on");
      } catch {}
    }
  }
  return name;
}

function prune(dir, keep) {
  const backups = list(dir).filter((b) => b.name.startsWith("backup-"));
  for (const b of backups.slice(keep)) fs.rmSync(path.join(backupsDir(dir), b.name), { force: true });
}

async function create(dir, { live = false } = {}) {
  if (busy) throw new Error("Başka bir yedekleme veya geri yükleme sürüyor");
  busy = true;
  try {
    const name = await snapshot(dir, "backup-", live);
    prune(dir, profiles.active()?.backupKeep ?? 20);
    return name;
  } finally {
    busy = false;
  }
}

async function restore(dir, name) {
  assertName(name);
  const zipPath = path.join(backupsDir(dir), name);
  if (!fs.existsSync(zipPath)) throw new Error("Yedek bulunamadı");
  if (busy) throw new Error("Başka bir yedekleme veya geri yükleme sürüyor");

  busy = true;
  try {
    if (server.isRunning()) {
      logFn("Geri yükleme için sunucu durduruluyor...");
      server.stop();
      const closed = await server.waitExit(120000);
      if (!closed) throw new Error("Sunucu zamanında kapanmadı, geri yükleme iptal edildi");
    }

    const zip = new AdmZip(zipPath);
    for (const e of zip.getEntries()) {
      const n = e.entryName.replace(/\\/g, "/");
      const top = n.split("/")[0];
      if (n.startsWith("/") || n.split("/").includes("..") || !WORLDS.includes(top)) {
        throw new Error("Yedek dosyası güvenli değil, geri yükleme iptal edildi");
      }
    }

    if (worldsIn(dir).length) await snapshot(dir, "pre-restore-", false);
    for (const w of WORLDS) fs.rmSync(path.join(dir, w), { recursive: true, force: true });
    zip.extractAllTo(dir, true);
    logFn(`Yedek geri yüklendi: ${name}`);
  } finally {
    busy = false;
  }
}

function remove(dir, name) {
  assertName(name);
  fs.rmSync(path.join(backupsDir(dir), name), { force: true });
}

function startScheduler() {
  setInterval(async () => {
    try {
      const p = profiles.active();
      if (!p || !p.autoBackupMinutes || !server.isRunning() || busy) {
        lastAuto = Date.now();
        return;
      }
      if (Date.now() - lastAuto < p.autoBackupMinutes * 60000) return;
      lastAuto = Date.now();
      const name = await create(profiles.activeDir(), { live: true });
      logFn(`Otomatik yedek alındı: ${name}`);
    } catch (err) {
      logFn(`Otomatik yedek hatası: ${err.message}`);
    }
  }, 60000);
}

function init(h) {
  if (h?.log) logFn = h.log;
}

module.exports = { init, list, create, restore, remove, isBusy, startScheduler };
