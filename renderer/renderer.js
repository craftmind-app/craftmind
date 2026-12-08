const api = window.craft;
const $ = (sel) => document.querySelector(sel);

const ICONS = {
  server: '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  log: '<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/>',
  sliders: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
};

// stroke currentColor: ikonlar bulunduğu butonun rengini alır (hover çalışır)
function svgIcon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ""}</svg>`;
}
document.querySelectorAll("[data-icon]").forEach((el) => (el.innerHTML = svgIcon(el.dataset.icon, 18)));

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
    return false;
  }
  return true;
}

/* ================= Konsol: CMD tarzı + filtre + arama + takip ================= */

const consoleEl = $("#console");
const consoleState = { lines: [], filter: "all", search: "", follow: true };

function consoleLevel(text) {
  if (/\bERROR\b|Exception/.test(text)) return "err";
  if (/\bWARN\b/.test(text)) return "warn";
  if (/]: <[^>]{1,20}>/.test(text)) return "chat";
  if (/^Done \(.*\)!$/.test(text)) return "ok";
  return "";
}

function matchesFilter(l) {
  const t = l.text;
  if (consoleState.filter === "err" && !/ERROR|Exception/.test(t)) return false;
  if (consoleState.filter === "warn" && !/\bWARN\b/.test(t)) return false;
  if (consoleState.filter === "info" && /(\bWARN\b|ERROR|Exception)/.test(t)) return false;
  if (consoleState.search && !t.toLowerCase().includes(consoleState.search)) return false;
  return true;
}

function consoleNode(l) {
  const div = document.createElement("div");
  if (l.cls) {
    div.className = l.cls;
    div.textContent = l.text;
    return div;
  }
  const m = l.text.match(/^(\[\d{1,2}:\d{2}:\d{2}\])\s*(.*)$/);
  if (m) {
    const ts = document.createElement("span");
    ts.className = "ts";
    ts.textContent = m[1] + " ";
    const body = document.createElement("span");
    body.textContent = m[2];
    const lv = consoleLevel(m[2]);
    if (lv) body.classList.add(lv);
    div.append(ts, body);
  } else {
    div.textContent = l.text;
    const lv = consoleLevel(l.text);
    if (lv) div.classList.add(lv);
  }
  return div;
}

function renderConsole() {
  consoleEl.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (const l of consoleState.lines) if (matchesFilter(l)) frag.appendChild(consoleNode(l));
  consoleEl.appendChild(frag);
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

function pushLine(text, cls = "") {
  const l = { text: String(text), cls };
  consoleState.lines.push(l);
  if (consoleState.lines.length > 800) consoleState.lines.shift();
  if (!matchesFilter(l)) return;
  consoleEl.appendChild(consoleNode(l));
  while (consoleEl.childElementCount > 800) consoleEl.firstElementChild.remove();
  if (consoleState.follow) consoleEl.scrollTop = consoleEl.scrollHeight;
}

api.on("console:line", (text) => pushLine(text));
api.on("log:append", (text) => pushLine(text, "sys"));

document.querySelectorAll(".chip[data-cf]").forEach((chip) =>
  chip.addEventListener("click", () => {
    consoleState.filter = chip.dataset.cf;
    document.querySelectorAll(".chip[data-cf]").forEach((c) => c.classList.toggle("active", c === chip));
    renderConsole();
  })
);

$("#consoleSearch").addEventListener("input", (e) => {
  consoleState.search = e.target.value.trim().toLowerCase();
  renderConsole();
});

// Kullanıcı yukarı kaydırırsa takibi durdur, "Canlı" ile geri dön
consoleEl.addEventListener("scroll", () => {
  const atBottom = consoleEl.scrollTop + consoleEl.clientHeight >= consoleEl.scrollHeight - 40;
  if (!atBottom && consoleState.follow) {
    consoleState.follow = false;
    $("#followChip").classList.add("paused");
  }
});
$("#followChip").addEventListener("click", () => {
  consoleState.follow = true;
  $("#followChip").classList.remove("paused");
  consoleEl.scrollTop = consoleEl.scrollHeight;
});

/* ================= AI Sohbet ================= */

const chatLog = $("#chatLog");

function chatBubble(kind, text) {
  const el = document.createElement("div");
  el.className = "bubble " + kind;
  el.textContent = text;
  chatLog.appendChild(el);
  chatLog.scrollTop = chatLog.scrollHeight;
  return el;
}

function chatThinking() {
  const el = document.createElement("div");
  el.className = "bubble ai thinking";
  el.innerHTML = "<span></span><span></span><span></span>";
  chatLog.appendChild(el);
  chatLog.scrollTop = chatLog.scrollHeight;
  return el;
}

function chatPlan(plan) {
  const el = document.createElement("div");
  el.className = "plan-card chat-plan";
  showPlan(plan, el);
  chatLog.appendChild(el);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function showPlan(plan, container) {
  container.classList.remove("hidden");
  container.innerHTML = "";

  const title = document.createElement("div");
  title.className = "plan-title";
  title.textContent = plan.type === "YAML_EDIT"
    ? `Değişiklik önerisi: ${plan.file} (+${plan.stats.add} / -${plan.stats.del})`
    : plan.title || "Komut önerisi";
  container.appendChild(title);

  if (plan.summary) {
    const s = document.createElement("div");
    s.className = "muted";
    s.textContent = plan.summary;
    container.appendChild(s);
  }

  if (plan.type === "YAML_EDIT") {
    const diff = document.createElement("div");
    diff.className = "diff";
    for (const d of plan.diff) {
      if (d.t === "same") continue;
      const row = document.createElement("div");
      row.className = "dl " + d.t;
      row.textContent = (d.t === "add" ? "+ " : "- ") + d.s;
      diff.appendChild(row);
    }
    if (!diff.childElementCount) {
      const none = document.createElement("div");
      none.className = "muted";
      none.textContent = "Görünür bir fark yok.";
      diff.appendChild(none);
    }
    container.appendChild(diff);
  } else if (plan.type === "COMMANDS") {
    const ul = document.createElement("ul");
    ul.className = "cmd-list";
    for (const c of plan.commands) {
      const li = document.createElement("li");
      li.textContent = "/" + c;
      ul.appendChild(li);
    }
    container.appendChild(ul);
  }

  const actions = document.createElement("div");
  actions.className = "row end";
  const discard = document.createElement("button");
  discard.className = "btn ghost sm";
  discard.textContent = "Vazgeç";
  discard.addEventListener("click", async () => {
    await api.invoke("plan:discard", plan.id).catch(() => {});
    container.remove();
  });
  const apply = document.createElement("button");
  apply.className = "btn primary sm";
  apply.textContent = "Uygula";
  apply.addEventListener("click", () => applyPlan(plan, container, apply, discard));
  actions.append(discard, apply);
  container.appendChild(actions);
}

async function applyPlan(plan, container, applyBtn, discardBtn) {
  applyBtn.disabled = true;
  if (discardBtn) discardBtn.disabled = true;
  try {
    const r = await api.invoke("plan:apply", plan.id);
    if (r.type === "YAML_EDIT") {
      toast("Yapılandırma güncellendi (.bak yedeği alındı)");
      if (r.file === selectedYaml) await selectYaml(r.file);
      if (r.reloadAvailable) pushLine("Değişikliğin etkili olması için eklentiyi veya sunucuyu yeniden yükleyin (/reload confirm önerilir)", "sys");
    } else {
      toast("Komutlar uygulandı");
      pushLine("Plan komutları gönderildi", "sys");
    }
    container.remove();
  } catch (err) {
    toast(cleanError(err), true);
    applyBtn.disabled = false;
    if (discardBtn) discardBtn.disabled = false;
  }
}

async function sendAI(text, btn) {
  chatBubble("user", text);
  const thinking = chatThinking();
  if (btn) btn.disabled = true;
  try {
    const result = await api.invoke("ai:prompt", text);
    thinking.remove();
    if (result.kind === "plan") chatPlan(result.plan);
    else chatBubble("ai", result.summary || "İşlem tamamlandı.");
    return true;
  } catch (err) {
    thinking.remove();
    chatBubble("ai error", cleanError(err));
    return false;
  } finally {
    if (btn) btn.disabled = false;
  }
}

$("#chatSend").addEventListener("click", async () => {
  const text = $("#chatInput").value.trim();
  if (!text) return;
  if (await sendAI(text, $("#chatSend"))) {
    $("#chatInput").value = "";
    updatePromptCount();
  }
});

$("#chatInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("#chatSend").click();
  }
});

function updatePromptCount() {
  $("#promptCount").textContent = `${$("#chatInput").value.length} / 500`;
}
$("#chatInput").addEventListener("input", updatePromptCount);

api.on("plan:new", (plan) => chatPlan(plan));

/* ================= Navigasyon + gruplar ================= */

document.querySelectorAll(".nav-group-btn").forEach((btn) =>
  btn.addEventListener("click", () => btn.parentElement.classList.toggle("open"))
);

function navigate(view) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== view));
  if (view === "view-log") loadLog();
  if (view === "view-store") run(loadStore);
  if (view === "view-backups") run(loadBackups);
  if (view === "view-config") run(loadYamlList);
  if (view === "view-settings") run(loadProfiles);
}

document.querySelectorAll(".nav-btn").forEach((btn) => btn.addEventListener("click", () => navigate(btn.dataset.view)));

/* ================= Dashboard ================= */

function renderStatus(s) {
  const pill = $("#statusPill");
  pill.textContent = s.running ? "Canlı" : "Çevrimdışı";
  pill.className = "pill " + (s.running ? "live" : "off");

  const toggle = $("#toggleBtn");
  toggle.textContent = s.running ? "Durdur" : "Başlat";
  toggle.className = s.running ? "btn danger" : "btn primary";
  toggle.disabled = !!s.busy;

  const addr = $("#tunnelAddr");
  addr.textContent = s.tunnel || (s.tunnelRunning ? "Bağlanıyor..." : "Tünel kapalı");
  addr.dataset.addr = s.tunnel || "";
  $("#tunnelBtn").textContent = s.tunnelRunning ? "Tüneli Kapat" : "Tüneli Başlat";
  $("#versionTag").textContent = s.version ? `${s.version}` : "";

  if ($("#profileSelect").value !== s.profileId) refreshProfileSelect();
}

$("#toggleBtn").addEventListener("click", () =>
  run(async () => {
    const status = await api.invoke("status:get");
    renderStatus(await api.invoke(status.running ? "server:stop" : "server:start"));
  })
);

$("#tunnelBtn").addEventListener("click", () =>
  run(async () => renderStatus(await api.invoke("tunnel:toggle")))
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

$("#qaBackup").addEventListener("click", () =>
  run(async () => {
    await UI.busy($("#qaBackup"), async () => {
      toast("Yedek alınıyor...");
      await api.invoke("backups:create");
      toast("Yedek alındı");
    });
  })
);

$("#qaUpdate").addEventListener("click", () =>
  run(async () => {
    await UI.busy($("#qaUpdate"), async () => {
      await api.invoke("updater:check");
      toast("Güncellemeler denetleniyor");
    });
  })
);

$("#qaStore").addEventListener("click", () => navigate("view-store"));

// Panel mini oyuncular
async function refreshMiniPlayers() {
  if (document.getElementById("view-dashboard").classList.contains("hidden")) return;
  const names = await api.invoke("players:list").catch(() => null);
  if (!names) return;
  const wrap = $("#miniPlayers");
  wrap.innerHTML = "";
  if (!names.length) {
    wrap.innerHTML = '<span class="muted" style="font-size:13px">Çevrimiçi oyuncu yok</span>';
    return;
  }
  const count = document.createElement("span");
  count.className = "pill live";
  count.textContent = String(names.length);
  wrap.appendChild(count);
  for (const n of names.slice(0, 12)) {
    const img = document.createElement("img");
    img.src = `https://mc-heads.net/avatar/${n}/34`;
    img.alt = n;
    img.title = n;
    img.width = 34;
    img.height = 34;
    wrap.appendChild(img);
  }
}
setInterval(refreshMiniPlayers, 6000);

