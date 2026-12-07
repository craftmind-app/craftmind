const { app, safeStorage } = require("electron");
const fs = require("fs");
const path = require("path");
const { writeAtomic } = require("./util");

const WEBHOOK_RE = /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const CHAT_RE = /\]: <([^>]{1,20})> (.*)$/;

let cfg = { webhookEnc: null, tokenEnc: null, channelId: "" };
let bot = null;
let channel = null;
let sendToGame = () => {};

const file = () => path.join(app.getPath("userData"), "discord.json");

function init(h) {
  if (h?.sendToGame) sendToGame = h.sendToGame;
}

function enc(text) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Bu sistemde güvenli depolama kullanılamıyor");
  return safeStorage.encryptString(text).toString("base64");
}

function dec(b64) {
  return b64 ? safeStorage.decryptString(Buffer.from(b64, "base64")) : "";
}

function load() {
  try {
    cfg = { ...cfg, ...JSON.parse(fs.readFileSync(file(), "utf8")) };
  } catch {}
}

function save() {
  writeAtomic(file(), JSON.stringify(cfg, null, 2));
}

function view() {
  return {
    hasWebhook: !!cfg.webhookEnc,
    hasToken: !!cfg.tokenEnc,
    channelId: cfg.channelId || "",
    botRunning: !!bot,
  };
}

async function postWebhook(payload) {
  const url = dec(cfg.webhookEnc);
  if (!url) return false;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Webhook hatası (${res.status})`);
  return true;
}

function notify(title, description, color) {
  postWebhook({ embeds: [{ title, description, color, timestamp: new Date().toISOString() }] }).catch(() => {});
}

async function test() {
  const ok = await postWebhook({ content: "CraftMind bağlantı testi ✅" });
  if (!ok) throw new Error("Önce bir webhook URL'si kaydedin");
  return true;
}

async function stopBot() {
  try {
    await bot?.destroy();
  } catch {}
  bot = null;
  channel = null;
}

async function startBot() {
  if (!cfg.tokenEnc || !cfg.channelId) {
    await stopBot();
    return;
  }
  let djs;
  try {
    djs = require("discord.js");
  } catch {
    throw new Error("discord.js kurulu değil (uygulama klasöründe npm install çalıştırın)");
  }
  await stopBot();

  const client = new djs.Client({
    intents: [djs.GatewayIntentBits.Guilds, djs.GatewayIntentBits.GuildMessages, djs.GatewayIntentBits.MessageContent],
  });
  client.on("messageCreate", (m) => {
    if (m.author.bot || m.channelId !== cfg.channelId) return;
    const name = (m.author.username || "user").replace(/\W/g, "").slice(0, 24) || "user";
    const text = String(m.content || "").replace(/\s+/g, " ").trim().slice(0, 150);
    if (text) sendToGame(name, text);
  });

  await client.login(dec(cfg.tokenEnc));
  bot = client;
  channel = await client.channels.fetch(cfg.channelId).catch(() => null);
  if (!channel) throw new Error("Discord kanalı bulunamadı (kanal ID veya yetki hatalı)");
}

function onGameLine(line) {
  if (!channel) return;
  const m = line.match(CHAT_RE);
  if (!m) return;
  channel
    .send({ content: `**${m[1]}** » ${m[2].slice(0, 300)}`, allowedMentions: { parse: [] } })
    .catch(() => {});
}

async function saveConfig(p = {}) {
  let botChanged = false;

  if (typeof p.webhookUrl === "string" && p.webhookUrl.trim()) {
    const u = p.webhookUrl.trim();
    if (!WEBHOOK_RE.test(u)) throw new Error("Geçersiz webhook URL'si");
    cfg.webhookEnc = enc(u);
  }
  if (typeof p.botToken === "string" && p.botToken.trim()) {
    const t = p.botToken.trim();
    if (t.length < 20 || t.length > 200) throw new Error("Geçersiz bot token'ı");
    cfg.tokenEnc = enc(t);
    botChanged = true;
  }
  if (typeof p.channelId === "string") {
    const c = p.channelId.trim();
    if (c && !/^\d{5,25}$/.test(c)) throw new Error("Kanal ID yalnızca rakamlardan oluşmalı");
    if (c !== cfg.channelId) botChanged = true;
    cfg.channelId = c;
  }

  save();
  if (botChanged) await startBot();
  return view();
}

module.exports = { init, load, view, saveConfig, startBot, stopBot, notify, onGameLine, test };
