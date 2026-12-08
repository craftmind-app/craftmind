// Klasik script olarak renderer.js/ui.js ile aynı global scope'u paylaştığı için
// (const api, let toastTimer çakışması) tüm dosya IIFE içinde izole edilir.
(function () {
const api = window.craft;
const q = (s) => document.querySelector(s);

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

/* ---------- Animasyonlu sponsor yazısı ---------- */

const SPONSOR_PHRASES = [
  "VEXARIS.NET ile sunucun 7/24 yayında kalsın",
  "Yüksek performanslı Minecraft hosting",
  "Tek tıkla kurulum, anında aktif sunucu",
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function typeSponsor(el) {
  let i = 0;
  for (;;) {
    const phrase = SPONSOR_PHRASES[i % SPONSOR_PHRASES.length];
    for (let c = 1; c <= phrase.length; c++) {
      el.textContent = phrase.slice(0, c);
      await sleep(42);
    }
    await sleep(2400);
    for (let c = phrase.length; c >= 0; c--) {
      el.textContent = phrase.slice(0, c);
      await sleep(14);
    }
    await sleep(400);
    i++;
  }
}
document.querySelectorAll(".sponsor-text").forEach((el) => typeSponsor(el));

/* ---------- Oyuncular (kompakt liste) ---------- */

let lastPlayersKey = "";

function fmtCount(n) {
  return UI.fmtCount(n);
}

async function act(name, type, arg = null, confirmOpts = null) {
  if (confirmOpts) {
    const ok = await UI.confirmDialog(confirmOpts);
    if (!ok) return;
  }
  const r = await guard(() => api.invoke("player:action", { name, type, arg }));
  if (r) toast(r);
}

function playerRow(name) {
  const li = document.createElement("li");
  li.className = "prow";

  const img = document.createElement("img");
  img.src = `https://mc-heads.net/avatar/${name}/36`;
  img.alt = name;
  img.width = 36;
  img.height = 36;

  const nm = document.createElement("span");
  nm.className = "pname";
  nm.textContent = name;

  const actions = document.createElement("div");
  actions.className = "row";
  const add = (label, cls, fn) => {
    const b = document.createElement("button");
    b.className = `btn ${cls} sm`;
    b.textContent = label;
    b.addEventListener("click", fn);
    actions.appendChild(b);
  };
  add("OP", "ghost", () => act(name, "op"));
  add("OP Al", "ghost", () => act(name, "deop"));
  add("Kick", "ghost", () =>
    act(name, "kick", null, { title: "Oyuncuyu At", message: `${name} sunucudan atılsın mı?`, okText: "At", danger: true })
  );
  add("Ban", "danger", () =>
    act(name, "ban", null, { title: "Oyuncuyu Yasakla", message: `${name} sunucudan yasaklansın mı?`, okText: "Yasakla", danger: true })
  );
  add("Temizle", "ghost", () =>
    act(name, "clear", null, { title: "Envanteri Temizle", message: `${name} adlı oyuncunun envanteri temizlensin mi?`, okText: "Temizle" })
  );

  const row = document.createElement("div");
  row.className = "row";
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

  li.append(img, nm, actions, row);
  return li;
}

async function loadPlayers() {
  const names = await guard(() => api.invoke("players:list"));
  if (!names) return;
  const key = names.join(",");
  if (key === lastPlayersKey) return;
  lastPlayersKey = key;

  const ul = q("#playerGrid");
  ul.innerHTML = "";
  if (!names.length) {
    ul.innerHTML = '<li class="muted">Çevrimiçi oyuncu görünmüyor. Yenile düğmesine basın veya sunucunun açık olduğundan emin olun.</li>';
    return;
  }
  names.forEach((n) => ul.appendChild(playerRow(n)));
}

q("#plRefresh").addEventListener("click", async () => {
  lastPlayersKey = "";
  await guard(() => api.invoke("players:refresh"));
  setTimeout(loadPlayers, 1200);
});

q("#sparkInstall").addEventListener("click", async () => {
  await UI.busy(q("#sparkInstall"), async () => {
    const msg = await guard(() => api.invoke("spark:install"));
    if (msg) toast(msg);
  });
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

/* ---------- Mağaza: Keşfet (Modrinth mod paketleri) ---------- */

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
    li.className = "mcard linkable";
    if (h.icon_url) {
      const img = document.createElement("img");
      img.className = "micon";
      img.src = h.icon_url;
      img.alt = "";
      img.loading = "lazy";
      li.appendChild(img);
    } else {
      const av = document.createElement("div");
      av.className = "micon mletter";
      av.textContent = (h.title[0] || "?").toUpperCase();
      li.appendChild(av);
    }
    const body = document.createElement("div");
    body.className = "mbody";
    const t = document.createElement("div");
    t.className = "mtitle";
    t.textContent = h.title;
    body.appendChild(t);
    if (h.description) {
      const d = document.createElement("div");
      d.className = "mdesc";
      d.textContent = h.description.slice(0, 140);
      body.appendChild(d);
    }
    const m = document.createElement("div");
    m.className = "mmeta";
    m.textContent = `${fmtCount(h.downloads)} indirme · Modrinth`;
    body.appendChild(m);
    li.appendChild(body);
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
  const ok = await UI.confirmDialog({
    title: "Mod Paketi Kur",
    message: `"${name}" kurulsun mu?\nBu işlem uzun sürebilir ve ayrı bir profil oluşturur.`,
    okText: "Kur",
  });
  if (!ok) return;
  await UI.busy(q("#mpGo"), async () => {
    const r = await guard(() => api.invoke("modpack:install", { name, versionId }));
    if (r) toast("Kurulum başladı, ilerlemeyi konsoldan takip edin");
  });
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
