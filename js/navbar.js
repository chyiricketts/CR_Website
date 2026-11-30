document.addEventListener('partials:loaded', () => {
  const navToggle = document.getElementById("nav-toggle");
  const navLeft = document.querySelector(".nav-left");

  navToggle.addEventListener("click", () => {
    navLeft.classList.toggle("active");
  });

  // Highlight current page
  const here = location.pathname.replace(/index\.html$/, "");
  navLeft.querySelectorAll("a").forEach(link => {
    const target = new URL(link.href, location.href);
    if (target.origin !== location.origin) return;
    const path = target.pathname.replace(/index\.html$/, "");
    if (path === here || (path.endsWith("/blog/") && here.includes("/blog/"))) {
      link.setAttribute("aria-current", "page");
    }
  });

  let lastScrollY = window.scrollY;
  const navbar = document.querySelector(".navigation");

  window.addEventListener("scroll", () => {
    const currentScrollY = window.scrollY;
    if (currentScrollY > lastScrollY && currentScrollY > 80) {
      navbar.classList.add("nav-hidden");
    } else {
      navbar.classList.remove("nav-hidden");
    }
    lastScrollY = currentScrollY;
  });
});