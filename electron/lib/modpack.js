const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const AdmZip = require("adm-zip");
const { fetchJson, downloadTo, writeAtomic } = require("./util");
const { USER_AGENT } = require("./config");

const LAUNCH_FILE = "craftmind-launch.json";
const LOADER_KEYS = { "fabric-loader": "fabric", forge: "forge", neoforge: "neoforge" };
const SUPPORTED = ["fabric", "forge", "neoforge"];
const ALLOWED_HOSTS = ["cdn.modrinth.com"];
const ID_RE = /^[\w-]{1,40}$/;

function isInstalled(dir, loader) {
  if (loader === "fabric") return fs.existsSync(path.join(dir, "fabric-server-launch.jar"));
  if (loader === "forge" || loader === "neoforge") return fs.existsSync(path.join(dir, LAUNCH_FILE));
  return fs.existsSync(path.join(dir, "paper.jar"));
}

function launchArgs(dir, loader) {
  if (loader === "fabric") return ["-jar", "fabric-server-launch.jar", "nogui"];
  if (loader === "forge" || loader === "neoforge") {
    const j = JSON.parse(fs.readFileSync(path.join(dir, LAUNCH_FILE), "utf8"));
    return [...j.args, "nogui"];
  }
  return ["-jar", "paper.jar", "nogui"];
}

function safePath(dir, rel) {
  const base = path.resolve(dir);
  const full = path.resolve(base, String(rel));
  if (!full.startsWith(base + path.sep)) throw new Error(`Güvenli olmayan dosya yolu: ${rel}`);
  return full;
}

async function search(query) {
  const q = String(query ?? "").trim().slice(0, 64);
  if (!q) throw new Error("Arama metni boş");
  const facets = encodeURIComponent(JSON.stringify([["project_type:modpack"]]));
  const r = await fetchJson(`https://api.modrinth.com/v2/search?query=${encodeURIComponent(q)}&facets=${facets}&limit=12`);
  return r.hits.map((h) => ({
    id: h.project_id,
    title: h.title,
    description: h.description || "",
    downloads: h.downloads,
    icon_url: h.icon_url || null,
  }));
}

async function versions(projectId) {
  if (!ID_RE.test(projectId)) throw new Error("Geçersiz paket kimliği");
  const list = await fetchJson(`https://api.modrinth.com/v2/project/${projectId}/version`);
  return list
    .filter((v) => v.loaders.some((l) => SUPPORTED.includes(l)))
    .slice(0, 20)
    .map((v) => ({
      id: v.id,
      name: v.version_number,
      mc: v.game_versions.slice(0, 3).join(", "),
      loaders: v.loaders.join(", "),
    }));
}

function runJava(args, cwd) {
  return new Promise((resolve, reject) => {
    const p = spawn("java", args, { cwd, windowsHide: true });
    p.on("error", reject);
    p.stdout.on("data", () => {});
    p.stderr.on("data", () => {});
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Kurulum hatası (kod ${code})`))));
  });
}

async function installLoader(dir, mc, loader, ver, log) {
  if (loader === "fabric") {
    const installers = await fetchJson("https://meta.fabricmc.net/v2/versions/installer");
    const inst = installers.find((i) => i.stable) ?? installers[0];
    log("Fabric sunucu dosyası indiriliyor...");
    await downloadTo(
      `https://meta.fabricmc.net/v2/versions/loader/${mc}/${ver}/${inst.version}/server/jar`,
      path.join(dir, "fabric-server-launch.jar")
    );
    return;
  }

  const full = loader === "forge" ? `${mc}-${ver}` : ver;
  const url = loader === "forge"
    ? `https://maven.minecraftforge.net/net/minecraftforge/forge/${full}/forge-${full}-installer.jar`
    : `https://maven.neoforged.net/releases/net/neoforged/neoforge/${full}/neoforge-${full}-installer.jar`;

  const installerPath = path.join(dir, "installer.jar");
  log(`${loader} kurucusu indiriliyor...`);
  await downloadTo(url, installerPath);
  log(`${loader} sunucu dosyaları kuruluyor (birkaç dakika sürebilir)...`);
  try {
    await runJava(["-jar", "installer.jar", "--installServer"], dir);
  } finally {
    fs.rmSync(installerPath, { force: true });
    fs.rmSync(installerPath + ".log", { force: true });
  }

  const base = loader === "forge"
    ? `libraries/net/minecraftforge/forge/${full}`
    : `libraries/net/neoforged/neoforge/${full}`;
  const argFile = process.platform === "win32" ? "win_args.txt" : "unix_args.txt";
  const rel = `${base}/${argFile}`;
  if (!fs.existsSync(path.join(dir, rel))) throw new Error(`${loader} kurulumu tamamlanamadı (argüman dosyası yok)`);
  writeAtomic(path.join(dir, LAUNCH_FILE), JSON.stringify({ loader, args: ["@" + rel] }, null, 2));
}