/* ================= Admin (canlı komut) ================= */

$("#adminBtn").addEventListener("click", submitAdmin);
$("#adminInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitAdmin();
});

async function submitAdmin() {
  const input = $("#adminInput");
  const text = input.value.trim();
  if (!text) return;
  if (text.startsWith("/")) {
    const ok = await run(async () => {
      await api.invoke("server:command", text.slice(1));
      pushLine("> " + text, "usr");
    });
    if (ok) input.value = "";
  } else {
    if (await sendAI(text, $("#adminBtn"))) input.value = "";
  }
}

/* ================= Yapılandırma (YAML) ================= */

let selectedYaml = null;

async function loadYamlList() {
  const list = await api.invoke("yaml:list");
  const ul = $("#yamlList");
  ul.innerHTML = "";
  if (!list.length) {
    ul.innerHTML = '<li class="muted">Henüz yapılandırma dosyası yok. Eklentiler kurulduktan sonra burada görünür.</li>';
    return;
  }
  for (const f of list) {
    const li = document.createElement("li");
    li.className = "selectable" + (f === selectedYaml ? " selected" : "");
    li.textContent = f;
    li.addEventListener("click", () => run(() => selectYaml(f)));
    ul.appendChild(li);
  }
}

async function selectYaml(file) {
  selectedYaml = file;
  $("#yamlTitle").textContent = file;
  $("#yamlView").textContent = await api.invoke("yaml:read", file);
  $("#yamlAiBtn").disabled = false;
  document.querySelectorAll("#yamlList li").forEach((li) => li.classList.toggle("selected", li.textContent === file));
}

