const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { fetchJson, downloadTo, writeAtomic } = require("./util");
const { USER_AGENT } = require("./config");

async function ensurePaper(dir, version) {
  if (!/^\d+\.\d+(\.\d+)?$/.test(version)) throw new Error("Geçersiz sürüm");
  fs.mkdirSync(dir, { recursive: true });
  const builds = await fetchJson(`https://fill.papermc.io/v3/projects/paper/versions/${version}/builds`);
  const latest = builds.find((b) => b.channel === "STABLE") ?? builds[0];
  if (!latest) throw new Error(`Paper ${version} için build bulunamadı`);
  const url = latest.downloads?.["server:default"]?.url;
  if (!url) throw new Error(`Paper ${version} için indirilecek dosya yok`);
  await downloadTo(url, path.join(dir, "paper.jar"));
  writeAtomic(path.join(dir, "eula.txt"), "eula=true\n");
}

async function installPlugin(dir, version, slug, loader = "paper") {
  if (!/^[a-z0-9-_]{1,64}$/i.test(slug)) throw new Error(`Geçersiz eklenti adı: ${slug}`);
  const folder = loader === "paper" ? "plugins" : "mods";
  const destDir = path.join(dir, folder);
  fs.mkdirSync(destDir, { recursive: true });
  const loaders = encodeURIComponent(JSON.stringify([loader]));
  const versions = encodeURIComponent(JSON.stringify([version]));
  const list = await fetchJson(`https://api.modrinth.com/v2/project/${slug}/version?loaders=${loaders}&game_versions=${versions}`);
  if (!list.length) throw new Error(`${slug} için ${version} uyumlu sürüm yok`);
  const file = list[0].files.find((f) => f.primary) ?? list[0].files[0];
  const filename = path.basename(file.filename);
  await downloadTo(file.url, path.join(destDir, filename));
  return filename;
}

function listPlugins(dir) {
  const out = [];
  for (const f of ["plugins", "mods"]) {
    try {
      out.push(...fs.readdirSync(path.join(dir, f)).filter((x) => x.endsWith(".jar")));
    } catch {}
  }
  return out;
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha1");
    fs.createReadStream(file)
      .on("data", (d) => h.update(d))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject);
  });
}

// Kurulu jar dosyalarını SHA1 üzerinden Modrinth'te eşleştir:
// ikon, isim, açıklama ve sayfa bağlantısı döner. Eşleşmeyenler yerel kart olur.
async function modrinthDetails(dir) {
  const files = [];
  for (const folder of ["plugins", "mods"]) {
    const base = path.join(dir, folder);
    let entries;
    try {
      entries = fs.readdirSync(base);
    } catch {
      continue;
    }
    for (const name of entries) if (name.endsWith(".jar")) files.push({ name, path: path.join(base, name) });
  }
  if (!files.length) return [];

  const hashes = [];
  for (const f of files) hashes.push(await sha1File(f.path));

  const res = await fetch("https://api.modrinth.com/v2/version_files", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
    body: JSON.stringify({ hashes, algorithm: "sha1" }),
  });
  const byHash = res.ok ? await res.json() : {};

  const projectIds = [...new Set(Object.values(byHash).map((v) => v.project_id).filter(Boolean))];
  let projects = [];
  if (projectIds.length) {
    const pres = await fetch("https://api.modrinth.com/v2/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
      body: JSON.stringify({ ids: projectIds }),
    });
    projects = pres.ok ? await pres.json() : [];
  }
  const byId = new Map(projects.map((p) => [p.id, p]));
  const utm = "?utm_source=craftmind&utm_medium=panel&utm_campaign=plugins";

  return files.map((f, i) => {
    const hit = byHash[hashes[i]];
    const p = hit && byId.get(hit.project_id);
    return {
      file: f.name,
      title: p ? p.title : f.name.replace(/\.jar$/i, ""),
      description: p ? String(p.description || "").slice(0, 160) : "",
      iconUrl: (p && p.icon_url) || null,
      downloads: p ? p.downloads : null,
      url: p ? `https://modrinth.com/${p.project_type}/${p.slug}${utm}` : null,
      source: p ? "modrinth" : "local",
    };
  });
}

function updateProperties(dir, changes, lowRam) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "server.properties");
  const map = new Map();
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const i = line.indexOf("=");
      if (i > 0 && !line.startsWith("#")) map.set(line.slice(0, i), line.slice(i + 1));
    }
  }
  if (lowRam) map.set("view-distance", "6");
  for (const [k, v] of Object.entries(changes ?? {})) map.set(k, String(v));
  writeAtomic(file, [...map].map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
}

module.exports = { ensurePaper, installPlugin, listPlugins, modrinthDetails, updateProperties };
