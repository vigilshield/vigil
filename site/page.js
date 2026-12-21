// sub-pages: mobile menu, copy buttons on code, table-of-contents highlight
(() => {
  const b = document.getElementById("burger"), m = document.getElementById("mnav");
  if (b && m) { b.onclick = () => b.setAttribute("aria-expanded", m.classList.toggle("open")); m.querySelectorAll("a").forEach((a) => (a.onclick = () => { m.classList.remove("open"); b.setAttribute("aria-expanded", "false"); })); }
  document.querySelectorAll(".prose pre").forEach((pre) => {
    const c = document.createElement("button"); c.className = "cp"; c.textContent = "copy";
    c.onclick = () => navigator.clipboard.writeText((pre.querySelector("code") || pre).textContent).then(() => { c.textContent = "copied"; setTimeout(() => (c.textContent = "copy"), 1200); });
    pre.appendChild(c);
  });
  const links = [...document.querySelectorAll(".toc a")];
  if (links.length && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) links.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + e.target.id)); }), { rootMargin: "-90px 0px -65% 0px" });
    document.querySelectorAll(".prose section[id]").forEach((s) => io.observe(s));
  }
})();