$("#yamlAiBtn").addEventListener("click", async () => {
  const instruction = $("#yamlInstruction").value.trim();
  if (!selectedYaml) return toast("Önce bir dosya seçin", true);
  if (!instruction) return toast("Ne değişsin, yazın", true);
  await UI.busy($("#yamlAiBtn"), async () => {
    const result = await api.invoke("ai:yaml-edit", { file: selectedYaml, instruction });
    showPlan(result.plan, $("#yamlPlanSlot"));
  });
});

/* ================= Mağaza ================= */

let storeTab = "installed";

function setStoreTab(t) {
  storeTab = t;
  document.querySelectorAll(".tab[data-store-tab]").forEach((b) => b.classList.toggle("active", b.dataset.storeTab === t));
  $("#storeInstalled").classList.toggle("hidden", t !== "installed");
  $("#storeDiscover").classList.toggle("hidden", t !== "discover");
  if (t === "installed") run(loadInstalled);
}

document.querySelectorAll(".tab[data-store-tab]").forEach((b) => b.addEventListener("click", () => setStoreTab(b.dataset.storeTab)));

async function loadStore() {
  setStoreTab(storeTab);
}

function fmtCount(n) {
  return UI.fmtCount(n);
}

function mcard({ title, description, iconUrl, meta, onClick }) {
  const c = document.createElement("div");
  c.className = "mcard";
  if (iconUrl) {
    const img = document.createElement("img");
    img.className = "micon";
    img.src = iconUrl;
    img.alt = "";
    img.loading = "lazy";
    c.appendChild(img);
  } else {
    const av = document.createElement("div");
    av.className = "micon mletter";
    av.textContent = (title[0] || "?").toUpperCase();
    c.appendChild(av);
  }
  const body = document.createElement("div");
  body.className = "mbody";
  const t = document.createElement("div");
  t.className = "mtitle";
  t.textContent = title;
  body.appendChild(t);
  if (description) {
    const d = document.createElement("div");
    d.className = "mdesc";
    d.textContent = description;
    body.appendChild(d);
  }
  if (meta) {
    const m = document.createElement("div");
    m.className = "mmeta";
    m.textContent = meta;
    body.appendChild(m);
  }
  c.appendChild(body);
  if (onClick) {
    c.classList.add("linkable");
    c.addEventListener("click", onClick);
  }
  return c;
}

