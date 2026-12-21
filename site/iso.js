// Vigil isometric scene renderer: draws boxes, floors, flows and moving packets as plain SVG.
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const K = 0.8660254;
  const PAL = {
    white: ["#3a2b27", "#2d211e", "#231a17", "#bba9a1"],
    green: ["#ff7a3d", "#e8501a", "#b93a10", "#fff3ea"],
    black: ["#3d1a10", "#2c120b", "#200c07", "#ffc247"],
    red: ["#ff5c86", "#e0335f", "#b3264a", "#fff0f4"],
    sand: ["#4d4234", "#3f362b", "#332b22", "#e6d4ad"],
    mint: ["#5a2a1c", "#4a2216", "#3b1b11", "#ffc9a8"],
    gray: ["#2d211e", "#241a17", "#1c1412", "#937c75"],
  };

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function Scene(svg, opts) {
    this.svg = svg;
    this.u = (opts && opts.u) || 32;
    this.bounds = [1e9, 1e9, -1e9, -1e9];
    this.root = el("g", {}, svg);
    this.layers = { floor: el("g", {}, this.root), flow: el("g", {}, this.root), obj: el("g", {}, this.root), fx: el("g", {}, this.root) };
    this.items = [];
    svg.classList.add("iso");
    const defs = el("defs", {}, svg);
    const f = el("filter", { id: (svg.id || "s") + "-sh", x: "-50%", y: "-50%", width: "200%", height: "200%" }, defs);
    el("feGaussianBlur", { stdDeviation: 18 }, f);
    this.shadowId = f.id;
  }
  Scene.prototype.p = function (x, y, z) {
    const u = this.u;
    return [(x - y) * K * u, (x + y) * 0.5 * u - (z || 0) * u];
  };
  Scene.prototype.grow = function (pts) {
    const b = this.bounds;
    for (const [x, y] of pts) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  };
  Scene.prototype.poly = function (pts3, attrs, parent) {
    const pts = pts3.map((q) => this.p(q[0], q[1], q[2]));
    this.grow(pts);
    return el("polygon", Object.assign({ points: pts.map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join(" ") }, attrs), parent);
  };
  // text lying on a plane: "top", "left" (the y+d face) or "right" (the x+w face)
  Scene.prototype.text = function (str, at, plane, size, fill, parent, weight) {
    const [X, Y] = this.p(at[0], at[1], at[2]);
    const m = plane === "top" ? [K, 0.5, -K, 0.5] : plane === "left" ? [K, 0.5, 0, 1] : [K, -0.5, 0, 1];
    const t = el("text", { transform: `matrix(${m.join(",")},${X.toFixed(1)},${Y.toFixed(1)})`, "font-size": size, fill, "font-weight": weight || 600, "letter-spacing": "0.02em" }, parent);
    t.textContent = str;
    return t;
  };

  Scene.prototype.floor = function (x0, y0, nx, ny, o) {
    o = o || {};
    const g = el("g", {}, this.layers.floor);
    const th = o.thick == null ? 0.35 : o.thick;
    // drop shadow
    const c = this.p(x0 + nx / 2, y0 + ny / 2, -th);
    const sh = el("ellipse", { cx: c[0], cy: c[1] + 26, rx: (nx + ny) * K * this.u * 0.55, ry: (nx + ny) * 0.27 * this.u, fill: "rgba(0,0,0,.55)", filter: `url(#${this.shadowId})` }, g);
    // slab sides
    this.poly([[x0, y0 + ny, 0], [x0 + nx, y0 + ny, 0], [x0 + nx, y0 + ny, -th], [x0, y0 + ny, -th]], { fill: "#221714" }, g);
    this.poly([[x0 + nx, y0, 0], [x0 + nx, y0 + ny, 0], [x0 + nx, y0 + ny, -th], [x0 + nx, y0, -th]], { fill: "#170f0c" }, g);
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const alt = (i + j) % 2 === 0;
        this.poly([[x0 + i, y0 + j, 0], [x0 + i + 1, y0 + j, 0], [x0 + i + 1, y0 + j + 1, 0], [x0 + i, y0 + j + 1, 0]], { fill: alt ? "#1e1411" : "#180f0d", stroke: "#2e201c", "stroke-width": 1 }, g);
      }
    return g;
  };

  // b = {x,y,z,w,d,h,c,label,slots:[..],slotSide,top:'shield'|'fan'|text,id,cls}
  Scene.prototype.box = function (b) {
    const { x, y } = b, z = b.z || 0, w = b.w || 1, d = b.d || 1, h = b.h || 1;
    const P = PAL[b.c || "white"];
    const g = el("g", { class: "node " + (b.cls || "") }, null);
    if (b.id) g.id = b.id;
    g.__sort = x + w + y + d + z * 0.01;
    this.poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], { fill: P[1] }, g);
    this.poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], { fill: P[2] }, g);
    this.poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], { fill: P[0] }, g);
    // edge highlight
    const e1 = this.p(x, y + d, z + h), e2 = this.p(x + w, y + d, z + h), e3 = this.p(x + w, y, z + h);
    el("polyline", { points: [e1, e2, e3].map((q) => q.join(",")).join(" "), fill: "none", stroke: "rgba(255,255,255,.10)", "stroke-width": 1 }, g);
    // slots on the left (front) face
    if (b.slots) {
      const n = b.slots.length, pad = 0.12, sh = (h - pad * (n + 1)) / n;
      b.slots.forEach((s, i) => {
        const zt = z + h - pad - i * (sh + pad), zb = zt - sh;
        const sx0 = x + 0.12, sx1 = x + Math.min(w - 0.12, 0.12 + Math.max(0.5, w * 0.62));
        this.poly([[sx0, y + d, zb], [sx1, y + d, zb], [sx1, y + d, zt], [sx0, y + d, zt]], { fill: b.c === "black" ? "#3a1a12" : b.c === "green" ? "#d9380c" : "rgba(255,255,255,.07)", stroke: b.c === "white" || b.c === "mint" || b.c === "sand" ? "rgba(255,255,255,.07)" : "none" }, g);
        if (s) this.text(s, [sx0 + 0.07, y + d, zt - sh * 0.5 + 0.09], "left", Math.min(9, sh * this.u * 0.55), P[3], g);
        // tiny LEDs
        const lx = x + w - 0.22;
        if (lx > sx1 + 0.05) {
          const c = this.p(lx, y + d, zt - sh / 2);
          el("circle", { cx: c[0], cy: c[1], r: 1.6, fill: b.c === "red" ? "#fff" : "#ffc247" }, g);
        }
      });
    }
    if (b.label) this.text(b.label, [x + 0.16, y + 0.2, z + h], "top", b.labelSize || 10, b.labelColor || P[3], g, 700);
    if (b.top === "shield") this.shield(x + w / 2, y + d / 2, z + h, Math.min(w, d), g);
    if (b.top === "fan") {
      for (const [fx, fy] of [[x + w * 0.32, y + d * 0.5], [x + w * 0.68, y + d * 0.5]]) {
        const c = this.p(fx, fy, z + h);
        el("ellipse", { cx: c[0], cy: c[1], rx: this.u * 0.36, ry: this.u * 0.21, fill: "#1f0d08" }, g);
        el("ellipse", { cx: c[0], cy: c[1], rx: this.u * 0.1, ry: this.u * 0.06, fill: "#555" }, g);
      }
    }
    if (b.x2) {
      const c = this.p(x + w / 2, y + d / 2, z + h);
      el("path", { d: `M${c[0] - 5},${c[1] - 3} l10,6 M${c[0] + 5},${c[1] - 3} l-10,6`, stroke: "#fff", "stroke-width": 2, "stroke-linecap": "round" }, g);
    }
    this.items.push(g);
    return g;
  };
  // a flat glowing shield marker sitting on a top face
  Scene.prototype.shield = function (cx, cy, cz, size, parent) {
    const c = this.p(cx, cy, cz);
    const g = el("g", { class: "shield", transform: `translate(${c[0]},${c[1]})` }, parent);
    const ring = el("ellipse", { rx: this.u * size * 0.5, ry: this.u * size * 0.29, fill: "none", stroke: "#ffc247", "stroke-width": 1.5, class: "ring" }, g);
    const s = this.u * 0.62 * Math.min(size, 1.5) / 1.5;
    const bob = el("g", {}, g);
    el("animateTransform", { attributeName: "transform", type: "translate", values: "0 0;0 -4;0 0", dur: "3.2s", repeatCount: "indefinite" }, bob);
    el("path", { d: `M0,${-s * 1.9} l${s * 0.82},${s * 0.34} v${s * 0.7} c0,${s * 0.62} -${s * 0.36},${s * 1.02} -${s * 0.82},${s * 1.22} c-${s * 0.46},-${s * 0.2} -${s * 0.82},-${s * 0.6} -${s * 0.82},-${s * 1.22} v-${s * 0.7}z`, fill: "#ff5a1f", stroke: "#b93a10", "stroke-width": 1.2 }, bob);
    el("path", { d: `M${-s * 0.34},${-s * 0.95} l${s * 0.25},${s * 0.25} l${s * 0.45},-${s * 0.5}`, fill: "none", stroke: "#fff", "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round" }, bob);
    return g;
  };
  Scene.prototype.flow = function (pts, o) {
    o = o || {};
    const q = pts.map((a) => this.p(a[0], a[1], a[2] || 0.02));
    return el("polyline", { points: q.map((a) => a.join(",")).join(" "), fill: "none", stroke: o.color || "#4a3530", "stroke-width": o.width || 1.4, class: o.still ? "" : "flow", opacity: o.opacity || 1 }, this.layers.flow);
  };
  Scene.prototype.chip = function (x, y, z, c, s) {
    // small packet cube that can be moved with move()
    s = s || 0.32;
    const P = PAL[c || "green"];
    const g = el("g", { class: "pk", opacity: 0 }, this.layers.fx);
    const inner = el("g", {}, g);
    const o = [-s / 2, -s / 2];
    const pts = (a) => a.map((q) => this.p(o[0] + q[0], o[1] + q[1], q[2])).map((q) => q.join(",")).join(" ");
    el("polygon", { points: pts([[0, s, 0], [s, s, 0], [s, s, s], [0, s, s]]), fill: P[1] }, inner);
    el("polygon", { points: pts([[s, 0, 0], [s, s, 0], [s, s, s], [s, 0, s]]), fill: P[2] }, inner);
    el("polygon", { points: pts([[0, 0, s], [s, 0, s], [s, s, s], [0, s, s]]), fill: P[0] }, inner);
    g.__at = [x, y, z || 0];
    this.place(g, x, y, z || 0);
    return g;
  };
  Scene.prototype.place = function (g, x, y, z) {
    const c = this.p(x, y, z);
    g.setAttribute("transform", `translate(${c[0].toFixed(1)},${c[1].toFixed(1)})`);
    g.__at = [x, y, z];
  };
  // move a packet along 3D waypoints; resolves when done
  Scene.prototype.move = function (g, pts, ms) {
    return new Promise((res) => {
      const segs = [];
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1], (b[2] || 0) - (a[2] || 0));
        segs.push([a, b, L]); total += L;
      }
      const t0 = performance.now();
      g.setAttribute("opacity", 1);
      const step = (now) => {
        let t = Math.min(1, (now - t0) / ms);
        t = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        let d = t * total;
        for (const [a, b, L] of segs) {
          if (d <= L || L === 0) {
            const k = L ? d / L : 1;
            this.place(g, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * k);
            break;
          }
          d -= L;
        }
        if (t < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
  };
  Scene.prototype.burst = function (x, y, z, color) {
    const c = this.p(x, y, z);
    const r = el("circle", { cx: c[0], cy: c[1], r: 4, fill: "none", stroke: color || "#ff3d6e", "stroke-width": 2 }, this.layers.fx);
    el("animate", { attributeName: "r", from: 4, to: 34, dur: "0.6s", fill: "freeze" }, r);
    el("animate", { attributeName: "opacity", from: 1, to: 0, dur: "0.6s", fill: "freeze" }, r);
    setTimeout(() => r.remove(), 700);
  };
  Scene.prototype.finish = function (pad) {
    this.items.sort((a, b) => a.__sort - b.__sort).forEach((g) => this.layers.obj.appendChild(g));
    pad = pad == null ? 24 : pad;
    const b = this.bounds;
    this.svg.setAttribute("viewBox", [b[0] - pad, b[1] - pad - 30, b[2] - b[0] + pad * 2, b[3] - b[1] + pad * 2 + 60].map((v) => v.toFixed(0)).join(" "));
    return this;
  };
  // screen position (as % of the svg box) of a 3D point, for HTML overlays
  Scene.prototype.pct = function (x, y, z) {
    const vb = this.svg.viewBox.baseVal, c = this.p(x, y, z);
    return [((c[0] - vb.x) / vb.width) * 100, ((c[1] - vb.y) / vb.height) * 100];
  };

  window.ISO = { Scene, el, PAL };
})();
