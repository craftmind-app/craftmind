const api = window.craft;
const $ = (sel) => document.querySelector(sel);

const ICONS = {
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8H6v4a6 6 0 0 0 12 0V8z"/>',
  log: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
};

function svgIcon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ""}</svg>`;
}

document.querySelectorAll("[data-icon]").forEach((el) => {
  el.innerHTML = svgIcon(el.dataset.icon, 18);
});

let toastTimer;
function toast(message, isError = false) {
  const el = $("#toast");
  el.textContent = message;
  el.className = "toast" + (isError ? " error" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3500);
}

function cleanError(err) {
  return String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

async function run(fn) {
  try {
    await fn();
  } catch (err) {
    toast(cleanError(err), true);
  }
}

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== btn.dataset.view));

    if (btn.dataset.view === "view-log") loadLog();
    if (btn.dataset.view === "view-plugins") loadPlugins();
  });
});

const consoleEl = $("#console");

function line(text, cls = "") {
  const div = document.createElement("div");
  div.textContent = text;
  if (cls) div.className = cls;
  consoleEl.appendChild(div);
  while (consoleEl.childElementCount > 600) consoleEl.firstElementChild.remove();
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

api.on("console:line", (text) => line(text, /ERROR|Exception/.test(text) ? "err" : ""));
api.on("log:append", (text) => line(text, "sys"));

function renderStatus(s) {
  const pill = $("#statusPill");
  pill.textContent = s.running ? "Canlı" : "Çevrimdışı";
  pill.className = "pill " + (s.running ? "live" : "off");

  const toggle = $("#toggleBtn");
  toggle.textContent = s.running ? "Durdur" : "Başlat";
  toggle.className = s.running ? "btn danger" : "btn primary";

  $("#tunnelAddr").textContent = s.tunnel || (s.tunnelRunning ? "Bağlanıyor..." : "Tünel kapalı");
  $("#tunnelAddr").dataset.addr = s.tunnel || "";
  $("#tunnelBtn").textContent = s.tunnelRunning ? "Tüneli Kapat" : "Tüneli Başlat";

  $("#versionTag").textContent = s.version ? `Paper ${s.version}` : "";
}

api.on("status:update", renderStatus);

$("#toggleBtn").addEventListener("click", () =>
  run(async () => {
    const status = await api.invoke("status:get");
    const next = status.running ? "server:stop" : "server:start";
    renderStatus(await api.invoke(next));
  })
);

$("#tunnelBtn").addEventListener("click", () =>
  run(async () => {
    renderStatus(await api.invoke("tunnel:toggle"));
  })
);

$("#copyBtn").addEventListener("click", async () => {
  const addr = $("#tunnelAddr").dataset.addr;
  if (!addr) return toast("Önce tüneli başlatın", true);
  try {
    await navigator.clipboard.writeText(addr);
    toast("Adres kopyalandı");
  } catch {
    toast("Kopyalanamadı", true);
  }
});

async function sendAI(text, btn) {
  btn.disabled = true;
  line("> " + text, "usr");
  try {
    await api.invoke("ai:prompt", text);
    line("İşlem tamamlandı", "sys");
    return true;
  } catch (err) {
    toast(cleanError(err), true);
    line("Hata: " + cleanError(err), "err");
    return false;
  } finally {
    btn.disabled = false;
  }
}

$("#promptBtn").addEventListener("click", async () => {
  const text = $("#promptInput").value.trim();
  if (!text) return;
  if (await sendAI(text, $("#promptBtn"))) $("#promptInput").value = "";
});

$("#adminBtn").addEventListener("click", submitAdmin);
$("#adminInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitAdmin();
});

async function submitAdmin() {
  const input = $("#adminInput");
  const text = input.value.trim();
  if (!text) return;

  if (text.startsWith("/")) {
    await run(async () => {
      await api.invoke("server:command", text.slice(1));
      line("> " + text, "usr");
    });
    input.value = "";
  } else {
    if (await sendAI(text, $("#adminBtn"))) input.value = "";
  }
}

async function loadPlugins() {
  const list = await api.invoke("plugins:list");
  const ul = $("#pluginList");
  ul.innerHTML = "";
  if (!list.length) {
    ul.innerHTML = '<li class="muted">Henüz eklenti yok.</li>';
    return;
  }
  list.forEach((name) => {
    const li = document.createElement("li");
    li.textContent = name;
    ul.appendChild(li);
  });
}

async function loadLog() {
  const text = await api.invoke("log:read");
  $("#logText").textContent = text || "Henüz kayıt yok.";
}

function saveSettingsFromUI() {
  run(async () => {
    await api.invoke("settings:set", {
      telemetry: $("#setTelemetry").checked,
      hideToTray: $("#setTray").checked,
    });
    toast("Ayarlar kaydedildi");
  });
}

$("#setTelemetry").addEventListener("change", saveSettingsFromUI);
$("#setTray").addEventListener("change", saveSettingsFromUI);

document.querySelectorAll("[data-ext]").forEach((btn) => {
  btn.addEventListener("click", () => api.invoke("external:open", btn.dataset.ext));
});

(async function init() {
  renderStatus(await api.invoke("status:get"));

  const info = await api.invoke("system:info");
  $("#ramBadge").textContent = info.lowRam
    ? `${info.ramGb} GB RAM · Akıllı Mod`
    : `${info.ramGb} GB RAM · Standart Mod`;
  $("#sysInfo").textContent =
    `Toplam RAM: ${info.ramGb} GB · Mod: ${info.lowRam ? "Akıllı (-Xmx1536M, view-distance 6)" : "Standart (-Xmx4G)"} · Sürüm: ${info.appVersion}`;

  const settings = await api.invoke("settings:get");
  $("#setTelemetry").checked = !!settings.telemetry;
  $("#setTray").checked = !!settings.hideToTray;
})();
