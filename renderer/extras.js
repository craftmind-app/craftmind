// Klasik script olarak renderer.js ile aynı global scope'u paylaştığı için
// (const api, let toastTimer çakışması) tüm dosya IIFE içinde izole edilir.
(function () {
const api = window.craft;
const q = (s) => document.querySelector(s);

const ICON = {
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
};
document.querySelectorAll("[data-icon]:empty").forEach((el) => {
  const body = ICON[el.dataset.icon];
  if (!body) return;
  el.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
});

let toastTimer;
function toast(msg, isError = false) {
  const el = q("#toast");
  el.textContent = msg;
  el.className = "toast" + (isError ? " error" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3500);
}

const errText = (e) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

async function guard(fn) {
  try {
    return await fn();
  } catch (e) {
    toast(errText(e), true);
    return undefined;
  }
}

document.querySelectorAll(".nav-btn").forEach((b) =>
  b.addEventListener("click", () => {
    if (b.dataset.view === "view-players") loadPlayers();
    if (b.dataset.view === "view-discord") loadDiscord();
  })
);

/* ---------- Oyuncular ---------- */

let lastPlayersKey = "";

async function act(name, type, arg = null, msg = null) {
  if (msg && !confirm(msg)) return;
  const r = await guard(() => api.invoke("player:action", { name, type, arg }));
  if (r) toast(r);
}

function playerCard(name) {
  const c = document.createElement("div");
  c.className = "pcard";

  const img = document.createElement("img");
  img.src = `https://mc-heads.net/avatar/${name}/64`;
  img.alt = name;
  img.width = 64;
  img.height = 64;

  const nm = document.createElement("div");
  nm.className = "pname";
  nm.textContent = name;

  const btns = document.createElement("div");
  btns.className = "pbtns";
  const add = (label, cls, fn) => {
    const b = document.createElement("button");
    b.className = `btn ${cls} sm`;
    b.textContent = label;
    b.addEventListener("click", fn);
    btns.appendChild(b);
  };
  add("OP Yap", "ghost", () => act(name, "op"));
  add("OP Al", "ghost", () => act(name, "deop"));
  add("Kick", "ghost", () => act(name, "kick", null, `${name} atılsın mı?`));
  add("Ban", "danger", () => act(name, "ban", null, `${name} yasaklansın mı?`));
  add("Envanteri Temizle", "ghost", () => act(name, "clear", null, `${name} envanteri temizlensin mi?`));

  const row = document.createElement("div");
  row.className = "row";
  row.style.width = "100%";
  const sel = document.createElement("select");
  for (const m of ["survival", "creative", "spectator", "adventure"]) {
    const o = document.createElement("option");
    o.value = m;
    o.textContent = m;
    sel.appendChild(o);
  }
  const go = document.createElement("button");
  go.className = "btn ghost sm";
  go.textContent = "Mod Uygula";
  go.addEventListener("click", () => act(name, "gamemode", sel.value));
  row.append(sel, go);

  c.append(img, nm, btns, row);
  return c;
}

async function loadPlayers() {
  const names = await guard(() => api.invoke("players:list"));
  if (!names) return;
  const key = names.join(",");
  if (key === lastPlayersKey) return;
  lastPlayersKey = key;

  const grid = q("#playerGrid");
  grid.innerHTML = "";
  if (!names.length) {
    grid.innerHTML = '<div class="muted">Çevrimiçi oyuncu görünmüyor. Yenile düğmesine basın veya sunucunun açık olduğundan emin olun.</div>';
    return;
  }
  names.forEach((n) => grid.appendChild(playerCard(n)));
}

q("#plRefresh").addEventListener("click", async () => {
  await guard(() => api.invoke("players:refresh"));
  setTimeout(loadPlayers, 1200);
});

q("#sparkInstall").addEventListener("click", async () => {
  const msg = await guard(() => api.invoke("spark:install"));
  if (msg) toast(msg);
});

q("#sparkBtn").addEventListener("click", async () => {
  const btn = q("#sparkBtn");
  btn.disabled = true;
  q("#lagCard").classList.remove("hidden");
  q("#lagText").textContent = "Spark verisi toplanıyor (yaklaşık 45 saniye)...";
  const r = await guard(() => api.invoke("spark:analyze"));
  q("#lagText").textContent = r ?? "Analiz başarısız oldu.";
  btn.disabled = false;
});

setInterval(() => {
  if (!q("#view-players").classList.contains("hidden")) loadPlayers();
}, 5000);

/* ---------- Mod Paketleri ---------- */

let pickedPack = null;

async function searchPacks() {
  const term = q("#mpQuery").value.trim();
  if (!term) return toast("Aranacak paket adı yazın", true);
  const hits = await guard(() => api.invoke("modpack:search", term));
  if (!hits) return;

  const ul = q("#mpResults");
  ul.innerHTML = "";
  if (!hits.length) {
    ul.innerHTML = '<li class="muted">Sonuç yok.</li>';
    return;
  }
  for (const h of hits) {
    const li = document.createElement("li");
    li.className = "selectable";
    const t = document.createElement("div");
    t.textContent = h.title;
    t.style.fontWeight = "600";
    const d = document.createElement("div");
    d.className = "muted";
    d.style.fontSize = "12px";
    d.textContent = h.description.slice(0, 140);
    li.append(t, d);
    li.addEventListener("click", () => pickPack(h));
    ul.appendChild(li);
  }
}

async function pickPack(h) {
  pickedPack = h;
  q("#mpTitle").textContent = h.title;
  q("#mpName").value = h.title.slice(0, 32);
  const vs = await guard(() => api.invoke("modpack:versions", h.id));
  const sel = q("#mpVersion");
  sel.innerHTML = "";
  if (!vs || !vs.length) {
    toast("Uyumlu sürüm yok (Fabric, Forge veya NeoForge)", true);
    q("#mpInstall").classList.add("hidden");
    return;
  }
  for (const v of vs) {
    const o = document.createElement("option");
    o.value = v.id;
    o.textContent = `${v.name} · MC ${v.mc} · ${v.loaders}`;
    sel.appendChild(o);
  }
  q("#mpInstall").classList.remove("hidden");
}

q("#mpSearch").addEventListener("click", searchPacks);
q("#mpQuery").addEventListener("keydown", (e) => {
  if (e.key === "Enter") searchPacks();
});

q("#mpGo").addEventListener("click", async () => {
  if (!pickedPack) return;
  const versionId = q("#mpVersion").value;
  const name = q("#mpName").value.trim() || pickedPack.title;
  if (!confirm(`"${name}" kurulsun mu? Bu işlem uzun sürebilir.`)) return;
  const r = await guard(() => api.invoke("modpack:install", { name, versionId }));
  if (r) toast("Kurulum başladı, ilerlemeyi İşlem Logu'ndan takip edin");
});

/* ---------- Discord ---------- */

async function loadDiscord() {
  const s = await guard(() => api.invoke("discord:get"));
  if (!s) return;
  q("#dcStatus").textContent =
    `Webhook: ${s.hasWebhook ? "kayıtlı" : "yok"} · Bot: ${s.hasToken ? (s.botRunning ? "çalışıyor" : "kayıtlı, kapalı") : "yok"}`;
  q("#dcChannel").value = s.channelId;
}

q("#dcSave").addEventListener("click", async () => {
  const patch = { channelId: q("#dcChannel").value.trim() };
  const w = q("#dcWebhook").value.trim();
  const t = q("#dcToken").value.trim();
  if (w) patch.webhookUrl = w;
  if (t) patch.botToken = t;
  const r = await guard(() => api.invoke("discord:save", patch));
  if (!r) return;
  q("#dcWebhook").value = "";
  q("#dcToken").value = "";
  toast("Discord ayarları kaydedildi");
  loadDiscord();
});

q("#dcTest").addEventListener("click", async () => {
  const ok = await guard(() => api.invoke("discord:test"));
  if (ok) toast("Webhook testi gönderildi");
});
})();
