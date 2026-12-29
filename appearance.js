// Load before the stylesheets so a saved classic theme also applies to the first paint.
// Market Replay installs its storage shim later. Its shell must not read or write site preferences.
(() => {
  const key = "stock1.theme.v1";
  const root = document.documentElement;
  const preview = document.currentScript.hasAttribute("data-preview");
  const color = document.querySelector('meta[name="theme-color"]');
  let temporary = preview;
  let initial;
  if (!preview) {
    try { initial = localStorage.getItem(key); } catch { temporary = true; }
  }

  function syncControls() {
    const graphite = root.dataset.theme === "graphite";
    const toggle = document.getElementById("themeToggle");
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(graphite));
      toggle.title = graphite ? "目前為石墨，切換至原版外觀" : "目前為原版，切換至石墨外觀";
      toggle.querySelector("span").textContent = graphite ? "石墨" : "原版";
    }
    document.querySelectorAll("[data-theme-choice]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === root.dataset.theme));
    });
  }

  function apply(value) {
    root.dataset.theme = value === "classic" ? "classic" : "graphite";
    color.content = root.dataset.theme === "classic" ? "#1f2123" : "#14181d";
    syncControls();
  }

  apply(initial);
  document.addEventListener("DOMContentLoaded", syncControls, { once: true });
  document.addEventListener("click", event => {
    const target = event.target.closest("#themeToggle, [data-theme-choice]");
    if (!target) return;
    const value = target.dataset.themeChoice || (root.dataset.theme === "classic" ? "graphite" : "classic");
    if (value === root.dataset.theme) return;
    apply(value);
    if (!preview) {
      try {
        localStorage.setItem(key, root.dataset.theme);
        temporary = false;
      } catch {
        temporary = true;
      }
    }
    document.dispatchEvent(new CustomEvent("stock1:appearance", { detail: { temporary } }));
  });
})();