async function loadInstalled() {
  const wrap = $("#storeInstalled");
  wrap.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  const list = await api.invoke("plugins:details");
  wrap.innerHTML = "";
  if (!list.length) {
    wrap.innerHTML = '<div class="muted">Henüz eklenti yok. "Keşfet" sekmesinden mod paketi kurabilir veya AI asistana eklenti kurdurabilirsin.</div>';
    return;
  }
  for (const p of list) {
    wrap.appendChild(
      mcard({
        title: p.title,
        description: p.description,
        iconUrl: p.iconUrl,
        meta: p.downloads != null ? `${p.file} · ${fmtCount(p.downloads)} indirme · Modrinth` : `${p.file} · yerel`,
        onClick: p.url ? () => window.open(p.url, "_blank") : null,
      })
    );
  }
}

/* ================= İşlem Logu ================= */

async function loadLog() {
  const text = await api.invoke("log:read");
  $("#logText").textContent = text || "Henüz kayıt yok.";
}

/* ================= Yedekler (timeline) ================= */

function fmtSize(bytes) {
  if (bytes > 1024 ** 3) return (bytes / 1024 ** 3).toFixed(2) + " GB";
  return (bytes / 1024 ** 2).toFixed(1) + " MB";
}

function backupBadge(name) {
  if (name.startsWith("pre-restore-")) return { label: "Geri yükleme öncesi", cls: "" };
  return { label: "Yedek", cls: "auto" };
}

