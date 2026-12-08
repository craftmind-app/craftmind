const fs = require("fs");
const crypto = require("crypto");
const { app } = require("electron");
const C = require("./config");

// Linux'ta çalışan AppImage'ın SHA256 özeti (GitHub release asset digest'i ile birebir karşılaştırılır).
// Windows'ta kurulu exe, installer ile aynı dosya olmadığı için null döner ve kontrol atlanır.
let localHash;
function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(file)
      .on("data", (d) => h.update(d))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject);
  });
}
async function getSha256() {
  if (localHash !== undefined) return localHash;
  localHash = null;
  const appimage = process.env.APPIMAGE;
  if (!app.isPackaged || !appimage) return localHash;
  try {
    localHash = await hashFile(appimage);
  } catch {
    localHash = null;
  }
  return localHash;
}

const parseVer = (v) => String(v).replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
function isNewer(a, b) {
  const A = parseVer(a);
  const B = parseVer(b);
  for (let i = 0; i < 3; i++) {
    if ((A[i] ?? 0) !== (B[i] ?? 0)) return (A[i] ?? 0) > (B[i] ?? 0);
  }
  return false;
}

const gh = (path) =>
  fetch(`https://api.github.com/repos/${C.GITHUB_REPO}${path}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": C.USER_AGENT },
    signal: AbortSignal.timeout(8000),
  }).then((r) => {
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    return r.json();
  });

// Release'teki SHA256SUMS.txt satırları: "<sha256>  <dosya>  <sürüm>"
function parseSums(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([a-f0-9]{64})\s+\S+\s+(\d+\.\d+\.\d+)\s*$/i);
    if (m) map.set(m[1].toLowerCase(), m[2]);
  }
  return map;
}

async function fetchSums(rel) {
  const asset = (rel.assets || []).find((a) => a.name === "SHA256SUMS.txt");
  if (!asset) throw new Error("SHA256SUMS.txt yok");
  const res = await fetch(asset.browser_download_url, {
    headers: { "User-Agent": C.USER_AGENT },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error("SHA256SUMS indirilemedi");
  return parseSums(await res.text());
}

// Durumlar: dev | ok | update | unofficial | unknown
// Yalnızca "update" ve "unofficial" kullanıcıya uyarı gösterir. Telemetri her durumda çalışır.
async function run(send) {
  const sha = await getSha256();
  if (!sha) return send({ status: "dev", message: "" });

  try {
    const rel = await gh("/releases/latest");
    const latest = String(rel.tag_name).replace(/^v/i, "");
    const sums = await fetchSums(rel);
    const version = sums.get(sha);
    if (!version) {
      return send({
        status: "unofficial",
        latest,
        message: "Sürümünüz çok eski veya orijinal CraftMind kullanmıyorsunuz. En güncel sürümü indirmek için https://craftmind-app.xyz/ adresini ziyaret edin.",
      });
    }
    if (isNewer(latest, version)) {
      return send({
        status: "update",
        latest,
        message: `Sürümünüz eski. v${latest} mevcut; güncel sürümü https://craftmind-app.xyz/ adresinden indirebilirsiniz.`,
      });
    }
    send({ status: "ok", latest, message: "" });
  } catch {
    send({ status: "unknown", message: "" });
  }
}

module.exports = { getSha256, run, isNewer };
