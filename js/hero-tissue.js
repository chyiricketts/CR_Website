// Light mode hero: H&E section -> spatial transcriptomics spots
(function () {
  const canvas = document.getElementById("helix");
  if (!canvas) return;

  const hero = canvas.closest(".hero");
  const textEl = hero.querySelector(".hero-text");
  const artEl = hero.querySelector(".hero-art");
  const ctx = canvas.getContext("2d");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const CLUSTER_COLORS = ["#e45756", "#4c78a8", "#f2b134", "#54a24b", "#9d6fc4"];
  const GENE_RAMP = ["#fcfdbf", "#fd9b6b", "#d3436e", "#6a1c81", "#2c115f"];
  const NUCLEUS = ["#5a3d8a", "#4b2f78", "#3f2a6b", "#6a4a98"];

  // Phase start times (s)
  const T_PAINT = 0.8, T_HOLD1 = 4.0, T_RECOLOR = 6.8, T_CLEAR = 12.6, T_END = 15.0;
  const SWEEP = 3.0;

  let W = 0, H = 0, dpr = 1;
  let blob = null;
  let tissue = null;      // offscreen canvas holding the stained section
  let spots = [];
  let seeds = [];
  let nuclei = [];
  let clusterStats = [];
  let pointer = null;
  let sweepDir = { x: 1, y: 0 };
  let sweepMin = 0, sweepMax = 1;

  let time = 0, cycleStart = 0, firstCycle = true;
  let last = null, running = false, frameId = null;
  let active = document.documentElement.dataset.theme === "light";
  let visible = true, ready = false;

  function rand(a, b) { return a + Math.random() * (b - a); }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function mix(c1, c2, t) {
    return [c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t, c1[2] + (c2[2] - c1[2]) * t];
  }

  function ramp(stops, v) {
    const x = Math.min(0.999, Math.max(0, v)) * (stops.length - 1);
    const i = Math.floor(x);
    return mix(hexToRgb(stops[i]), hexToRgb(stops[i + 1]), x - i);
  }

  function ease(t) {
    t = Math.min(1, Math.max(0, t));
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  // Tissue outline
  function makeBlob() {
    const heroBox = hero.getBoundingClientRect();
    let x0, x1, y0, y1;
    if (W >= 900) {
      const textBox = textEl.getBoundingClientRect();
      x0 = textBox.right - heroBox.left + 48;
      x1 = W - Math.max(W * 0.05, 24);
      y0 = 48;
      y1 = H - 48;
    } else {
      const artBox = artEl.getBoundingClientRect();
      x0 = 16;
      x1 = W - 16;
      y0 = artBox.top - heroBox.top + 10;
      y1 = y0 + artBox.height - 20;
    }
    const rx = ((x1 - x0) / 2) * 0.94;
    const ry = Math.min(((y1 - y0) / 2) * 0.94, rx * 1.2);
    return {
      cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx, ry,
      wobble: [rand(0, 6.28), rand(0, 6.28), rand(0, 6.28)]
    };
  }

  // Distance from centre (1 = edge)
  function blobDist(x, y) {
    const dx = (x - blob.cx) / blob.rx;
    const dy = (y - blob.cy) / blob.ry;
    const a = Math.atan2(dy, dx);
    const w = blob.wobble;
    const edge = 1 + 0.07 * Math.sin(3 * a + w[0]) + 0.045 * Math.sin(5 * a + w[1]) + 0.025 * Math.sin(8 * a + w[2]);
    return Math.hypot(dx, dy) / edge;
  }

  function traceBlob(c) {
    c.beginPath();
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const w = blob.wobble;
      const edge = 1 + 0.07 * Math.sin(3 * a + w[0]) + 0.045 * Math.sin(5 * a + w[1]) + 0.025 * Math.sin(8 * a + w[2]);
      const x = blob.cx + Math.cos(a) * blob.rx * edge;
      const y = blob.cy + Math.sin(a) * blob.ry * edge;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
  }

  // Cluster regions
  function clusterAt(x, y) {
    const wx = x + Math.sin(y * 0.021) * 18 + Math.sin(y * 0.047 + 1.3) * 8;
    const wy = y + Math.cos(x * 0.019) * 18;
    let best = 0, bestD = Infinity;
    seeds.forEach((s, k) => {
      const d = Math.hypot(wx - s.x, wy - s.y) * s.w;
      if (d < bestD) { bestD = d; best = k; }
    });
    return best;
  }

  function makeSeeds() {
    seeds = [];
    for (let k = 0; k < CLUSTER_COLORS.length; k++) {
      let x, y;
      do {
        x = blob.cx + rand(-1, 1) * blob.rx;
        y = blob.cy + rand(-1, 1) * blob.ry;
      } while (blobDist(x, y) > 0.85);
      seeds.push({ x, y, w: rand(0.75, 1.25), density: rand(0.35, 1) });
    }
  }

  function makeTissue() {
    tissue = document.createElement("canvas");
    tissue.width = Math.round(W * dpr);
    tissue.height = Math.round(H * dpr);
    const c = tissue.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Stroma
    const g = c.createRadialGradient(blob.cx, blob.cy, 0, blob.cx, blob.cy, Math.max(blob.rx, blob.ry));
    g.addColorStop(0, "#f8dbe6");
    g.addColorStop(1, "#eeb9cd");
    traceBlob(c);
    c.fillStyle = g;
    c.fill();
    c.save();
    traceBlob(c);
    c.clip();

    // Collagen fibres
    c.strokeStyle = "rgba(214, 120, 160, 0.28)";
    c.lineWidth = 1.2;
    for (let i = 0; i < 70; i++) {
      const x = blob.cx + rand(-1, 1) * blob.rx;
      const y = blob.cy + rand(-1, 1) * blob.ry;
      const a = Math.sin(x * 0.01) + Math.cos(y * 0.012);
      const len = rand(30, 80);
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + rand(-8, 8), y + Math.sin(a) * len * 0.5 + rand(-8, 8),
        x + Math.cos(a) * len, y + Math.sin(a) * len);
      c.stroke();
    }

    // Glands
    const lumens = [];
    for (let i = 0; i < 5; i++) {
      const x = blob.cx + rand(-0.6, 0.6) * blob.rx;
      const y = blob.cy + rand(-0.6, 0.6) * blob.ry;
      if (lumens.some(l => Math.hypot(l.x - x, l.y - y) < 70)) continue;
      lumens.push({ x, y, rx: rand(14, 26), ry: rand(9, 16), rot: rand(0, Math.PI) });
    }
    nuclei = [];
    lumens.forEach(l => {
      c.fillStyle = "#fcf1f5";
      c.beginPath();
      c.ellipse(l.x, l.y, l.rx, l.ry, l.rot, 0, Math.PI * 2);
      c.fill();
      const n = Math.round((l.rx + l.ry) * 0.9);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const ex = Math.cos(a) * (l.rx + 4), ey = Math.sin(a) * (l.ry + 4);
        nuclei.push({
          x: l.x + ex * Math.cos(l.rot) - ey * Math.sin(l.rot),
          y: l.y + ex * Math.sin(l.rot) + ey * Math.cos(l.rot),
          rx: 3.2, ry: 2.2, rot: a + l.rot + Math.PI / 2
        });
      }
    });

    // Nuclei
    const minGap = W >= 900 ? 7.5 : 6.5;
    for (let tries = 0; tries < 5000; tries++) {
      const x = blob.cx + rand(-1, 1) * blob.rx * 1.1;
      const y = blob.cy + rand(-1, 1) * blob.ry * 1.1;
      if (blobDist(x, y) > 0.97) continue;
      if (lumens.some(l => Math.hypot((x - l.x) / (l.rx + 6), (y - l.y) / (l.ry + 6)) < 1)) continue;
      if (Math.random() > seeds[clusterAt(x, y)].density) continue;
      if (nuclei.some(n => Math.abs(n.x - x) < minGap && Math.abs(n.y - y) < minGap)) continue;
      nuclei.push({ x, y, rx: rand(2.4, 4), ry: rand(1.8, 3), rot: rand(0, Math.PI) });
    }

    nuclei.forEach(n => {
      c.globalAlpha = rand(0.7, 0.95);
      c.fillStyle = NUCLEUS[Math.floor(Math.random() * NUCLEUS.length)];
      c.beginPath();
      c.ellipse(n.x, n.y, n.rx, n.ry, n.rot, 0, Math.PI * 2);
      c.fill();
    });
    c.globalAlpha = 1;
    c.restore();

    traceBlob(c);
    c.strokeStyle = "rgba(205, 120, 155, 0.55)";
    c.lineWidth = 1.5;
    c.stroke();
  }

  // Spot grid
  function makeSpots() {
    spots = [];
    const gap = W >= 900 ? 15 : 12;
    const rowH = gap * 0.866;
    const angle = (20 * Math.PI) / 180;
    sweepDir = { x: Math.cos(angle), y: Math.sin(angle) };
    sweepMin = Infinity;
    sweepMax = -Infinity;
    let row = 0;
    for (let y = blob.cy - blob.ry * 1.1; y <= blob.cy + blob.ry * 1.1; y += rowH, row++) {
      for (let x = blob.cx - blob.rx * 1.1 + (row % 2) * gap / 2; x <= blob.cx + blob.rx * 1.1; x += gap) {
        if (blobDist(x, y) > 0.95) continue;
        const proj = x * sweepDir.x + y * sweepDir.y;
        sweepMin = Math.min(sweepMin, proj);
        sweepMax = Math.max(sweepMax, proj);
        const k = clusterAt(x, y);
        spots.push({ x, y, r: gap * 0.36, proj, k, cluster: hexToRgb(CLUSTER_COLORS[k]), gene: null, v: 0, scale: 0, toGene: 0 });
      }
    }
    // Spot and cluster stats
    spots.forEach((s, i) => {
      s.barcode = barcode(i);
      s.nuclei = nuclei.filter(n => Math.hypot(n.x - s.x, n.y - s.y) < s.r * 1.4).length;
    });
    clusterStats = CLUSTER_COLORS.map(() => ({ spots: 0, nuclei: 0 }));
    spots.forEach(s => clusterStats[s.k].spots++);
    nuclei.forEach(n => clusterStats[clusterAt(n.x, n.y)].nuclei++);
    makeGene();
  }

  // Spot barcode
  function barcode(i) {
    let h = (i * 7919 + 104729) >>> 0, out = "";
    for (let k = 0; k < 8; k++) {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      out += "ACGT"[h >>> 30];
    }
    return out + "-1";
  }

  // Gene expression pattern
  function makeGene() {
    const hot = seeds[Math.floor(Math.random() * seeds.length)];
    const p1 = rand(0, 6.28), p2 = rand(0, 6.28);
    const spread = Math.max(blob.rx, blob.ry) * rand(0.45, 0.7);
    spots.forEach(s => {
      const d = Math.hypot(s.x - hot.x, s.y - hot.y) / spread;
      const v = 0.75 * Math.exp(-d * d) + 0.25 * (0.5 + 0.5 * Math.sin(s.x * 0.02 + p1) * Math.cos(s.y * 0.025 + p2));
      s.v = v;
      s.gene = ramp(GENE_RAMP, v);
    });
  }

  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const box = hero.getBoundingClientRect();
    W = box.width;
    H = box.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    blob = makeBlob();
    makeSeeds();
    makeTissue();
    makeSpots();
    cycleStart = time;
    firstCycle = true;
  }

  // Drawing

  function frontAt(t0, t) {
    const p = ease((t - t0) / SWEEP);
    return sweepMin - 30 + (sweepMax - sweepMin + 60) * p;
  }

  function drawScanLine(front, alpha) {
    if (alpha <= 0) return;
    const cx = sweepDir.x * front, cy = sweepDir.y * front;
    const nx = -sweepDir.y, ny = sweepDir.x;
    const reach = Math.max(blob.rx, blob.ry) * 1.3;
    const k = (blob.cx - cx) * nx + (blob.cy - cy) * ny;
    const mx = cx + nx * k, my = cy + ny * k;
    const grad = ctx.createLinearGradient(mx - nx * reach, my - ny * reach, mx + nx * reach, my + ny * reach);
    grad.addColorStop(0, "rgba(107, 47, 138, 0)");
    grad.addColorStop(0.5, `rgba(107, 47, 138, ${0.55 * alpha})`);
    grad.addColorStop(1, "rgba(107, 47, 138, 0)");
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx - nx * reach, my - ny * reach);
    ctx.lineTo(mx + nx * reach, my + ny * reach);
    ctx.stroke();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    const t = time - cycleStart;

    ctx.globalAlpha = firstCycle ? ease(t / 0.8) : 1;
    ctx.drawImage(tissue, 0, 0, W, H);
    ctx.globalAlpha = 1;

    let front = null, scanAlpha = 0;
    if (t >= T_PAINT && t < T_PAINT + SWEEP) { front = frontAt(T_PAINT, t); scanAlpha = 1; }
    if (t >= T_RECOLOR && t < T_RECOLOR + SWEEP) { front = frontAt(T_RECOLOR, t); scanAlpha = 1; }
    if (t >= T_CLEAR && t < T_CLEAR + SWEEP) { front = frontAt(T_CLEAR, t); scanAlpha = 1; }

    const paintFront = t < T_PAINT ? -Infinity : (t < T_PAINT + SWEEP ? frontAt(T_PAINT, t) : Infinity);
    const recolorFront = t < T_RECOLOR ? -Infinity : (t < T_RECOLOR + SWEEP ? frontAt(T_RECOLOR, t) : Infinity);
    const clearFront = t < T_CLEAR ? -Infinity : (t < T_CLEAR + SWEEP ? frontAt(T_CLEAR, t) : Infinity);

    // Hovered cluster stays bright
    const hovered = hoveredSpot();
    const focusCluster = hovered && hovered.toGene < 0.5 ? hovered.k : null;

    for (const s of spots) {
      // Sweep progress for this spot
      const painted = Math.min(1, (paintFront - s.proj) / 40);
      s.scale = 0;
      if (painted <= 0) continue;
      const cleared = Math.min(1, Math.max(0, (clearFront - s.proj) / 40));
      const scale = ease(painted) * (1 - ease(cleared));
      s.scale = scale;
      if (scale <= 0.01) continue;
      const toGene = ease(Math.min(1, Math.max(0, (recolorFront - s.proj) / 60)));
      s.toGene = toGene;
      const rgb = toGene > 0 ? mix(s.cluster, s.gene, toGene) : s.cluster;
      const alpha = focusCluster === null || s.k === focusCluster ? 0.8 : 0.2;
      ctx.fillStyle = `rgba(${rgb[0] | 0}, ${rgb[1] | 0}, ${rgb[2] | 0}, ${alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    if (front !== null) {
      ctx.save();
      traceBlob(ctx);
      ctx.clip();
      drawScanLine(front, scanAlpha);
      ctx.restore();
    }

    if (hovered) {
      ctx.strokeStyle = "#17121d";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hovered.x, hovered.y, hovered.r + 3, 0, Math.PI * 2);
      ctx.stroke();
      drawTooltip(hovered);
    }
    hero.style.cursor = active && pointer && blobDist(pointer.x, pointer.y) < 1 ? (hovered ? "pointer" : "crosshair") : "";
  }

  // Spot hover

  function hoveredSpot() {
    if (!pointer || !blob) return null;
    let best = null, bestD = Infinity;
    for (const s of spots) {
      if (s.scale < 0.5) continue;
      const d = Math.hypot(s.x - pointer.x, s.y - pointer.y);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best && bestD < best.r * 1.6 ? best : null;
  }

  function drawTooltip(s) {
    const clusterColor = CLUSTER_COLORS[s.k];
    const stats = clusterStats[s.k];
    const lines = [
      { text: "spot " + s.barcode, bold: true },
      { text: `cluster ${s.k + 1} · ${stats.spots.toLocaleString("en-US")} spots`, swatch: clusterColor },
      { text: `nuclei ${s.nuclei} here · ${stats.nuclei.toLocaleString("en-US")} in cluster` }
    ];
    if (s.toGene >= 0.5) {
      const g = s.gene;
      lines.push({ text: "expression " + s.v.toFixed(2), swatch: `rgb(${g[0] | 0}, ${g[1] | 0}, ${g[2] | 0})` });
    }

    const mono = '"JetBrains Mono", Consolas, monospace';
    const lineH = 19, pad = 10, sw = 14;
    ctx.font = `12px ${mono}`;
    const boxW = Math.max(...lines.map(l => ctx.measureText(l.text).width + (l.bold ? 0 : sw))) + pad * 2;
    const boxH = lines.length * lineH + pad * 2 - 4;
    let bx = pointer.x + 16, by = pointer.y - boxH - 10;
    if (bx + boxW > W - 8) bx = pointer.x - boxW - 16;
    if (by < 8) by = pointer.y + 18;

    ctx.fillStyle = "rgba(255, 255, 255, 0.97)";
    ctx.strokeStyle = "#dcd7e2";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    lines.forEach((l, i) => {
      let x = bx + pad;
      const y = by + pad + i * lineH + 6;
      if (l.swatch) {
        ctx.fillStyle = l.swatch;
        ctx.beginPath();
        ctx.arc(x + 4.5, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!l.bold) x += sw;
      ctx.font = `${l.bold ? 700 : 400} 12px ${mono}`;
      ctx.fillStyle = l.bold ? "#17121d" : "#554d5f";
      ctx.fillText(l.text, x, y);
    });
  }

  hero.addEventListener("pointermove", e => {
    const box = hero.getBoundingClientRect();
    pointer = { x: e.clientX - box.left, y: e.clientY - box.top };
    if (active && !running && tissue) draw();
  });

  hero.addEventListener("pointerleave", () => {
    pointer = null;
    if (active && !running && tissue) draw();
  });

  function frame(now) {
    if (!running) return;
    const dt = last === null ? 1 / 60 : Math.min((now - last) / 1000, 0.05);
    last = now;
    time += dt;
    if (time - cycleStart >= T_END) {
      // New gene each cycle
      cycleStart = time - T_PAINT + 0.4;
      firstCycle = false;
      makeGene();
    }
    draw();
    frameId = requestAnimationFrame(frame);
  }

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
    time = cycleStart + T_HOLD1 + 0.5;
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
  window.HeroArt.tissue = { setActive };

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(init);
  } else {
    window.addEventListener("load", init);
  }
})();
