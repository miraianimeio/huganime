// Guides page: tabs. The address ?t=access or ?t=playback picks the tab, and clicking a tab switches without reloading.
(() => {
  const tabs = [...document.querySelectorAll(".gd_tab")];
  const panels = [...document.querySelectorAll(".gd_panel")];
  const names = tabs.map((t) => t.dataset.tab);

  function show(name, push) {
    if (!names.includes(name)) name = names[0];
    tabs.forEach((t) => {
      const on = t.dataset.tab === name;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
    });
    panels.forEach((p) => { p.hidden = p.dataset.panel !== name; });
    if (push) history.pushState({ t: name }, "", "/guides?t=" + name);
  }

  document.addEventListener("click", (e) => {
    const link = e.target.closest("a[data-tab]");
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    show(link.dataset.tab, true);
    document.querySelector(".gd_title")?.scrollIntoView({ block: "start", behavior: "smooth" });
  });

  window.addEventListener("popstate", () => show(new URLSearchParams(location.search).get("t"), false));
  show(new URLSearchParams(location.search).get("t"), false);
})();
