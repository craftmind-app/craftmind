const fs = require("fs");
const path = require("path");
const { fetchJson, downloadTo, writeAtomic } = require("./util");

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

module.exports = { ensurePaper, installPlugin, listPlugins, updateProperties };
