const crypto = require("crypto");
const { WORKER_URL } = require("./config");
const integrity = require("./integrity");

const ALLOWED_ACTIONS = new Set(["COMMAND", "CREATE", "PROPERTIES", "PLUGINS", "YAML_EDIT", "LUCKPERMS", "REPORT"]);
const PLAN_TTL = 10 * 60 * 1000;
const plans = new Map();

async function callAI(userPrompt, actionLog, context) {
  const sha = await integrity.getSha256();
  const res = await fetch(`${WORKER_URL}/ai`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(sha ? { "X-CraftMind-SHA256": sha } : {}),
    },
    body: JSON.stringify({
      userPrompt: String(userPrompt).slice(0, 500),
      actionLog: String(actionLog ?? "").slice(-6000),
      context,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "AI hatası");
  if (!ALLOWED_ACTIONS.has(data.action)) throw new Error("AI geçersiz bir işlem döndürdü");
  return data;
}

// Namespace'li komutlar da (örn. "minecraft:stop") engeli aşmasın.
const FORBIDDEN = /^(?:[a-z0-9_]+:)?(stop|restart|kill)\b/i;

function validateCommands(list, mode = "any") {
  if (!Array.isArray(list)) throw new Error("Komut listesi geçersiz");
  const out = [];
  for (let c of list.slice(0, 40)) {
    c = String(c).replace(/[\r\n]/g, " ").trim().replace(/^\//, "");
    if (!c) continue;
    if (c.length > 200) throw new Error("Komut çok uzun");
    if (FORBIDDEN.test(c)) throw new Error(`Güvenlik nedeniyle engellenen komut: ${c}`);
    if (mode === "lp" && !/^(lp|luckperms)\s/i.test(c)) throw new Error(`Yalnızca LuckPerms komutlarına izin var: ${c}`);
    out.push(c);
  }
  if (!out.length) throw new Error("Uygulanacak komut yok");
  return out;
}

function createPlan(data) {
  const now = Date.now();
  for (const [id, p] of plans) if (now - p.createdAt > PLAN_TTL) plans.delete(id);
  const id = crypto.randomUUID();
  plans.set(id, { ...data, createdAt: now });
  return { id, ...data };
}

function takePlan(id) {
  const p = plans.get(id);
  plans.delete(id);
  if (!p || Date.now() - p.createdAt > PLAN_TTL) throw new Error("Öneri bulunamadı veya süresi doldu");
  return p;
}

// Planı tüketmeden okur: uygulama ön koşulları (örn. sunucu çalışıyor mu)
// kontrol edilirken planın kaybolmaması için.
function getPlan(id) {
  const p = plans.get(id);
  if (!p || Date.now() - p.createdAt > PLAN_TTL) throw new Error("Öneri bulunamadı veya süresi doldu");
  return p;
}

function dropPlan(id) {
  plans.delete(id);
}

module.exports = { callAI, validateCommands, createPlan, takePlan, getPlan, dropPlan };
