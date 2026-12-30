(() => {
  "use strict";

  const nav = document.getElementById("global-nav");
  const globalHeader = document.getElementById("global-header");
  const sheet = document.getElementById("settings-sheet");
  if (!nav || !sheet || !globalHeader) return;
  let previousRoute = "home";

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const themeLabel = document.getElementById("settings-theme-label");

  function setTheme(paper) {
    document.body.classList.toggle("theme-paper", paper);
    document.body.classList.remove("theme-sun");
    if (themeLabel) themeLabel.textContent = paper ? "Papel" : "Meia-noite";
    if (themeMeta) themeMeta.content = paper ? "#f3f6fb" : "#0b0b10";
    try {
      localStorage.setItem("caderno-v4-theme", paper ? "paper" : "midnight");
    } catch (error) {
      console.warn("Falha salvando o tema:", error);
    }
  }

  try {
    setTheme(localStorage.getItem("caderno-v4-theme") === "paper");
  } catch (error) {
    console.warn("Falha lendo o tema salvo:", error);
  }

  function navigate(route) {
    const manager = window.RepertoireManager;
    if (!manager || typeof manager.navigate !== "function") {
      console.error("Navegação do repertório ainda não está disponível.");
      return;
    }
    if (route === "search") {
      manager.navigate("library");
      requestAnimationFrame(() => {
        const input = document.getElementById("manager-library-search");
        if (input) input.focus({ preventScroll: true });
      });
      return;
    }
    if (route === "settings") {
      if (window.GuitarTuner) window.GuitarTuner.stop();
      const currentActive = nav.querySelector(".global-nav-item.active[data-global-route]");
      previousRoute = currentActive && currentActive.dataset.globalRoute !== "settings"
        ? currentActive.dataset.globalRoute
        : "settings";
      document.body.classList.add("manager-settings-active");
      sheet.classList.remove("hidden");
      nav.querySelectorAll(".global-nav-item[data-global-route]").forEach(button => {
        button.classList.toggle("active", button.dataset.globalRoute === "settings");
      });
      return;
    }
    previousRoute = route;
    manager.navigate(route);
  }

  globalHeader.addEventListener("click", event => {
    const routeButton = event.target.closest("[data-global-route]");
    if (routeButton) {
      event.preventDefault();
      navigate(routeButton.dataset.globalRoute);
    }
  });

  nav.addEventListener("click", event => {
    const routeButton = event.target.closest("[data-global-route]");
    if (routeButton) {
      navigate(routeButton.dataset.globalRoute);
      return;
    }
    if (event.target.closest(".global-rail-toggle")) {
      const expanded = document.body.classList.toggle("nav-expanded");
      const toggle = nav.querySelector(".global-rail-toggle");
      toggle.setAttribute("aria-label", expanded ? "Recolher navegação" : "Expandir navegação");
      toggle.title = expanded ? "Recolher navegação" : "Expandir navegação";
      try {
        localStorage.setItem("caderno-v4-nav-expanded", String(expanded));
      } catch (error) {
        console.warn("Falha salvando a preferência de navegação:", error);
      }
    }
  });

  document.addEventListener("click", event => {
    const themeButton = event.target.closest('[data-global-action="theme"]');
    if (themeButton) {
      setTheme(!document.body.classList.contains("theme-paper"));
      return;
    }

    const settingsAction = event.target.closest("[data-settings-action]");
    if (settingsAction) {
      sheet.classList.add("hidden");
      navigate(settingsAction.dataset.settingsAction);
      return;
    }
    if (event.target.closest("[data-settings-close]") || event.target === sheet) {
      sheet.classList.add("hidden");
      document.body.classList.remove("manager-settings-active");
      document.querySelector('[data-global-route="settings"]')?.classList.remove("active");
      document.querySelectorAll(".global-nav-item[data-global-route]").forEach(button => {
        button.classList.toggle("active", button.dataset.globalRoute === previousRoute);
      });
      return;
    }
    if (event.target.closest("[data-quick-reset]")) {
      navigate("library");
      const search = document.getElementById("manager-library-search");
      const filter = document.getElementById("manager-tag-filter");
      if (search) search.value = "";
      if (filter) filter.value = "";
      document.querySelectorAll(".quick-filter").forEach(button => button.classList.toggle("active", button.hasAttribute("data-quick-reset")));
      if (search) search.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !sheet.classList.contains("hidden")) {
      sheet.classList.add("hidden");
      document.body.classList.remove("manager-settings-active");
      document.querySelector('[data-global-route="settings"]')?.classList.remove("active");
      document.querySelectorAll(".global-nav-item[data-global-route]").forEach(button => {
        button.classList.toggle("active", button.dataset.globalRoute === previousRoute);
      });
    }
  });

  try {
    document.body.classList.toggle("nav-expanded", localStorage.getItem("caderno-v4-nav-expanded") === "true");
  } catch (error) {
    console.warn("Falha lendo a preferência de navegação:", error);
  }

})();
