const api = window.craft;
const $ = (sel) => document.querySelector(sel);

const ICONS = {
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8H6v4a6 6 0 0 0 12 0V8z"/>',
  log: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
};

function svgIcon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ""}</svg>`;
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
    if (v === "view-plugins") loadPlugins();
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
