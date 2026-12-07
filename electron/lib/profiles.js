const { app } = require("electron");
const fs = require("fs");
const path = require("path");
const { DEFAULT_VERSION, SERVER_PORT } = require("./config");
const { writeAtomic } = require("./util");

let data = null;
const root = () => app.getPath("userData");
const indexFile = () => path.join(root(), "profiles.json");
const serversRoot = () => path.join(root(), "servers");
const dirOf = (id) => path.join(serversRoot(), id);

function newProfile(id, name, version = DEFAULT_VERSION) {
  return { id, name, version, loader: "paper", port: SERVER_PORT, autoBackupMinutes: 0, backupKeep: 20, backupOnStop: false };
}

function readVersionMeta(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "craftmind.json"), "utf8")).version || DEFAULT_VERSION;
  } catch {
    return DEFAULT_VERSION;
  }
}

function migrateLegacy() {
  const legacy = path.join(root(), "server");
  if (!fs.existsSync(legacy)) return null;
  const version = readVersionMeta(legacy);
  fs.mkdirSync(serversRoot(), { recursive: true });
  fs.renameSync(legacy, dirOf("default"));
  return { active: "default", profiles: [newProfile("default", "Varsayılan Sunucu", version)] };
}

function save() {
  fs.mkdirSync(root(), { recursive: true });
  writeAtomic(indexFile(), JSON.stringify(data, null, 2));
}

function load() {
  try {
    data = JSON.parse(fs.readFileSync(indexFile(), "utf8"));
  } catch {
    data = null;
  }
  if (!data || !Array.isArray(data.profiles) || !data.profiles.length) {
    data = migrateLegacy() ?? { active: "default", profiles: [newProfile("default", "Varsayılan Sunucu")] };
  }
  for (const p of data.profiles) p.loader = p.loader || "paper";
  for (const p of data.profiles) fs.mkdirSync(dirOf(p.id), { recursive: true });
  if (!data.profiles.find((p) => p.id === data.active)) data.active = data.profiles[0].id;
  save();
}

const all = () => data.profiles;
const active = () => data.profiles.find((p) => p.id === data.active);
const activeDir = () => dirOf(data.active);

function sanitizeName(name) {
  const v = String(name ?? "").trim().slice(0, 32);
  if (!v) throw new Error("Profil adı boş olamaz");
  return v;
}

const FIELDS = {
  name: sanitizeName,
  version: (v) => {
    if (!/^\d+\.\d+(\.\d+)?$/.test(String(v))) throw new Error("Geçersiz sürüm");
    return String(v);
  },
  port: (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1024 || n > 65535) throw new Error("Port 1024-65535 arasında olmalı");
    return n;
  },
  autoBackupMinutes: (v) => {
    const n = Number(v);
    if (![0, 15, 30, 60, 120].includes(n)) throw new Error("Geçersiz yedekleme aralığı");
    return n;
  },
  backupKeep: (v) => {
    const n = Math.round(Number(v));
    if (!(n >= 1 && n <= 200)) throw new Error("Saklanacak yedek sayısı 1-200 arasında olmalı");
    return n;
  },
  backupOnStop: (v) => !!v,
  loader: (v) => {
    if (!["paper", "fabric", "forge", "neoforge"].includes(v)) throw new Error("Geçersiz yükleyici");
    return v;
  },
};

function create(name) {
  const id = "p" + Date.now().toString(36);
  const p = newProfile(id, sanitizeName(name));
  data.profiles.push(p);
  fs.mkdirSync(dirOf(id), { recursive: true });
  save();
  return p;
}

function setActive(id) {
  if (!data.profiles.find((p) => p.id === id)) throw new Error("Profil bulunamadı");
  data.active = id;
  save();
  return active();
}

function update(id, patch) {
  const p = data.profiles.find((x) => x.id === id);
  if (!p) throw new Error("Profil bulunamadı");
  for (const [key, value] of Object.entries(patch)) {
    if (FIELDS[key]) p[key] = FIELDS[key](value);
  }
  save();
  return p;
}

function remove(id) {
  if (id === data.active) throw new Error("Aktif profil silinemez");
  if (data.profiles.length <= 1) throw new Error("Son profil silinemez");
  data.profiles = data.profiles.filter((p) => p.id !== id);
  fs.rmSync(dirOf(id), { recursive: true, force: true });
  save();
}

module.exports = { load, all, active, activeDir, dirOf, create, setActive, update, remove };