async function loadBackups() {
  const [list, profile] = await Promise.all([api.invoke("backups:list"), currentProfile()]);
  $("#bkMinutes").value = String(profile.autoBackupMinutes);
  $("#bkKeep").value = String(profile.backupKeep);
  $("#bkOnStop").checked = !!profile.backupOnStop;

  const ul = $("#backupList");
  ul.innerHTML = "";
  if (!list.length) {
    ul.innerHTML = '<li class="muted">Henüz yedek yok.</li>';
    return;
  }
  for (const b of list) {
    const li = document.createElement("li");
    li.className = "tl-item";
    const head = document.createElement("div");
    head.className = "tl-head";
    const badge = document.createElement("span");
    const bg = backupBadge(b.name);
    badge.className = "tl-badge " + bg.cls;
    badge.textContent = bg.label;
    const title = document.createElement("span");
    title.textContent = b.name;
    const date = document.createElement("span");
    date.className = "muted";
    date.style.fontSize = "12px";
    date.textContent = new Date(b.createdAt).toLocaleString("tr-TR") + " · " + fmtSize(b.size);
    head.append(badge, title, date);

    const actions = document.createElement("div");
    actions.className = "row";
    const restore = document.createElement("button");
    restore.className = "btn ghost sm";
    restore.textContent = "Geri Yükle";
    restore.addEventListener("click", async () => {
      const ok = await UI.confirmDialog({
        title: "Yedeği Geri Yükle",
        message: `"${b.name}" yedeği yüklensin mi?\nMevcut dünya önce otomatik yedeklenecek.`,
        okText: "Geri Yükle",
        danger: true,
      });
      if (!ok) return;
      await run(async () => {
        toast("Geri yükleniyor, lütfen bekleyin...");
        await api.invoke("backups:restore", b.name);
        toast("Yedek geri yüklendi");
        await loadBackups();
      });
    });
    const del = document.createElement("button");
    del.className = "btn danger sm";
    del.textContent = "Sil";
    del.addEventListener("click", async () => {
      const ok = await UI.confirmDialog({
        title: "Yedeği Sil",
        message: `"${b.name}" silinsin mi?`,
        okText: "Sil",
        danger: true,
      });
      if (!ok) return;
      await run(async () => {
        await api.invoke("backups:delete", b.name);
        await loadBackups();
      });
    });
    actions.append(restore, del);

    li.append(head, actions);
    ul.appendChild(li);
  }
}

$("#backupNowBtn").addEventListener("click", () =>
  run(async () => {
    await UI.busy($("#backupNowBtn"), async () => {
      toast("Yedek alınıyor...");
      await api.invoke("backups:create");
      toast("Yedek alındı");
      await loadBackups();
    });
  })
);

$("#bkSaveBtn").addEventListener("click", () =>
  run(async () => {
    const { active } = await api.invoke("profiles:list");
    await api.invoke("profiles:update", {
      id: active,
      autoBackupMinutes: Number($("#bkMinutes").value),
      backupKeep: Number($("#bkKeep").value),
      backupOnStop: $("#bkOnStop").checked,
    });
    toast("Yedek ayarları kaydedildi");
  })
);

async function currentProfile() {
  const { active, profiles } = await api.invoke("profiles:list");
  return profiles.find((p) => p.id === active);
}

/* ================= Profiller + Ayarlar ================= */

async function refreshProfileSelect() {
  const { active, profiles } = await api.invoke("profiles:list");
  const sel = $("#profileSelect");
  sel.innerHTML = "";
  for (const p of profiles) {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = p.name;
    sel.appendChild(o);
  }
  sel.value = active;
}

