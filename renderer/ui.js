// Ortak arayüz bileşenleri: modal, spinner, sayaç formatlama.
// Klasik script'ler global scope'u paylaştığı için window.UI altında izole edilir.
(function () {
  function fmtCount(n) {
    if (n == null) return "";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "B";
    return String(n);
  }

  // window.confirm() yerine app içi modal; Promise<boolean> döner.
  function confirmDialog({ title, message, okText = "Onayla", danger = false }) {
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "modal-overlay";
      overlay.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-title"></div>
          <div class="modal-message"></div>
          <div class="modal-actions">
            <button class="btn ghost sm" data-act="cancel">Vazgeç</button>
            <button class="btn ${danger ? "danger" : "primary"} sm" data-act="ok"></button>
          </div>
        </div>`;
      overlay.querySelector(".modal-title").textContent = title || "Onay";
      overlay.querySelector(".modal-message").textContent = message || "";
      overlay.querySelector("[data-act=ok]").textContent = okText;
      const done = (v) => {
        overlay.remove();
        document.removeEventListener("keydown", onKey);
        resolve(v);
      };
      const onKey = (e) => {
        if (e.key === "Escape") done(false);
      };
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) done(false);
        else if (e.target.closest("[data-act=ok]")) done(true);
        else if (e.target.closest("[data-act=cancel]")) done(false);
      });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(overlay);
      overlay.querySelector("[data-act=ok]").focus();
    });
  }

  // Butona spinner takar, iş bitince eski haline döner.
  async function busy(btn, fn) {
    if (!btn || btn.disabled) return;
    const prev = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>';
    try {
      return await fn();
    } finally {
      btn.disabled = false;
      btn.innerHTML = prev;
    }
  }

  window.UI = { fmtCount, confirmDialog, busy };
})();
