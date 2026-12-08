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

const consoleEl = $("#console");
// CMD tarzı renklendirme: zaman damgası sönük, seviyeye göre renkli gövde
function line(text, cls = "") {
  const div = document.createElement("div");
  const raw = String(text);
  if (cls) {
    div.className = cls;
    div.textContent = raw;
  } else {
    const m = raw.match(/^(\[\d{1,2}:\d{2}:\d{2}\])\s*(.*)$/);
    if (m) {
      const ts = document.createElement("span");
      ts.className = "ts";
      ts.textContent = m[1] + " ";
      const body = document.createElement("span");
      body.textContent = m[2];
      if (/\bERROR\b|Exception/.test(m[2])) body.classList.add("err");
      else if (/\bWARN\b/.test(m[2])) body.classList.add("warn");
      else if (/]: <[^>]{1,20}>/.test(m[2])) body.classList.add("chat");
      else if (/^Done \(.*\)!$/.test(m[2])) body.classList.add("ok");
      div.append(ts, body);
    } else {
      div.textContent = raw;
      if (/ERROR|Exception/.test(raw)) div.className = "err";
    }
  }
  consoleEl.appendChild(div);
  while (consoleEl.childElementCount > 600) consoleEl.firstElementChild.remove();
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

api.on("console:line", (text) => line(text));
api.on("log:append", (text) => line(text, "sys"));
api.on("status:update", (s) => renderStatus(s));
api.on("plan:new", (plan) => {
  showPlan(plan, $("#planCard"));
  $("#planCard").scrollIntoView({ behavior: "smooth" });
});

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== btn.dataset.view));
    const v = btn.dataset.view;
    if (v === "view-log") loadLog();
    if (v === "view-plugins") run(loadPlugins);
    if (v === "view-backups") run(loadBackups);
    if (v === "view-config") run(loadYamlList);
    if (v === "view-settings") run(loadProfiles);
  });
});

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
  $("#versionTag").textContent = s.version ? `Paper ${s.version}` : "";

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

function showPlan(plan, container) {
  container.classList.remove("hidden");
  container.innerHTML = "";
  container.dataset.planId = plan.id;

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
    container.classList.add("hidden");
    container.innerHTML = "";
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
  discardBtn.disabled = true;
  try {
    const r = await api.invoke("plan:apply", plan.id);
    if (r.type === "YAML_EDIT") {
      toast("Yapılandırma güncellendi (.bak yedeği alındı)");
      if (r.file === selectedYaml) await selectYaml(r.file);
      if (r.reloadAvailable) line("Değişikliğin etkili olması için eklentiyi veya sunucuyu yeniden yükleyin (/reload confirm önerilir)", "sys");
    } else {
      toast("Komutlar uygulandı");
      line("Plan komutları gönderildi", "sys");
    }
    container.classList.add("hidden");
    container.innerHTML = "";
  } catch (err) {
    toast(cleanError(err), true);
    applyBtn.disabled = false;
    discardBtn.disabled = false;
  }
}

async function sendAI(text, btn) {
  btn.disabled = true;
  line("> " + text, "usr");
  try {
    const result = await api.invoke("ai:prompt", text);
    if (result.kind === "plan") {
      line("Öneri hazır, aşağıdan onaylayın", "sys");
      showPlan(result.plan, $("#planCard"));
    } else {
      line(result.summary ? result.summary : "İşlem tamamlandı", "sys");
    }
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
  updatePromptCount();
});

// Ctrl+Enter (veya Cmd+Enter) ile gönder
$("#promptInput").addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") $("#promptBtn").click();
});

function updatePromptCount() {
  $("#promptCount").textContent = `${$("#promptInput").value.length} / 500`;
}
$("#promptInput").addEventListener("input", updatePromptCount);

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
      line("> " + text, "usr");
    });
    if (ok) input.value = "";
  } else {
    if (await sendAI(text, $("#adminBtn"))) input.value = "";
  }
}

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
  const btn = $("#yamlAiBtn");
  btn.disabled = true;
  try {
    const result = await api.invoke("ai:yaml-edit", { file: selectedYaml, instruction });
    showPlan(result.plan, $("#yamlPlanSlot"));
  } catch (err) {
    toast(cleanError(err), true);
  } finally {
    btn.disabled = false;
  }
});

function fmtCount(n) {
  if (n == null) return "";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "B";
  return String(n);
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

async function loadPlugins() {
  const wrap = $("#pluginCards");
  wrap.innerHTML = "";
  const list = await api.invoke("plugins:details");
  if (!list.length) {
    wrap.innerHTML = '<div class="muted">Henüz eklenti yok.</div>';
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

async function loadLog() {
  const text = await api.invoke("log:read");
  $("#logText").textContent = text || "Henüz kayıt yok.";
}

function fmtSize(bytes) {
  if (bytes > 1024 ** 3) return (bytes / 1024 ** 3).toFixed(2) + " GB";
  return (bytes / 1024 ** 2).toFixed(1) + " MB";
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
    li.className = "item-row";
    const info = document.createElement("span");
    info.textContent = `${b.name}  ·  ${fmtSize(b.size)}  ·  ${new Date(b.createdAt).toLocaleString("tr-TR")}`;
    const actions = document.createElement("span");
    actions.className = "row";
    const restore = document.createElement("button");
    restore.className = "btn ghost sm";
    restore.textContent = "Geri Yükle";
    restore.addEventListener("click", () => {
      if (!confirm(`"${b.name}" yedeği yüklensin mi?\nMevcut dünya önce otomatik yedeklenecek.`)) return;
      run(async () => {
        toast("Geri yükleniyor, lütfen bekleyin...");
        await api.invoke("backups:restore", b.name);
        toast("Yedek geri yüklendi");
        await loadBackups();
      });
    });
    const del = document.createElement("button");
    del.className = "btn danger sm";
    del.textContent = "Sil";
    del.addEventListener("click", () => {
      if (!confirm(`"${b.name}" silinsin mi?`)) return;
      run(async () => {
        await api.invoke("backups:delete", b.name);
        await loadBackups();
      });
    });
    actions.append(restore, del);
    li.append(info, actions);
    ul.appendChild(li);
  }
}

$("#backupNowBtn").addEventListener("click", () =>
  run(async () => {
    toast("Yedek alınıyor...");
    await api.invoke("backups:create");
    toast("Yedek alındı");
    await loadBackups();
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
      del.addEventListener("click", () => {
        if (!confirm(`"${p.name}" profili ve tüm dosyaları silinsin mi?`)) return;
        run(async () => {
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

(async function init() {
  renderStatus(await api.invoke("status:get"));
  await refreshProfileSelect();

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
