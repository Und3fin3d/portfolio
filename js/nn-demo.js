/* Fig. 1: live MNIST classifier.
   Runs the exact weights trained by nn.py (784-20-10-10, ReLU + softmax).
   Weights are base64 little-endian float32, row-major. */
// @ts-check
(() => {
  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById("nn-canvas"));
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d", { willReadFrequently: true }));
  const hint = /** @type {HTMLElement} */ (document.getElementById("nn-hint"));
  const guessEl = /** @type {HTMLElement} */ (document.getElementById("nn-guess"));
  const confEl = /** @type {HTMLElement} */ (document.getElementById("nn-conf"));
  const barsEl = /** @type {HTMLElement} */ (document.getElementById("nn-bars"));

  const ink = getComputedStyle(document.documentElement).getPropertyValue("--ink").trim();

  /* ---- crisp canvas at device pixel ratio ---- */
  const SIZE = 280;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = SIZE * dpr;
  canvas.height = SIZE * dpr;
  ctx.scale(dpr, dpr);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 19;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;

  /* ---- output DOM ---- */
  /** @type {{ li: HTMLElement, fill: HTMLElement, pct: HTMLElement }[]} */
  const bars = [];
  for (let d = 0; d <= 9; d++) {
    const li = document.createElement("li");
    li.innerHTML = `<span>${d}</span><span class="bar"><i></i></span><span class="pct">–</span>`;
    barsEl.appendChild(li);
    bars.push({ li,
      fill: /** @type {HTMLElement} */ (li.querySelector("i")),
      pct: /** @type {HTMLElement} */ (li.querySelector(".pct")) });
  }

  /* ---- weights ---- */
  /** @typedef {{ shape: number[], data: Float32Array }} Layer */
  /** @type {Record<string, Layer> | null} */
  let net = null;
  let hasStarterDigit = false;
  /** @param {string} b64 */
  const b64ToF32 = b64 => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Float32Array(bytes.buffer);
  };

  fetch("assets/nn-weights.json")
    .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then(json => {
      net = {};
      for (const l of json.layers) net[l.name] = { shape: l.shape, data: b64ToF32(l.data) };
      if (hasStarterDigit) predict();
    })
    .catch(() => { hint.textContent = "could not load network weights"; });

  /** @param {Layer} w  @param {Float32Array} x  @param {Layer} b */
  const matvec = (w, x, b) => b.data.map((bias, r) => {
    const cols = w.shape[1];
    let s = bias;
    for (let c = 0; c < cols; c++) s += w.data[r * cols + c] * x[c];
    return s;
  });
  /** @param {Float32Array} v */
  const relu = v => v.map(z => Math.max(0, z));
  /** @param {Float32Array} v */
  const softmax = v => {
    const m = Math.max(...v), exps = v.map(z => Math.exp(z - m));
    const sum = exps.reduce((a, b) => a + b);
    return exps.map(e => e / sum);
  };

  /** @param {Float32Array} x */
  const forward = x => {
    const n = /** @type {Record<string, Layer>} */ (net);
    const a1 = relu(matvec(n.w1, x, n.b1));
    const a2 = relu(matvec(n.w2, a1, n.b2));
    return softmax(matvec(n.w3, a2, n.b3));
  };

  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  /** @param {number} x0  @param {number} y0  @param {number} x1  @param {number} y1 */
  const growInkBox = (x0, y0, x1, y1) => {
    const pad = ctx.lineWidth / 2 + 2, fw = canvas.width;
    const l = Math.max(0, Math.floor((Math.min(x0, x1) - pad) * dpr) & ~1), t = Math.max(0, Math.floor((Math.min(y0, y1) - pad) * dpr) & ~1);
    const w = Math.min(fw, Math.ceil((Math.max(x0, x1) + pad) * dpr)) - l, h = Math.min(fw, Math.ceil((Math.max(y0, y1) + pad) * dpr)) - t;
    if (w <= 0 || h <= 0) return;
    const part = ctx.getImageData(l, t, w, h);
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        if (part.data[(y * w + x) * 4 + 3] > 20) {
          if (l + x < minX) minX = l + x;
          if (l + x > maxX) maxX = l + x;
          if (t + y < minY) minY = t + y;
          if (t + y > maxY) maxY = t + y;
        }
      }
    }
  };

  /* ---- MNIST-style preprocessing: crop, fit to 20px, centre by mass ---- */
  const preprocess = () => {
    if (maxX < 0) return null;

    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    const scale = 20 / Math.max(bw, bh);
    const dw = Math.max(1, Math.round(bw * scale)), dh = Math.max(1, Math.round(bh * scale));
    const off = document.createElement("canvas");
    off.width = 28; off.height = 28;
    const octx = /** @type {CanvasRenderingContext2D} */ (off.getContext("2d", { willReadFrequently: true }));
    octx.drawImage(canvas, minX, minY, bw, bh, (28 - dw) / 2, (28 - dh) / 2, dw, dh);

    const img = octx.getImageData(0, 0, 28, 28);
    let x = new Float32Array(784);
    let mass = 0, cx = 0, cy = 0;
    for (let i = 0; i < 784; i++) {
      const v = img.data[i * 4 + 3] / 255;
      x[i] = v;
      mass += v; cx += (i % 28) * v; cy += Math.floor(i / 28) * v;
    }
    if (mass === 0) return null;
    const dx = Math.round(13.5 - cx / mass), dy = Math.round(13.5 - cy / mass);
    if (dx || dy) {
      const shifted = new Float32Array(784);
      for (let yy = 0; yy < 28; yy++) {
        for (let xx = 0; xx < 28; xx++) {
          const sx = xx - dx, sy = yy - dy;
          if (sx >= 0 && sx < 28 && sy >= 0 && sy < 28) shifted[yy * 28 + xx] = x[sy * 28 + sx];
        }
      }
      x = shifted;
    }
    return x;
  };

  const predict = () => {
    if (!net) return;
    const x = preprocess();
    if (!x) return;
    const probs = forward(x);
    const best = probs.indexOf(Math.max(...probs));
    guessEl.textContent = String(best);
    confEl.textContent = `p = ${(probs[best] * 100).toFixed(1)}%`;
    bars.forEach((b, i) => {
      b.fill.style.transform = `scaleX(${probs[i].toFixed(4)})`;
      b.pct.textContent = `${(probs[i] * 100).toFixed(1)}%`;
      b.li.classList.toggle("is-top", i === best);
    });
    hint.textContent = "the network is live: keep drawing";
  };

  const clearPrediction = () => {
    guessEl.textContent = "·";
    confEl.textContent = "";
    bars.forEach(b => { b.fill.style.transform = "scaleX(0)"; b.pct.textContent = "–"; b.li.classList.remove("is-top"); });
  };

  const reset = () => {
    ctx.clearRect(0, 0, SIZE, SIZE);
    minX = minY = Infinity; maxX = maxY = -1;
    hasStarterDigit = false;
    clearPrediction();
    hint.textContent = "draw a digit";
  };

  const drawStarterDigit = async () => {
    const response = await fetch("firstdraw.json");
    if (!response.ok) throw new Error(String(response.status));

    const points = await response.json();
    reset();
    hasStarterDigit = true;
    ctx.beginPath();
    for (const { x, y } of points) ctx.lineTo(x, y);
    ctx.stroke();
    growInkBox(0, 0, SIZE, SIZE);
    predict();
    hint.textContent = "sample digit: draw to replace it";
  };

  drawStarterDigit().catch(() => { hint.textContent = "could not load the sample digit"; });

  /* ---- pointer drawing ---- */
  let drawing = false, raf = 0;
  /** @type {{ x: number, y: number }} */
  let last = { x: 0, y: 0 };
  /** @param {{ clientX: number, clientY: number }} e */
  const pos = e => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (SIZE / r.width), y: (e.clientY - r.top) * (SIZE / r.height) };
  };
  const queuePredict = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; predict(); });
  };

  canvas.addEventListener("pointerdown", e => {
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    if (hasStarterDigit) reset();
    document.dispatchEvent(new CustomEvent("portfolio-engagement", { detail: "Neural network used" }));
    drawing = true;
    last = pos(e);
    ctx.beginPath();
    ctx.arc(last.x, last.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    growInkBox(last.x, last.y, last.x, last.y);
    queuePredict();
  });
  canvas.addEventListener("pointermove", e => {
    if (!drawing) return;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    growInkBox(last.x, last.y, p.x, p.y);
    last = p;
    queuePredict();
  });
  const stop = () => { if (drawing) { drawing = false; predict(); } };
  canvas.addEventListener("pointerup", stop);
  canvas.addEventListener("pointercancel", stop);

  /** @type {HTMLElement} */ (document.getElementById("nn-clear")).addEventListener("click", reset);
})();