function extractOverrides(zip, dir, prefix) {
  for (const e of zip.getEntries()) {
    const n = e.entryName.replace(/\\/g, "/");
    if (e.isDirectory || !n.startsWith(prefix)) continue;
    const dest = safePath(dir, n.slice(prefix.length));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, e.getData());
  }
}

async function downloadFiles(dir, files, log) {
  let next = 0;
  let done = 0;
  const total = files.length;

  const worker = async () => {
    while (next < files.length) {
      const f = files[next++];
      const url = (f.downloads || [])[0];
      if (!url) throw new Error(`İndirme adresi yok: ${f.path}`);
      const host = new URL(url).hostname;
      if (!ALLOWED_HOSTS.includes(host)) throw new Error(`Güvenilmeyen kaynak: ${host}`);

      const dest = safePath(dir, f.path);
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
      if (!res.ok) throw new Error(`İndirme hatası (${res.status}): ${f.path}`);
      const buf = Buffer.from(await res.arrayBuffer());

      const sha1 = f.hashes?.sha1;
      if (sha1 && crypto.createHash("sha1").update(buf).digest("hex") !== sha1) {
        throw new Error(`Dosya bütünlüğü doğrulanamadı: ${f.path}`);
      }
      writeAtomic(dest, buf);
      done++;
      if (done % 25 === 0 || done === total) log(`Mod dosyaları: ${done}/${total}`);
    }
  };

  await Promise.all(Array.from({ length: Math.min(6, files.length) }, () => worker()));
}

async function installPack(dir, versionId, log) {
  if (!ID_RE.test(versionId)) throw new Error("Geçersiz sürüm");
  fs.mkdirSync(dir, { recursive: true });

  const v = await fetchJson(`https://api.modrinth.com/v2/version/${versionId}`);
  const file = (v.files || []).find((f) => f.primary) ?? (v.files || [])[0];
  if (!file || !file.url) throw new Error("Paket dosyası bulunamadı");

  const tmp = path.join(dir, "_pack.mrpack");
  log("Mod paketi indiriliyor...");
  await downloadTo(file.url, tmp);

  try {
    const zip = new AdmZip(tmp);
    const entry = zip.getEntry("modrinth.index.json");
    if (!entry) throw new Error("Geçersiz .mrpack dosyası");
    const index = JSON.parse(entry.getData().toString("utf8"));

    const deps = index.dependencies || {};
    const mc = deps.minecraft;
    if (!mc) throw new Error("Paket Minecraft sürümü belirtmiyor");
    const key = Object.keys(LOADER_KEYS).find((k) => deps[k]);
    if (!key) throw new Error("Desteklenmeyen mod yükleyici (Fabric, Forge veya NeoForge olmalı)");
    const loader = LOADER_KEYS[key];
    const loaderVer = deps[key];

    log(`${index.name}: Minecraft ${mc}, ${loader} ${loaderVer}`);
    await installLoader(dir, mc, loader, loaderVer, log);
    extractOverrides(zip, dir, "overrides/");
    extractOverrides(zip, dir, "server-overrides/");

    const files = (index.files || []).filter((f) => !(f.env && f.env.server === "unsupported"));
    await downloadFiles(dir, files, log);
    writeAtomic(path.join(dir, "eula.txt"), "eula=true\n");

    return { loader, mc, name: index.name, files: files.length };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

module.exports = { isInstalled, launchArgs, search, versions, installPack };
