// Dark mode hero: DNA helix -> sequencing reads -> pileup
(function () {
  const canvas = document.getElementById("helix");
  if (!canvas) return;

  const hero = canvas.closest(".hero");
  const nameEl = hero.querySelector(".hero-name");
  const textEl = hero.querySelector(".hero-text");
  const artEl = hero.querySelector(".hero-art");
  const ctx = canvas.getContext("2d");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const BASE_COLOR = { A: "#6fd3a0", C: "#6aa9ff", G: "#f4a259", T: "#ef6f6c" };
  const PAIR = { A: "T", T: "A", C: "G", G: "C" };
  const RUNG = "#3a4655";
  const READ_BAR = "#2a3542";
  const READ_BOX = "#1b2430";
  const COVERAGE = "#3a4655";
  const MONO = '"JetBrains Mono", Consolas, monospace';

  const GAP = 17;                 // spacing between base pairs along the axis (px)
  const FLOW = 26;                // how fast the sequence travels along the axis (px/s)
  const PERIOD = 230;             // axis length of one full turn (px)
  const SPIN = 0.55;              // rotation speed of the helix (rad/s)
  const GROOVE = Math.PI * 0.75;  // strands sit off-opposite, giving major and minor grooves

  const seq = [];
  for (let i = 0; i < 512; i++) seq.push(randomBase());

  let W = 0, H = 0;
  let path = [];
  let L = 0;
  let amp = 58;
  let wide = true;

  // Pileup
  let pile = null;
  let reads = [];
  let cov = [], altCov = [];
  let phase = "fill", phaseStart = 0, nextReadAt = 0, misses = 0;

  let time = 0;
  let last = null;
  let running = false;
  let frameId = null;

  function randomBase() { return "ACGT"[Math.floor(Math.random() * 4)]; }
  function randInt(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }

  function smoothstep(a, b, x) {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  function ease(t) {
    t = Math.min(1, Math.max(0, t));
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function bezier(p0, p1, p2, p3, t) {
    const u = 1 - t;
    return {
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y
    };
  }

  // Layout
  function buildLayout() {
    const heroBox = hero.getBoundingClientRect();
    let p0, p1, p2, p3;

    if (wide) {
      const nameBox = nameEl.getBoundingClientRect();
      const textBox = textEl.getBoundingClientRect();
      const sx = nameBox.right - heroBox.left + 28;
      const sy = nameBox.top - heroBox.top + nameBox.height * 0.52;
      const cw = 12;
      const x1 = W - Math.max(W * 0.05, 24);
      const x0Min = Math.max(textBox.right - heroBox.left + 48, W * 0.55);
      const cols = Math.max(12, Math.floor((x1 - x0Min) / cw));
      const refY = Math.max(sy + 190, H * 0.6);
      const rowTop = refY + 22, rowH = 19;
      pile = {
        cw, cols, x0: x1 - cols * cw, refY, rowTop, rowH,
        rows: Math.max(3, Math.min(14, Math.floor((H - 30 - rowTop) / rowH) + 1)),
        barTop: refY - 66, barH: 46, letter: 13
      };
      // Gentle slope (a sharp bend makes the inner strand loop)
      const endX = Math.max(sx + 260, W * 0.86);
      const endY = pile.barTop - 30;
      p0 = { x: sx, y: sy };
      p1 = { x: sx + (endX - sx) * 0.55, y: sy };
      p2 = { x: endX - (endX - sx) * 0.25, y: endY };
      p3 = { x: endX, y: endY };
    } else {
      const artBox = artEl.getBoundingClientRect();
      const top = artBox.top - heroBox.top;
      const cw = 10;
      const cols = Math.floor((W - 32) / cw);
      const refY = top + 165;
      const rowTop = refY + 18, rowH = 14;
      pile = {
        cw, cols, x0: (W - cols * cw) / 2, refY, rowTop, rowH,
        rows: Math.max(3, Math.floor((top + artBox.height - 8 - rowTop) / rowH) + 1),
        barTop: refY - 50, barH: 34, letter: 11
      };
      p0 = { x: 0, y: top + 46 };
      p1 = { x: W * 0.5, y: top + 46 };
      p2 = { x: W * 0.72, y: pile.barTop - 26 };
      p3 = { x: W * 0.97, y: pile.barTop - 26 };
    }

    path = [];
    L = 0;
    let prev = null;
    for (let i = 0; i <= 400; i++) {
      const pt = bezier(p0, p1, p2, p3, i / 400);
      if (prev) L += Math.hypot(pt.x - prev.x, pt.y - prev.y);
      pt.s = L;
      path.push(pt);
      prev = pt;
    }
  }

  // Point and normal along the path
  function axisAt(s) {
    let lo = 0, hi = path.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (path[mid].s < s) lo = mid; else hi = mid;
    }
    const a = path[lo], b = path[hi];
    const t = b.s === a.s ? 0 : (s - a.s) / (b.s - a.s);
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: a.x + dx * t, y: a.y + dy * t, nx: -dy / len, ny: dx / len };
  }

  // Helix width
  function ampAt(s) {
    return amp * smoothstep(L * 0.05, L * 0.4, s) * (1 - 0.45 * smoothstep(L * 0.75, L, s));
  }

  // Fade in at the start, out at the shear point
  function fadeAt(s) { return smoothstep(0, L * 0.03, s) * (1 - smoothstep(L * 0.8, L, s)); }

  function strandsAt(s) {
    const p = axisAt(s);
    const a = ampAt(s);
    const ph = (s / PERIOD) * Math.PI * 2 + time * SPIN;
    const o1 = a * Math.sin(ph), o2 = a * Math.sin(ph + GROOVE);
    return {
      x1: p.x + p.nx * o1, y1: p.y + p.ny * o1, d1: Math.cos(ph),
      x2: p.x + p.nx * o2, y2: p.y + p.ny * o2, d2: Math.cos(ph + GROOVE),
      open: amp ? a / amp : 0
    };
  }

  function layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const box = hero.getBoundingClientRect();
    W = box.width;
    H = box.height;
    wide = W >= 900;
    amp = wide ? 58 : 30;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildLayout();
    newSample();
  }

  // Reads

  function newSample() {
    pile.ref = [];
    for (let i = 0; i < pile.cols; i++) pile.ref.push(randomBase());
    // Variants: ~50% (germline) and ~30% (subclonal)
    pile.variants = [];
    const wanted = wide && pile.cols >= 28 ? [0.5, 0.3] : [0.5];
    wanted.forEach(p => {
      let col, tries = 0;
      do { col = randInt(3, pile.cols - 4); tries++; }
      while (tries < 50 && pile.variants.some(v => Math.abs(v.col - col) < 8));
      let alt;
      do { alt = randomBase(); } while (alt === pile.ref[col]);
      pile.variants.push({ col, alt, p });
    });
    pile.pos0 = randInt(10000, 90000);
    pile.taken = Array.from({ length: pile.rows }, () => []);
    reads = [];
    cov = new Array(pile.cols).fill(0);
    altCov = new Array(pile.cols).fill(0);
    phase = "fill";
    phaseStart = time;
    nextReadAt = time + 0.3;
    misses = 0;
  }

  function rowY(r) { return pile.rowTop + r * pile.rowH; }

  function spawnRead() {
    const len = wide ? randInt(8, 15) : randInt(6, 11);
    const start = randInt(0, pile.cols - len);
    const row = pile.taken.findIndex(spans => spans.every(([a, b]) => start + len + 1 <= a || start >= b + 1));
    if (row < 0) { misses++; return; }
    pile.taken[row].push([start, start + len]);

    const bases = pile.ref.slice(start, start + len);
    const mismatches = [];
    for (const v of pile.variants) {
      if (v.col >= start && v.col < start + len && Math.random() < v.p) {
        bases[v.col - start] = v.alt;
        mismatches.push(v.col - start);
      }
    }

    const shear = axisAt(L * 0.94);
    const from = { x: shear.x - len * pile.cw * 0.6 + (Math.random() - 0.5) * 30, y: shear.y + (Math.random() - 0.5) * 20 };
    const to = { x: pile.x0 + start * pile.cw, y: rowY(row) };
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    reads.push({
      start, len, row, bases, mismatches, from, to,
      ctrl: { x: to.x + (from.x - to.x) * 0.35, y: Math.min(from.y, to.y) + 10 },
      spin: (Math.random() - 0.5) * 0.9,
      t0: time, dur: 1.3 + dist / 650,
      landed: false, landedAt: 0
    });
  }

  function update(dt) {
    if (phase === "fill" && time >= nextReadAt) {
      spawnRead();
      nextReadAt = time + (wide ? 0.26 : 0.32);
      if (misses > 24) { phase = "hold"; phaseStart = time; }
    }

    for (const r of reads) {
      if (!r.landed && time - r.t0 >= r.dur) {
        r.landed = true;
        r.landedAt = time;
        for (let i = r.start; i < r.start + r.len; i++) cov[i]++;
        for (const i of r.mismatches) altCov[r.start + i]++;
      }
    }

    if (phase === "hold" && time - phaseStart > 4 && reads.every(r => r.landed)) {
      phase = "clear";
      phaseStart = time;
    }
    if (phase === "clear" && time - phaseStart > 1.4) newSample();
  }

  // Drawing

  function drawHelix() {
    const items = [];
    const travelled = time * FLOW;
    const offset = travelled % GAP;
    const shift = Math.floor(travelled / GAP);

    for (let k = 0; k * GAP + offset <= L; k++) {
      const s = k * GAP + offset;
      const f = fadeAt(s);
      if (f <= 0.01) continue;
      const base = seq[(((k - shift) % seq.length) + seq.length) % seq.length];
      const st = strandsAt(s);
      if (st.open > 0.05) items.push({ type: "rung", d: Math.min(st.d1, st.d2), st, f });
      items.push({ type: "base", d: st.d1, x: st.x1, y: st.y1, b: base, a: f });
      items.push({ type: "base", d: st.d2, x: st.x2, y: st.y2, b: PAIR[base], a: f * Math.min(1, st.open * 1.6) });
    }

    items.sort((p, q) => p.d - q.d);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const it of items) {
      if (it.type === "rung") {
        ctx.globalAlpha = 0.55 * it.f * it.st.open;
        ctx.strokeStyle = RUNG;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(it.st.x1, it.st.y1);
        ctx.lineTo(it.st.x2, it.st.y2);
        ctx.stroke();
        continue;
      }
      const depth01 = (it.d + 1) / 2;
      const size = (wide ? 11 : 9) + (wide ? 7 : 5) * depth01;
      // Fainter back strand
      ctx.globalAlpha = it.a * (0.18 + 0.82 * depth01 * depth01);
      ctx.fillStyle = BASE_COLOR[it.b];
      ctx.font = `700 ${size.toFixed(1)}px ${MONO}`;
      ctx.fillText(it.b, it.x, it.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawPileup() {
    const p = pile;
    const fade = phase === "clear" ? 1 - smoothstep(0, 1.2, time - phaseStart) : 1;
    const colBottom = rowY(p.rows - 1) - p.barTop + 12;
    const hovered = hoveredVariant();

    // Variant columns
    for (const v of p.variants) {
      const support = smoothstep(1, 3, altCov[v.col]);
      if (support <= 0) continue;
      const x = p.x0 + v.col * p.cw;
      ctx.globalAlpha = (v === hovered ? 0.22 : 0.09 * support) * fade;
      ctx.fillStyle = BASE_COLOR[v.alt];
      ctx.fillRect(x, p.barTop - 4, p.cw, colBottom);
      if (v === hovered) {
        ctx.globalAlpha = 0.7 * fade;
        ctx.strokeStyle = BASE_COLOR[v.alt];
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, p.barTop - 3.5, p.cw - 1, colBottom - 1);
      }
    }

    // Coverage
    const maxCov = p.rows;
    for (let i = 0; i < p.cols; i++) {
      const h = (cov[i] / maxCov) * p.barH;
      if (h <= 0) continue;
      const x = p.x0 + i * p.cw + 1, y = p.barTop + p.barH - h, w = p.cw - 2;
      const variant = p.variants.find(v => v.col === i);
      ctx.globalAlpha = 0.9 * fade;
      if (variant && altCov[i] > 0) {
        const altH = h * (altCov[i] / cov[i]);
        ctx.fillStyle = BASE_COLOR[p.ref[i]];
        ctx.fillRect(x, y, w, h - altH);
        ctx.fillStyle = BASE_COLOR[variant.alt];
        ctx.fillRect(x, y + h - altH, w, altH);
      } else {
        ctx.fillStyle = COVERAGE;
        ctx.fillRect(x, y, w, h);
      }
    }

    // Reference
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${p.letter}px ${MONO}`;
    for (let i = 0; i < p.cols; i++) {
      ctx.globalAlpha = 0.85 * (phase === "clear" ? 0.4 + 0.6 * fade : 1);
      ctx.fillStyle = BASE_COLOR[p.ref[i]];
      ctx.fillText(p.ref[i], p.x0 + i * p.cw + p.cw / 2, p.refY);
    }

    // Reads
    for (const r of reads) {
      if (r.landed) {
        const k = smoothstep(0, 0.45, time - r.landedAt);
        const x = p.x0 + r.start * p.cw, y = rowY(r.row);
        ctx.globalAlpha = k * fade;
        ctx.fillStyle = READ_BAR;
        ctx.beginPath();
        ctx.roundRect(x + 1, y - 5.5, r.len * p.cw - 2, 11, 3);
        ctx.fill();
        if (k < 1) drawReadLetters(r, x, y, (1 - k) * fade);
        for (const i of r.mismatches) {
          ctx.globalAlpha = fade;
          ctx.fillStyle = BASE_COLOR[r.bases[i]];
          ctx.font = `700 ${p.letter - 1}px ${MONO}`;
          ctx.fillText(r.bases[i], x + i * p.cw + p.cw / 2, y + 0.5);
        }
      } else {
        const t = ease((time - r.t0) / r.dur);
        const u = 1 - t;
        const x = u * u * r.from.x + 2 * u * t * r.ctrl.x + t * t * r.to.x;
        const y = u * u * r.from.y + 2 * u * t * r.ctrl.y + t * t * r.to.y;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(r.spin * (1 - t));
        ctx.globalAlpha = Math.min(1, (time - r.t0) / 0.25);
        ctx.fillStyle = READ_BOX;
        ctx.strokeStyle = RUNG;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(0, -9, r.len * p.cw, 18, 4);
        ctx.fill();
        ctx.stroke();
        drawReadLetters(r, 0, 0, ctx.globalAlpha);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawReadLetters(r, x, y, alpha) {
    ctx.font = `700 ${pile.letter - 1}px ${MONO}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < r.len; i++) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = BASE_COLOR[r.bases[i]];
      ctx.fillText(r.bases[i], x + i * pile.cw + pile.cw / 2, y + 0.5);
    }
  }

  // Variant hover

  let pointer = null;

  function hoveredVariant() {
    if (!pointer || !pile || phase === "clear") return null;
    const p = pile;
    if (pointer.y < p.barTop - 8 || pointer.y > rowY(p.rows - 1) + 10) return null;
    return p.variants.find(v => {
      const x = p.x0 + v.col * p.cw;
      return altCov[v.col] > 0 && pointer.x >= x - 4 && pointer.x <= x + p.cw + 4;
    }) || null;
  }

  function overPileup() {
    if (!pointer || !pile) return false;
    const p = pile;
    return pointer.x >= p.x0 - 6 && pointer.x <= p.x0 + p.cols * p.cw + 6 &&
      pointer.y >= p.barTop - 8 && pointer.y <= rowY(p.rows - 1) + 10;
  }

  function drawTooltip(v) {
    const p = pile;
    const depth = cov[v.col];
    const alt = altCov[v.col];
    const vaf = depth ? Math.round((alt / depth) * 100) : 0;
    const ref = p.ref[v.col];
    const lines = [
      { parts: [[ref, BASE_COLOR[ref]], [" → ", "#8c97a6"], [v.alt, BASE_COLOR[v.alt]], ["  SNV", "#8c97a6"]], bold: true },
      { parts: [["pos " + (p.pos0 + v.col).toLocaleString("en-US"), "#aeb8c5"]] },
      { parts: [[`depth ${depth}   alt ${alt}   VAF ${vaf}%`, "#d7dee7"]] }
    ];

    ctx.font = `12px ${MONO}`;
    const lineH = 19, pad = 10;
    const widths = lines.map(l => l.parts.reduce((sum, [t]) => sum + ctx.measureText(t).width, 0));
    const boxW = Math.max(...widths) + pad * 2;
    const boxH = lines.length * lineH + pad * 2 - 4;
    let bx = pointer.x + 16, by = pointer.y - boxH - 10;
    if (bx + boxW > W - 8) bx = pointer.x - boxW - 16;
    if (by < 8) by = pointer.y + 18;

    ctx.globalAlpha = 0.96;
    ctx.fillStyle = "#111821";
    ctx.strokeStyle = "#3a4655";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    lines.forEach((l, i) => {
      let x = bx + pad;
      const y = by + pad + i * lineH + 6;
      ctx.font = `${l.bold ? 700 : 400} 12px ${MONO}`;
      for (const [t, color] of l.parts) {
        ctx.fillStyle = color;
        ctx.fillText(t, x, y);
        x += ctx.measureText(t).width;
      }
    });
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawPileup();
    drawHelix();
    const v = hoveredVariant();
    if (v) drawTooltip(v);
    hero.style.cursor = active && overPileup() ? (v ? "pointer" : "crosshair") : "";
  }

  hero.addEventListener("pointermove", e => {
    const box = hero.getBoundingClientRect();
    pointer = { x: e.clientX - box.left, y: e.clientY - box.top };
    if (active && !running) draw();
  });

  hero.addEventListener("pointerleave", () => {
    pointer = null;
    if (active && !running) draw();
  });

  function frame(now) {
    if (!running) return;
    const dt = last === null ? 1 / 60 : Math.min((now - last) / 1000, 0.05);
    last = now;
    time += dt;
    update(dt);
    draw();
    frameId = requestAnimationFrame(frame);
  }

  // Start/stop
  let active = document.documentElement.dataset.theme !== "light";
  let visible = true;
  let ready = false;

  function start() {
    if (running || reduceMotion || !active || !visible || document.hidden) return;
    running = true;
    last = null;
    frameId = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (frameId) cancelAnimationFrame(frameId);
  }

  // Reduced motion: single still frame
  function drawStill() {
    for (let i = 0; i < 60 * 40 && phase === "fill"; i++) {
      time += 1 / 60;
      update(1 / 60);
    }
    for (let i = 0; i < 60 * 3; i++) {
      time += 1 / 60;
      update(1 / 60);
      if (phase === "clear") break;
    }
    draw();
  }

  function show() {
    layout();
    if (reduceMotion) drawStill(); else start();
  }

  function setActive(on) {
    active = on;
    if (!ready) return;
    if (on) show();
    else { stop(); ctx.clearRect(0, 0, W, H); hero.style.cursor = ""; }
  }

  function init() {
    ready = true;
    const resizeObserver = new ResizeObserver(() => {
      if (!active) return;
      layout();
      if (reduceMotion) drawStill(); else if (!running) draw();
    });
    resizeObserver.observe(hero);
    const visibilityObserver = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      visible ? start() : stop();
    });
    visibilityObserver.observe(hero);
    document.addEventListener("visibilitychange", () => {
      document.hidden ? stop() : start();
    });
    if (active) show();
  }

  window.HeroArt = window.HeroArt || {};
  window.HeroArt.helix = { setActive };

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(init);
  } else {
    window.addEventListener("load", init);
  }
})();