$("#profileSelect").addEventListener("change", (e) =>
  run(async () => {
    await api.invoke("profiles:switch", e.target.value);
    selectedYaml = null;
    $("#yamlTitle").textContent = "Bir dosya seçin";
    $("#yamlView").textContent = "";
    $("#yamlAiBtn").disabled = true;
    await refreshProfileSelect();
    toast("Profil değiştirildi");
  }).then((ok) => {
    if (!ok) refreshProfileSelect();
  })
);

async function loadProfiles() {
  const { active, profiles } = await api.invoke("profiles:list");
  const ul = $("#profileList");
  ul.innerHTML = "";
  for (const p of profiles) {
    const li = document.createElement("li");
    li.className = "item-row" + (p.id === active ? " selected" : "");
    const info = document.createElement("span");
    info.textContent = `${p.name}  ·  Paper ${p.version}  ·  port ${p.port}`;
    const actions = document.createElement("span");
    actions.className = "row";
    if (p.id !== active) {
      const sw = document.createElement("button");
      sw.className = "btn ghost sm";
      sw.textContent = "Seç";
      sw.addEventListener("click", () => run(async () => {
        await api.invoke("profiles:switch", p.id);
        await refreshProfileSelect();
        await loadProfiles();
      }));
      const del = document.createElement("button");
      del.className = "btn danger sm";
      del.textContent = "Sil";
      del.addEventListener("click", async () => {
        const ok = await UI.confirmDialog({
          title: "Profili Sil",
          message: `"${p.name}" profili ve tüm dosyaları silinsin mi?`,
          okText: "Sil",
          danger: true,
        });
        if (!ok) return;
        await run(async () => {
          await api.invoke("profiles:delete", p.id);
          await refreshProfileSelect();
          await loadProfiles();
        });
      });
      actions.append(sw, del);
    } else {
      actions.textContent = "Aktif";
      actions.className = "muted";
    }
    li.append(info, actions);
    ul.appendChild(li);
  }
  await refreshProfileSelect();
}

$("#newProfileBtn").addEventListener("click", () =>
  run(async () => {
    const name = $("#newProfileName").value.trim();
    if (!name) return toast("Profil adı yazın", true);
    await api.invoke("profiles:create", name);
    $("#newProfileName").value = "";
    await loadProfiles();
    toast("Profil eklendi");
  })
);

$("#setTelemetry").addEventListener("change", saveSettingsFromUI);
$("#setTray").addEventListener("change", saveSettingsFromUI);

function saveSettingsFromUI() {
  run(async () => {
    await api.invoke("settings:set", {
      telemetry: $("#setTelemetry").checked,
      hideToTray: $("#setTray").checked,
    });
    toast("Ayarlar kaydedildi");
  });
}

/* ================= Bütünlük + dış bağlantılar ================= */

function renderIntegrity(state) {
  const el = document.getElementById("integrityBanner");
  if (!el) return;
  if (state.status === "update" || state.status === "unofficial") {
    el.textContent = state.message;
    const b = document.createElement("button");
    b.className = "btn ghost sm";
    b.textContent = "Siteyi Aç";
    b.onclick = () => api.invoke("external:open", "site");
    el.appendChild(b);
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}
api.on("integrity:state", renderIntegrity);
api.invoke("integrity:get").then(renderIntegrity);

document.querySelectorAll("[data-ext]").forEach((btn) => {
  btn.addEventListener("click", () => api.invoke("external:open", btn.dataset.ext));
});

/* ================= Başlangıç ================= */

(async function init() {
  chatBubble("ai", "Merhaba! Ne yapmak istersin? Örn: “1.20.4'te hard zorlukta, EssentialsX'li bir sunucu kur”.");
  renderStatus(await api.invoke("status:get"));
  await refreshProfileSelect();
  refreshMiniPlayers();

  const info = await api.invoke("system:info");
  $("#ramBadge").textContent = info.lowRam
    ? `${info.ramGb} GB RAM · Akıllı Mod`
    : `${info.ramGb} GB RAM · Standart Mod`;

  const settings = await api.invoke("settings:get");
  $("#setTelemetry").checked = !!settings.telemetry;
  $("#setTray").checked = !!settings.hideToTray;
})();
