// Light/dark toggle. The saved theme is set in each page's <head> so there's no flash.
(function () {
  const root = document.documentElement;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let turns = 0;

  function apply(theme) {
    if (theme === "light") root.dataset.theme = "light";
    else delete root.dataset.theme;

    try { localStorage.setItem("theme", theme); } catch (e) {}

    const art = window.HeroArt || {};
    if (art.helix) art.helix.setActive(theme === "dark");
    if (art.tissue) art.tissue.setActive(theme === "light");

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#ffffff" : "#0b1016");
  }

  document.addEventListener("partials:loaded", () => {
    const button = document.querySelector(".theme-toggle");
    if (!button) return;
    const icon = button.querySelector("svg");

    button.addEventListener("click", () => {
      turns += 1;
      icon.style.transform = `rotate(${turns * 180}deg)`;
      const next = root.dataset.theme === "light" ? "dark" : "light";
      if (document.startViewTransition && !reduceMotion) {
        document.startViewTransition(() => apply(next));
      } else {
        apply(next);
      }
    });
  });
})();
