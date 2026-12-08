const uApi = window.craft;
const uQ = (s) => document.querySelector(s);

let uState = null;
let serverRunningNow = false;
const dismissedKey = { value: null };

function uToast(msg, isError = false) {
  const el = uQ("#toast");
  el.textContent = msg;
  el.className = "toast" + (isError ? " error" : "");
  clearTimeout(uToast.timer);
  uToast.timer = setTimeout(() => el.classList.add("hidden"), 3500);
}

function fmtBytes(n) {
  if (!n || n < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function keyOf(s) {
  return `${s.status}:${s.version ?? ""}`;
}

function button(label, cls, onClick) {
  const b = document.createElement("button");
  b.className = `btn ${cls} sm`;
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

function settingsStatus(s) {
  const map = {
    idle: "Güncelleme kontrol edilmedi.",
    checking: "Güncellemeler denetleniyor...",
    "not-available": "En güncel sürümü kullanıyorsunuz.",
    available: `Yeni sürüm hazır: v${s.version}`,
    downloading: `İndiriliyor: %${s.percent}`,
    downloaded: `v${s.version} indirildi, kurulum bekliyor.`,
    installing: s.message || "Kuruluyor...",
    error: s.message || "Hata oluştu.",
  };
  uQ("#updateStatusText").textContent = map[s.status] ?? "";
}

async function renderCard(s) {
  const card = uQ("#updateCard");
  const hidden = ["idle", "checking", "not-available"].includes(s.status);
  const shouldHide =
    hidden ||
    (s.status === "available" && dismissedKey.value === keyOf(s)) ||
    (s.status === "error" && !s.manual);

  if (shouldHide) {
    card.classList.add("hidden");
    return;
  }

  card.className = "update-card" + (s.status === "error" ? " error" : "");
  card.innerHTML = "";

  const head = document.createElement("div");
  head.className = "update-head";
  const title = document.createElement("div");
  title.className = "update-title";
  const close = document.createElement("button");
  close.className = "icon-btn";
  close.title = "Kapat";
  close.textContent = "×";
  close.style.color = "var(--text)";
  close.addEventListener("click", () => {
    dismissedKey.value = keyOf(s);
    card.classList.add("hidden");
  });
  head.append(title, close);
  card.appendChild(head);

  if (s.status === "available") {
    title.textContent = `Yeni sürüm hazır: v${s.version}`;
    appendNotes(card, s.notes);
    const actions = actionRow(card);
    actions.appendChild(button("Sonra", "ghost", () => close.click()));
    actions.appendChild(button("Şimdi Güncelle", "primary", () => startDownload()));
  }

  if (s.status === "downloading") {
    title.textContent = `Güncelleme indiriliyor... (v${s.version ?? ""})`;
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="update-bar"><div style="width:${s.percent}%"></div></div>
      <div class="muted" style="font-size:12px;margin-top:6px">
        %${s.percent} · ${fmtBytes(s.transferred)} / ${fmtBytes(s.total)} · ${fmtBytes(s.bytesPerSecond)}/sn
      </div>`;
    card.appendChild(wrap);
  }

  if (s.status === "downloaded") {
    title.textContent = `v${s.version} kuruluma hazır`;
    appendNotes(card, s.notes);
    if (serverRunningNow) {
      const warn = document.createElement("div");
      warn.className = "update-warn";
      warn.textContent = "Güncelleme öncesi açık sunucu güvenli şekilde kapatılacak.";
      card.appendChild(warn);
    }
    const actions = actionRow(card);
    actions.appendChild(button("Sonra", "ghost", () => close.click()));
    actions.appendChild(button("Yeniden Başlat ve Kur", "primary", () => startInstall()));
  }

  if (s.status === "installing") {
    title.textContent = "Güncelleme kuruluyor";
    const msg = document.createElement("div");
    msg.className = "muted";
    msg.style.fontSize = "12px";
    msg.textContent = s.message || "Lütfen bekleyin...";
    card.appendChild(msg);
  }

  if (s.status === "error") {
    title.textContent = "Güncelleme hatası";
    const msg = document.createElement("div");
    msg.className = "muted";
    msg.style.fontSize = "12px";
    msg.textContent = s.message || "Bilinmeyen hata";
    card.appendChild(msg);
    const actions = actionRow(card);
    actions.appendChild(button("Kapat", "ghost", () => close.click()));
    actions.appendChild(button("Tekrar Dene", "primary", () => uApi.invoke("updater:check").catch((e) => uToast(e.message, true))));
  }

  card.classList.remove("hidden");
}

function appendNotes(card, notes) {
  if (!notes) return;
  const box = document.createElement("div");
  box.className = "update-notes";
  box.textContent = notes;
  card.appendChild(box);
}

function actionRow(card) {
  const row = document.createElement("div");
  row.className = "update-actions";
  card.appendChild(row);
  return row;
}

async function startDownload() {
  try {
    await uApi.invoke("updater:download");
  } catch (e) {
    uToast(e.message, true);
  }
}

async function startInstall() {
  if (serverRunningNow) {
    const ok = await UI.confirmDialog({
      title: "Güncellemeyi Kur",
      message:
        "Açık Minecraft sunucusu güvenli şekilde kapatılacak ve CraftMind yeniden başlatılarak güncelleme kurulacak. Devam edilsin mi?",
      okText: "Kapat ve Kur",
    });
    if (!ok) return;
  }
  try {
    await uApi.invoke("updater:install");
  } catch (e) {
    uToast(e.message, true);
  }
}

async function refreshServerFlag() {
  try {
    const st = await uApi.invoke("status:get");
    serverRunningNow = !!st.running;
  } catch {}
}

function onState(s) {
  uState = s;
  settingsStatus(s);
  if (s.status === "downloaded" || s.status === "installing") {
    refreshServerFlag().then(() => renderCard(s));
  } else {
    renderCard(s);
  }
  if (s.status === "not-available" && s.manual) uToast("En güncel sürümü kullanıyorsunuz");
  if (s.status === "error" && s.manual) uToast(s.message || "Güncelleme hatası", true);
}

uQ("#checkUpdateBtn").addEventListener("click", async () => {
  const btn = uQ("#checkUpdateBtn");
  btn.disabled = true;
  try {
    await uApi.invoke("updater:check");
  } catch (e) {
    uToast(e.message, true);
  } finally {
    btn.disabled = false;
  }
});

uApi.on("updater:state", onState);

(async function initUpdater() {
  try {
    const info = await uApi.invoke("system:info");
    uQ("#appVersionText").textContent = `v${info.appVersion}`;
  } catch {}
  try {
    onState(await uApi.invoke("updater:state"));
  } catch {}
  serverRunningNow = false;
  refreshServerFlag();
})();
