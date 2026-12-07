const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const YAML = require("yaml");
const profiles = require("./profiles");
const { writeAtomic } = require("./util");

const MAX_BYTES = 512 * 1024;
const MAX_DIFF_CELLS = 4_000_000;
const pluginsDir = () => path.join(profiles.activeDir(), "plugins");
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");

function safeResolve(rel) {
  const base = path.resolve(pluginsDir());
  const full = path.resolve(base, String(rel ?? ""));
  if (!full.startsWith(base + path.sep)) throw new Error("Geçersiz dosya yolu");
  if (!/\.ya?ml$/i.test(full)) throw new Error("Yalnızca .yml dosyaları düzenlenebilir");
  return full;
}

function listConfigs() {
  const base = pluginsDir();
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (/\.ya?ml$/i.test(e.name)) out.push(path.relative(base, full).split(path.sep).join("/"));
    }
  };
  walk(base, 0);
  return out.sort();
}

function readConfig(rel) {
  const full = safeResolve(rel);
  if (!fs.existsSync(full)) throw new Error("Dosya bulunamadı");
  if (fs.statSync(full).size > MAX_BYTES) throw new Error("Dosya çok büyük (512 KB sınırı)");
  return fs.readFileSync(full, "utf8");
}

function checkYaml(text) {
  if (!text.trim()) throw new Error("Boş YAML içeriği");
  const doc = YAML.parseDocument(text);
  if (doc.errors.length) throw new Error("YAML hatası: " + doc.errors[0].message.split("\n")[0]);
}

function lineDiff(a, b) {
  const A = a.split("\n");
  const B = b.split("\n");
  const n = A.length;
  const m = B.length;
  if (n * m > MAX_DIFF_CELLS) {
    return [...A.map((s) => ({ t: "del", s })), ...B.map((s) => ({ t: "add", s }))];
  }
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      out.push({ t: "same", s: A[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ t: "del", s: A[i++] });
    } else {
      out.push({ t: "add", s: B[j++] });
    }
  }
  while (i < n) out.push({ t: "del", s: A[i++] });
  while (j < m) out.push({ t: "add", s: B[j++] });
  return out;
}

function proposeYamlEdit(rel, newContent) {
  const full = safeResolve(rel);
  const before = readConfig(rel).replace(/\r\n/g, "\n");
  const after = String(newContent ?? "").replace(/\r\n/g, "\n");
  checkYaml(after);
  if (before === after) throw new Error("AI bir değişiklik üretmedi (içerik aynı)");
  const diff = lineDiff(before, after);
  return {
    type: "YAML_EDIT",
    file: path.relative(pluginsDir(), full).split(path.sep).join("/"),
    beforeHash: hash(before),
    after,
    diff,
    stats: {
      add: diff.filter((d) => d.t === "add").length,
      del: diff.filter((d) => d.t === "del").length,
    },
  };
}

function applyYamlEdit(plan) {
  const full = safeResolve(plan.file);
  const current = readConfig(plan.file).replace(/\r\n/g, "\n");
  if (hash(current) !== plan.beforeHash) throw new Error("Dosya bu arada değişti, lütfen isteği yeniden gönderin");
  checkYaml(plan.after);
  fs.copyFileSync(full, full + ".bak");
  writeAtomic(full, plan.after);
  return { file: plan.file, backup: plan.file + ".bak" };
}

module.exports = { listConfigs, readConfig, proposeYamlEdit, applyYamlEdit };
