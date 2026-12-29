// Load before the stylesheets so a saved classic theme also applies to the first paint.
// Market Replay installs its storage shim later. Its shell must not read or write site preferences.
(() => {
  const key = "stock1.theme.v1";
  const densityKey = "stock1.watchDensity.v1";
  const root = document.documentElement;
  const preview = document.currentScript.hasAttribute("data-preview");
  const color = document.querySelector('meta[name="theme-color"]');
  function read(name) {
    if (preview) return null;
    try { return localStorage.getItem(name); } catch { return null; }
  }

  function save(name, value) {
    if (preview) return false;
    try { localStorage.setItem(name, value); return true; } catch { return false; }
  }

  function syncControls() {
    const graphite = root.dataset.theme === "graphite";
    const toggle = document.getElementById("themeToggle");
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(graphite));
      toggle.title = graphite ? "目前為石墨，切換至原版外觀" : "目前為原版，切換至石墨外觀";
      toggle.querySelector("span").textContent = graphite ? "石墨" : "原版";
    }
    const density = document.getElementById("watchDensity");
    if (density) {
      const compact = root.dataset.watchDensity === "compact";
      density.setAttribute("aria-pressed", String(compact));
      density.title = compact ? "目前為精簡列表，切換至完整價量" : "目前為完整價量，切換至精簡列表";
      density.querySelector("span").textContent = compact ? "精簡" : "完整";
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

  root.dataset.watchDensity = read(densityKey) === "detailed" ? "detailed" : "compact";
  apply(read(key));
  document.addEventListener("DOMContentLoaded", syncControls, { once: true });
  document.addEventListener("click", event => {
    if (event.target.closest("#watchDensity")) {
      root.dataset.watchDensity = root.dataset.watchDensity === "compact" ? "detailed" : "compact";
      syncControls();
      const temporary = !save(densityKey, root.dataset.watchDensity);
      document.dispatchEvent(new CustomEvent("stock1:watch-density", { detail: { temporary } }));
      return;
    }
    const target = event.target.closest("#themeToggle, [data-theme-choice]");
    if (!target) return;
    const value = target.dataset.themeChoice || (root.dataset.theme === "classic" ? "graphite" : "classic");
    if (value === root.dataset.theme) return;
    apply(value);
    const temporary = !save(key, root.dataset.theme);
    document.dispatchEvent(new CustomEvent("stock1:appearance", { detail: { temporary } }));
  });
})();
