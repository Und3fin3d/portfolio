/* The site's framework: a solar system the page travels through.
   Every planet's position is computed, not drawn: JPL approximate
   Keplerian elements (Standish, valid 1800–2050) propagated to the
   simulated date, Kepler's equation solved by Newton's method each
   frame, positions rotated from each orbital plane to the ecliptic,
   inclinations included. A hand-rolled camera (focus point, zoom,
   yaw + elevation, perspective divide, painter's sort) projects onto
   a fixed canvas; there is no 3D library.

   Camera orientation and axial tilt determine the sampled longitude and
   latitude on each global texture. The backdrop is the Milky Way (ESO/S. Brunier).

   Each .chapter element declares the body it lives on (data-body).
   Scroll drives the camera: it holds close on a chapter's planet,
   pulls out through the orbits between chapters, snaps in on the
   next, and ends on the whole system, where clicking a planet flies
   you back to its section. The camera is a dolly: apparent size is
   size × focal length ÷ distance, and "zoom" means moving closer.
   Body radii follow one square-root scale. Orbital distances use a
   logarithmic display scale; orbital angles retain the calculated values. */
// @ts-check
(() => {
  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById("solar-canvas"));
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** @param {string} n */
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  const D2R = Math.PI / 180, TAU = Math.PI * 2;
  /** @param {number} x */
  const mod360 = x => ((x % 360) + 360) % 360;

  /** @typedef {{ x: number, y: number, z: number }} Vec3 */
  /** @typedef {{ a: number, e: number, I: number, L: number, W: number, O: number }} Elements */
  /** @typedef {{ x: number, y: number, s: number, zd: number, clip: boolean }} Proj */

  /* [value at J2000, rate per Julian century] */
  const EL = [
    { name: "Mercury", col: "oklch(74% 0.015 60)",  px: 2.6,
      a: [0.38709927, 0.00000037],  e: [0.20563593, 0.00001906],  I: [7.00497902, -0.00594749],
      L: [252.25032350, 149472.67411175], W: [77.45779628, 0.16047689],  O: [48.33076593, -0.12534081] },
    { name: "Venus", col: "oklch(85% 0.055 85)",  px: 4.1,
      a: [0.72333566, 0.00000390],  e: [0.00677672, -0.00004107], I: [3.39467605, -0.00078890],
      L: [181.97909950, 58517.81538729],  W: [131.60246718, 0.00268329], O: [76.67984255, -0.27769418] },
    { name: "Earth", col: "oklch(72% 0.09 235)",  px: 4.2,
      a: [1.00000261, 0.00000562],  e: [0.01671123, -0.00004392], I: [-0.00001531, -0.01294668],
      L: [100.46457166, 35999.37244981],  W: [102.93768193, 0.32327364], O: [0, 0] },
    { name: "Mars",  col: "oklch(66% 0.13 40)",   px: 3.15,
      a: [1.52371034, 0.00001847],  e: [0.09339410, 0.00007882],  I: [1.84969142, -0.00813131],
      L: [-4.55343205, 19140.30268499],   W: [-23.94362959, 0.44441088], O: [49.55953891, -0.29257343] },
    { name: "Jupiter", col: "oklch(77% 0.065 70)",  px: 13.9,
      a: [5.20288700, -0.00011607], e: [0.04838624, -0.00013253], I: [1.30439695, -0.00183714],
      L: [34.39644051, 3034.74612775],    W: [14.72847983, 0.21252668],  O: [100.47390909, 0.20469106] },
    { name: "Saturn", col: "oklch(83% 0.075 90)",  px: 12.7,
      a: [9.53667594, -0.00125060], e: [0.05386179, -0.00050991], I: [2.48599187, 0.00193609],
      L: [49.95424423, 1222.49362201],    W: [92.59887831, -0.41897216], O: [113.66242448, -0.28867794] },
    { name: "Uranus", col: "oklch(80% 0.055 200)", px: 8.4,
      a: [19.18916464, -0.00196176], e: [0.04725744, -0.00004397], I: [0.77263783, -0.00242939],
      L: [313.23810451, 428.48202785],    W: [170.95427630, 0.40805281], O: [74.01692503, 0.04240589] },
    { name: "Neptune", col: "oklch(64% 0.10 260)",  px: 8.3,
      a: [30.06992276, 0.00026291], e: [0.00859048, 0.00005105],  I: [1.77004347, 0.00035372],
      L: [-55.12002969, 218.45945325],    W: [44.96476227, -0.32241464], O: [131.78422574, -0.00508664] },
  ];
  const IDX = Object.fromEntries(EL.map((p, i) => [p.name.toLowerCase(), i]));

  ["load", "loadCustomSun", "loadPedro"].forEach(name => {
    const load = OrrerySurfaces.prototype[name];
    OrrerySurfaces.prototype[name] = function (...args) { return load.apply(this, args).finally(wake); };
  });
  const surfaces = new OrrerySurfaces();

  let ringPixels = null;

  const ringMap = new Image();
  ringMap.addEventListener("load", () => {
    const c = document.createElement("canvas");
    c.width = ringMap.naturalWidth;
    c.height = ringMap.naturalHeight;
    const cctx = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d", { willReadFrequently: true }));
    cctx.drawImage(ringMap, 0, 0);
    ringPixels = cctx.getImageData(0, Math.floor(c.height / 2), c.width, 1).data;
  });
  if (!surfaces.gl) ringMap.src = "assets/planets/textures/saturn-ring.png?v=20261225-measured";
  /** @param {string} name  @param {number} days */
  surfaces.orbitPosition = (name, days) => IDX[name] === undefined ? null : positionAt(EL[IDX[name]], days / 36525);
  /** @param {string} name  @param {number} x  @param {number} y  @param {number} R  @param {number[]} [light] */
  const drawSphere = (name, x, y, R, light) => surfaces.draw(ctx, name, x, y, R, yaw, elev, dpr, light);

  /** @param {number} x  @param {number} y  @param {number} R  @param {boolean} front */
  const drawSaturnRings = (x, y, R, front) => {
    if (!ringPixels) return;
    const tilt = surfaces.tilts.saturn;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), ce = Math.cos(elev), se = Math.sin(elev);
    const depthX = -sy * ce;
    const depthY = -cy * Math.cos(tilt) * ce - Math.sin(tilt) * se;
    const start = Math.atan2(depthY, depthX) + (front ? -Math.PI / 2 : Math.PI / 2);
    const ring = Array.from({ length: 129 }, (_, i) => {
      const angle = start + i / 128 * Math.PI;
      const rx = Math.cos(angle), ry = Math.sin(angle) * Math.cos(tilt), rz = -Math.sin(angle) * Math.sin(tilt);
      return { x: rx * cy - ry * sy, y: -((rx * sy + ry * cy) * se + rz * ce), z: -(rx * sy + ry * cy) * ce + rz * se };
    });
    const samples = ringPixels.length / 4;
    for (let band = 0; band < 72; band++) {
      const t = band / 71;
      const si = Math.min(samples - 1, Math.round(t * (samples - 1))) * 4;
      const a = ringPixels[si + 3] / 255;
      if (a < 0.025) continue;
      const rr = R * (1.2363 + t * 1.0931);
      ctx.strokeStyle = `rgba(${ringPixels[si]}, ${ringPixels[si + 1]}, ${ringPixels[si + 2]}, ${a * 0.82})`;
      ctx.lineWidth = R * 0.018;
      ctx.beginPath();
      for (const p of ring) ctx.lineTo(x + p.x * rr, y + p.y * rr);
      ctx.stroke();
    }
  };

  /** @param {number} x  @param {number} y  @param {number} R  @param {number[]} light */
  const drawSaturn = (x, y, R, light) => {
    if (surfaces.pedro || surfaces.gl) return drawSphere("saturn", x, y, R, light);
    if (!surfaces.maps.saturn || !ringPixels) return false;
    drawSaturnRings(x, y, R, false);
    drawSphere("saturn", x, y, R, light);
    drawSaturnRings(x, y, R, true);
    return true;
  };

  /** @param {number} ms */
  const daysSinceJ2000 = ms => ms / 86400000 + 2440587.5 - 2451545.0;
  /** @param {number} ms */
  const centuries = ms => daysSinceJ2000(ms) / 36525;

  /** @param {(typeof EL)[number]} p  @param {number} T  @returns {Elements} */
  const elementsAt = (p, T) => ({
    a: p.a[0] + p.a[1] * T,
    e: p.e[0] + p.e[1] * T,
    I: (p.I[0] + p.I[1] * T) * D2R,
    L: p.L[0] + p.L[1] * T,
    W: p.W[0] + p.W[1] * T,
    O: p.O[0] + p.O[1] * T,
  });

  /* orbital-plane position for eccentric anomaly E → 3D ecliptic coords */
  /** @param {Elements} el  @param {number} E  @returns {Vec3} */
  const eclFromE = (el, E) => {
    const xp = el.a * (Math.cos(E) - el.e);
    const yp = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
    const w = (el.W - el.O) * D2R, Om = el.O * D2R;
    const cw = Math.cos(w), sw = Math.sin(w);
    const co = Math.cos(Om), so = Math.sin(Om);
    const ci = Math.cos(el.I), si = Math.sin(el.I);
    return {
      x: (cw * co - sw * so * ci) * xp + (-sw * co - cw * so * ci) * yp,
      y: (cw * so + sw * co * ci) * xp + (-sw * so + cw * co * ci) * yp,
      z: (sw * si) * xp + (cw * si) * yp,
    };
  };

  /** @param {(typeof EL)[number]} p  @param {number} T */
  const positionAt = (p, T) => {
    const el = elementsAt(p, T);
    let M = mod360(el.L - el.W);
    if (M > 180) M -= 360;
    M *= D2R;
    let E = M + el.e * Math.sin(M);
    for (let k = 0; k < 8; k++) {
      const dE = (E - el.e * Math.sin(E) - M) / (1 - el.e * Math.cos(E));
      E -= dE;
      if (Math.abs(dE) < 1e-9) break;
    }
    const pos = eclFromE(el, E);
    return { ...pos, r: Math.hypot(pos.x, pos.y, pos.z), lon: mod360(Math.atan2(pos.y, pos.x) / D2R) };
  };

  /* orbit paths in AU, cached (element drift is invisible at this scale) */
  const T0 = centuries(Date.now());
  const paths = EL.map(p => {
    const el = elementsAt(p, T0);
    /** @type {Vec3[]} */
    const pts = [];
    for (let i = 0; i <= 360; i++) pts.push(eclFromE(el, (i / 360) * TAU));
    return pts;
  });
  const periodDays = EL.map(p => 36525 * 360 / Math.abs(p.L[1]));

  /* ---------- chapters: the site's itinerary ---------- */
  /* honest camera: apparent size is always size × focal length ÷ distance
    : a dolly, not a scale factor. A chapter's camera distance is whatever
     makes ITS body fill the frame, so neighbours keep true relative scale;
     the farthest camera distance frames the complete system */
  const SUNPX = 44;                          /* √(real radius) scale, like the planets */
  /** @param {string} body */
  const distOf = body => {
    if (body === "system") return mapR(31.6) * Math.hypot(1, FL / (0.40 * Math.min(cw, ch)));
    const frac = narrow ? (IDX[body] === undefined ? 0.20 : 0.27) : framing[body]?.frac ?? Math.min(0.30, 0.20 * cw / Math.min(cw, ch));
    const px = body === "sun" ? SUNPX : EL[IDX[body]].px;
    return px * FL / (frac * Math.min(cw, ch)) * (body === "saturn" ? 1.75 : 1);
  };
  /** @type {Record<string, number>} */
  const SEMI = { sun: 0, mercury: 0.39, venus: 0.72, earth: 1.0, mars: 1.52,
                 jupiter: 5.2, saturn: 9.54, uranus: 19.19, neptune: 30.07 };
  const chapters = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(".chapter"))].map(el => ({
    el, body: el.dataset.body || "sun", side: el.dataset.side || "l",
  }));
  const N = chapters.length;
  /** @type {number[]} */
  let bounds = [];                           /* document Y where each chapter begins */
  /** @type {Record<string, { frac: number, x: number }>} */
  const framing = {};
  const reframe = () => chapters.forEach(c => {
    const inner = c.el.querySelector(".chapter__inner");
    if (!inner || IDX[c.body] === undefined) return;
    const r = inner.getBoundingClientRect(), gap = 32, short = Math.min(cw, ch);
    const R = Math.max(40, Math.min(0.30 * short, ((c.side === "l" ? cw - r.right : r.left) - gap - 24) / 2));
    framing[c.body] = { frac: R / short, x: (c.side === "l" ? (r.right + gap + cw) / 2 : (r.left - gap) / 2) / cw };
  });
  const recalcCenters = () => {
    /* getBoundingClientRect: offsetTop would be relative to <main> */
    bounds = chapters.map(c => c.el.getBoundingClientRect().top + window.scrollY);
    reframe();
  };

  /* fill each chapter's ephemeris line from the real elements */
  chapters.forEach(c => {
    const el = c.el.querySelector(".chapter__eph");
    const i = IDX[c.body];
    if (!el || i === undefined) return;
    const p = EL[i], e0 = elementsAt(p, T0), d = periodDays[i];
    const T = d < 1000 ? d.toFixed(1) + " d" : (d / 365.25).toFixed(1) + " yr";
    el.textContent = `${p.name} · a ${e0.a.toFixed(3)} AU · e ${e0.e.toFixed(3)} · T ${T}`;
  });

  /* ---------- sim state ---------- */
  let simMs = Date.now();
  let speed = reduced ? 0 : 1;                    /* days per real second */
  let hover = -1;

  /* ---------- camera ---------- */
  const YAW = -0.55;
  let yaw = YAW, spin = 0;
  const ELEV = 56 * D2R, PLANET_ELEV = 7 * D2R;
  let elev = ELEV, lean = 0;
  let spinTarget = 0, leanTarget = 0;
  let zoomOffset = 0, zoomTarget = 0;
  let zoomChapter = -1;
  let userSpun = false;
  const ZOOM_MIN = -1.35, SUN_ZOOM_MIN = -2.6;

  const ORBIT_CORE = 0.12;
  const K = 90;
  let cw = 0, ch = 0, FL = 1000, dpr = 1, narrow = false;
  const backdrop = new Image();

  /** @param {number} r */
  const mapR = r => K * Math.log1p(r / ORBIT_CORE);
  /** @param {Vec3} pt */
  const warp = pt => {
    const r = Math.hypot(pt.x, pt.y, pt.z) || 1e-9;
    const f = mapR(r) / r;
    return { x: pt.x * f, y: pt.y * f, z: pt.z * f };
  };

  /** @param {string} body  @param {number} T  @returns {Vec3} */
  const bodyPos = (body, T) => {
    const i = IDX[body];
    return i === undefined ? { x: 0, y: 0, z: 0 } : warp(positionAt(EL[i], T));
  };

  /** @param {{ body: string, side: string }} c */
  const anchorOf = c => {
    if (narrow) return { x: 0.5, y: c.body === "sun" ? 0.26 : c.body === "system" ? 0.55 : 0.22 };
    if (c.body === "sun") return { x: 0.77, y: 0.44 };
    if (c.body === "system") return { x: 0.5, y: 0.52 };
    return { x: framing[c.body]?.x ?? (c.side === "l" ? 0.74 : 0.26), y: 0.46 };
  };

  /* scroll → continuous chapter coordinate. The camera HOLDS its planet the
     whole time a chapter occupies the viewport (however tall the panel) and
     flies only in a window around the boundary to the next chapter: so
     reading the top of a tall section never drags the focus away */
  /** @param {number} f */
  const smooth = f => f * f * (3 - 2 * f);
  const chapterAt = () => {
    const vh = window.innerHeight;
    const sc = window.scrollY + vh / 2;
    const w = 0.45 * vh;
    let c = 0;
    for (let k = 1; k < N; k++) {
      const b = bounds[k];
      if (sc >= b + w) { c = k; continue; }
      if (sc > b - w) c = k - 1 + smooth((sc - (b - w)) / (2 * w));
      break;
    }
    return c;
  };

  /** @param {{ body: string, side: string }} c */
  const sideTurn = c => (c.side === "l" ? -1 : 1) * (c.body === "saturn" ? 42 : 48) * D2R;
  /** @param {{ body: string, side: string }} c  @param {Vec3} F */
  const litYaw = (c, F) => Math.atan2(F.x, F.y) + sideTurn(c);
  /** @param {Vec3} F  @param {number} yaw */
  const ringElev = (F, yaw) => {
    const tilt = surfaces.tilts.saturn, across = -Math.cos(yaw) * Math.sin(tilt);
    const sunHeight = -(F.y * Math.sin(tilt) + F.z * Math.cos(tilt)) / Math.hypot(F.x, F.y, F.z);
    const opening = Math.sin(18 * D2R) * Math.max(-1, Math.min(1, sunHeight * 12));
    return Math.asin(opening / Math.hypot(across, Math.cos(tilt))) - Math.atan2(across, Math.cos(tilt));
  };
  const yawHold = chapters.map(() => YAW), wide = chapters.map(() => 0), orbitFast = chapters.map(() => false);
  /** @param {number} angle */
  const shortestAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
  /** @param {number} a  @param {number} b  @param {number} t */
  const turnTowards = (a, b, t) => a + shortestAngle(b - a) * t;
  /** @param {number} T  @param {number} dt */
  const updateOrbitViews = (T, dt) => chapters.forEach((c, k) => {
    const i = IDX[c.body];
    if (i === undefined) return;
    const fast = Math.abs(speed) >= 30 && TAU / periodDays[i] * Math.abs(speed) > 0.1;
    if (fast && !orbitFast[k]) yawHold[k] = turnTowards(litYaw(c, bodyPos(c.body, T)), yawHold[k], wide[k]);
    orbitFast[k] = fast;
    wide[k] = reduced ? +fast : wide[k] + (+fast - wide[k]) * (1 - Math.exp(-dt * 2));
  });

  /** @param {number} k  @param {number} T */
  const camTargetOf = (k, T) => {
    const c = chapters[k];
    const a = anchorOf(c);
    const F = bodyPos(c.body, T);
    if (IDX[c.body] === undefined) return { F, zl: Math.log(distOf(c.body)), ax: a.x, ay: a.y, yaw: YAW, elev: ELEV };
    const yaw = litYaw(c, F), low = c.body === "saturn" ? ringElev(F, yaw) : PLANET_ELEV;
    const w = wide[k], pan = w * w, pull = 1 - (1 - w) ** 3;
    const zlWide = Math.log(mapR(SEMI[c.body] * 1.15) * FL / (0.3 * Math.min(cw, ch)));
    return {
      F: { x: F.x * (1 - pan), y: F.y * (1 - pan), z: F.z * (1 - pan) },
      zl: Math.log(distOf(c.body)) * (1 - pull) + zlWide * pull,
      ax: a.x, ay: a.y,
      yaw: orbitFast[k] ? yawHold[k] : turnTowards(yaw, yawHold[k], w),
      elev: low + (ELEV - low) * w,
    };
  };

  /* the camera is derived EXACTLY from a smoothed chapter coordinate each
     frame: smoothing the scalar, not the position, means the focused
     planet is tracked with zero lag while it moves along its orbit.

     A transition is phased like a real camera move: dolly OUT with the
     focus still on the old planet, pan the focus across near the apex
     (where a big focus move costs little on screen), have it locked on
     the target by ~70%: so the final approach is a pure zoom onto an
     already-centred planet, never a last-moment sideways catch-up */
  let cam = { F: { x: 0, y: 0, z: 0 }, zl: Math.log(1000), ax: 0.5, ay: 0.5, yaw: YAW, elev: ELEV };
  const unit = x => Math.max(0, Math.min(1, x));
  const sunSafeDist = () => SUNPX * FL / (0.32 * Math.min(cw, ch));
  /** @param {{ F: Vec3, zl: number, ax: number, ay: number, yaw: number, elev: number }} v */
  const sunView = v => {
    const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), ce = Math.cos(v.elev), se = Math.sin(v.elev);
    const y1 = -v.F.x * sy - v.F.y * cy;
    return { x: -v.F.x * cy + v.F.y * sy, y: y1 * se - v.F.z * ce, den: Math.exp(v.zl) + y1 * ce + v.F.z * se };
  };
  const sunCrowding = v => {
    const { x, y, den } = sunView(v);
    const dist = Math.hypot(x, y, den) || 1e-9;
    return smooth(unit((sunSafeDist() / dist - 0.75) / 0.5)) * smooth(unit((den / dist - 0.3) / 0.5));
  };
  const sunSize = v => {
    const { x, y, den } = sunView(v);
    if (den <= 0) return 0;
    const R = SUNPX * FL / den, sx = v.ax * cw + x * FL / den, sy = v.ay * ch - y * FL / den;
    return Math.hypot(Math.max(0, -sx, sx - cw), Math.max(0, -sy, sy - ch)) < R ? R / Math.min(cw, ch) : 0;
  };

  const flight = (A, B, k, f, turn) => {
    const fF = smooth(unit((f - 0.35) / 0.37));  /* focus pan */
    const g = smooth(f);                         /* dolly, zero-slope ends */
    const out = {
      F: { x: A.F.x + (B.F.x - A.F.x) * fF, y: A.F.y + (B.F.y - A.F.y) * fF, z: A.F.z + (B.F.z - A.F.z) * fF },
      zl: A.zl + (B.zl - A.zl) * g,
      ax: A.ax + (B.ax - A.ax) * fF,
      ay: A.ay + (B.ay - A.ay) * fF,
      yaw: A.yaw + turn * fF,
      elev: A.elev + (B.elev - A.elev) * g,
    };
    /* dolly out to see both orbits mid-flight, then close in */
    const bodyA = chapters[k].body, bodyB = chapters[k + 1].body;
    if (bodyA !== "system" && bodyB !== "system") {
      const aMax = Math.max(SEMI[bodyA] || 0.4, SEMI[bodyB] || 0.4) * 1.06;
      const zlMid = Math.log(mapR(aMax) * FL / (0.40 * Math.min(cw, ch)));
      if (zlMid > Math.max(A.zl, B.zl)) {
        const zlC = 2 * zlMid - (A.zl + B.zl) / 2;
        out.zl = (1 - g) * (1 - g) * A.zl + 2 * g * (1 - g) * zlC + g * g * B.zl;
        out.elev += 4 * g * (1 - g) * (ELEV - out.elev) * 0.85;
      }
    }
    return out;
  };

  const heading = { leg: -1, turn: 0, over: { peak: 0, value: 0 }, rise: { peak: 0, value: 0 } };
  /** @param {number} c  @param {number} T  @param {number} [dt] */
  const camFrom = (c, T, dt = 1) => {
    const k = Math.floor(c);
    const f = c - k;
    const A = camTargetOf(k, T);
    if (f < 1e-4 || k >= N - 1) return A;
    const B = camTargetOf(k + 1, T);
    const held = heading.leg === k;
    const shortest = shortestAngle(B.yaw - A.yaw), near = shortest + TAU * Math.round((heading.turn - shortest) / TAU);
    const turn = held && Math.abs(near) < 1.5 * Math.PI ? near : shortest;
    const fromSun = chapters[k].body === "sun";
    const out = flight(A, B, k, f, turn);
    const path = Array.from({ length: 49 }, (_, i) => flight(A, B, k, i / 48, turn));
    const highest = score => Math.max(...path.map((v, i) => score(v, i / 48)));
    const ease = (last, target) => {
      const peak = held ? Math.max(last.peak, target) : target;
      return { peak, value: held ? last.value + (peak - last.value) * (1 - Math.exp(-dt * 5)) : target };
    };
    const crowding = highest((v, f) => sunCrowding(v) * (fromSun ? smooth(unit(f / 0.4)) : 1));
    Object.assign(heading, { leg: (f > 0.001 && f < 0.999) ? k : -1, turn, over: ease(heading.over, crowding) });
    const over = heading.over.value;
    if (!over) {
      heading.rise = { peak: 0, value: 0 };
      return out;
    }
    const top = Math.max(Math.log(sunSafeDist()), flight(A, B, k, 0.5, turn).zl);
    const sunward = fromSun ? 0 : -sideTurn(chapters[k]) * (1 - wide[k]);
    const lifted = (rise, f, v) => {
      const zl = A.zl + (top - A.zl) * smooth(unit((f - 0.1) / 0.4)) + (B.zl - top) * smooth(unit((f - 0.5) / 0.35));
      const elev = v.elev + (88 * D2R - v.elev) * rise * smooth(unit(f / 0.2)) * (1 - smooth(unit((f - 0.55) / 0.4)));
      const yaw = v.yaw + sunward * over * smooth(unit(f / 0.3)) * (1 - smooth(unit((f - 0.35) / 0.37)));
      return { ...v, yaw, zl: v.zl + (zl - v.zl) * over, elev: v.elev + (elev - v.elev) * over };
    };
    const worst = rise => highest((v, f) => sunSize(lifted(rise, f, v)));
    const limit = Math.max(0.32, worst(1));
    let [lo, hi] = [0, worst(0) <= limit ? 0 : 1];
    for (let i = 0; i < 10 && hi > 0; i++) worst((lo + hi) / 2) <= limit ? hi = (lo + hi) / 2 : lo = (lo + hi) / 2;
    heading.rise = ease(heading.rise, hi);
    return lifted(heading.rise.value, f, out);
  };

  /* project a 3D AU point through warp → dolly camera → perspective divide */
  let dCam = 1000;
  let basis = { cyaw: 1, syaw: 0, se: 0, ce: 1 };
  const warpedPaths = paths.map(path => path.map(warp));
  /** @param {Vec3} pt  @returns {Proj} */
  const projectWarped = pt => {
    const rx = pt.x - cam.F.x, ry = pt.y - cam.F.y, rz = pt.z - cam.F.z;
    const { cyaw, syaw, se, ce } = basis;
    const x1 = rx * cyaw - ry * syaw;
    const y1 = rx * syaw + ry * cyaw;
    const y2 = y1 * se + rz * ce;
    const zd = -y1 * ce + rz * se;                 /* toward the camera */
    const den = dCam - zd;
    const near = dCam * 0.02;                      /* near plane scales with the dolly */
    const clip = den < near;
    const s = FL / Math.max(den, near);
    return { x: cam.ax * cw + x1 * s, y: cam.ay * ch - y2 * s, s, zd, clip };
  };
  const project = pt => projectWarped(warp(pt));

  function updateCameraDistance() {
    const maximum = Math.max(distOf("system"), Math.exp(cam.zl));
    dCam = Math.min(maximum, Math.exp(cam.zl + zoomOffset));
  }

  let readY = 0;
  const chapterHeight = k => (bounds[k + 1] ?? bounds[k] + ch) - bounds[k];
  const resize = () => {
    const line = readY + ch / 2, k = bounds.filter(b => b <= line).length - 1;
    const share = readY > 0 && cw !== window.innerWidth && k >= 0 ? (line - bounds[k]) / chapterHeight(k) : null;
    cw = window.innerWidth;
    ch = window.innerHeight;
    narrow = cw <= Math.min(780, ch);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = cw * dpr;
    canvas.height = ch * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    FL = 3 * Math.min(cw, ch);
    recalcCenters();
    if (share !== null) window.scrollTo({ top: bounds[k] + share * chapterHeight(k) - ch / 2, behavior: "instant" });
    lastFrame = "";
  };

  backdrop.src = "assets/space.jpg";

  /* ---------- HUD ---------- */
  const dateEl = /** @type {HTMLElement} */ (document.getElementById("solar-date"));
  const orbitSummary = /** @type {HTMLElement} */ (document.getElementById("orrery-summary"));
  const speedBtns = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(".orrery__speeds button[data-speed]"))];
  const navLinks = [.../** @type {NodeListOf<HTMLAnchorElement>} */ (document.querySelectorAll(".site-head__nav--home a[href^='#']"))];
  const menuCurrent = /** @type {HTMLElement} */ (document.getElementById("site-menu-current"));

  const REALTIME = 1 / 86400;
  /** @param {HTMLElement} b */
  const speedOf = b => b.dataset.speed === "realtime" ? REALTIME : Number(b.dataset.speed);
  /** @param {number} s */
  const setSpeed = s => {
    speed = s;
    speedBtns.forEach(b => {
      const active = speedOf(b) === s;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    const activeButton = speedBtns.find(b => speedOf(b) === s);
    orbitSummary.textContent = s === 0 ? "Orbit paused" : `Orbit · ${activeButton?.textContent?.trim() || "running"}`;
  };
  setSpeed(speed);
  speedBtns.forEach(b => b.addEventListener("click", () => {
    setSpeed(speedOf(b));
    wake();
  }));
  /** @type {HTMLElement} */ (document.getElementById("solar-today")).addEventListener("click", () => { simMs = Date.now(); });

  /** @param {Element} el */
  const flyTo = el => el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
  /** @type {HTMLAnchorElement} */ (document.querySelector(".site-head__name")).addEventListener("click", event => {
    /* Keep the anchor's native Cmd/Ctrl-click and context-menu behaviour so
       opening it in a new tab still loads /#top. */
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== "#top") history.pushState(null, "", "#top");
    window.scrollTo({ top: 0, left: 0, behavior: reduced ? "auto" : "smooth" });
  });

  /* ---------- pointer: drag rotates, a clean click flies to a planet ---------- */
  /** @typedef {Proj & { R: number }} ScreenPt */
  /** @type {ScreenPt[]} */
  const screenPos = EL.map(() => ({ x: -99, y: -99, s: 0, zd: 0, clip: true, R: 0 }));
  /** @type {ScreenPt} */
  let sunPos = { x: -99, y: -99, s: 0, zd: 0, clip: true, R: 20 };
  /** @param {number} mx  @param {number} my */
  const nearest = (mx, my) => {
    let best = -1, bd = 22;
    screenPos.forEach((s, i) => {
      if (s.clip) return;
      const d = Math.hypot(s.x - mx, s.y - my) - s.R;
      if (d < bd) { bd = d; best = i; }
    });
    if (Math.hypot(sunPos.x - mx, sunPos.y - my) - sunPos.R < 22) best = 8;
    return best;
  };
  /** @param {number} body */
  const chapterOfBody = body =>
    chapters.find(c => c.body === (body === 8 ? "sun" : EL[body].name.toLowerCase()));

  let dragging = false, moved = 0, gestureActive = false, dragFrom = { x: 0, y: 0, spin: 0, lean: 0 };
  let pinch = { distance: 1, angle: 0, x: 0, y: 0 };
  /** @type {Map<number, { x: number, y: number }>} */
  const pointers = new Map();
  /** @param {number} value */
  const setZoom = value => {
    const limit = Math.log(distOf("system")) - cam.zl;
    zoomTarget = Math.min(Math.max(0, limit), Math.max(chapters[zoomChapter]?.body === "sun" ? SUN_ZOOM_MIN : ZOOM_MIN, value));
    wake();
  };
  const ZOOM_STEP = 0.28;
  Object.entries({ "solar-zoom-in": -ZOOM_STEP, "solar-zoom-out": ZOOM_STEP }).forEach(([id, step]) =>
    /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener("click", () => {
      userSpun = true;
      setZoom(zoomTarget + step);
    }));
  const pinchState = () => {
    const [a, b] = [...pointers.values()];
    return {
      distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    };
  };
  /** @param {{ x: number, y: number }} point */
  const startDrag = ({ x, y }) => {
    dragging = true;
    dragFrom = { x, y, spin: spinTarget, lean: leanTarget };
  };
  canvas.addEventListener("pointerdown", e => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      startDrag(e);
      moved = 0;
      gestureActive = false;
    } else {
      pinch = pinchState();
      gestureActive = userSpun = true;
      dragging = false;
      moved = 10;
      canvas.style.cursor = "grabbing";
    }
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
  });
  canvas.addEventListener("pointermove", e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) {
      e.preventDefault();
      const next = pinchState();
      setZoom(zoomTarget + Math.log(pinch.distance / next.distance));
      spinTarget += shortestAngle(next.angle - pinch.angle) + (next.x - pinch.x) * 0.0025;
      leanTarget += (next.y - pinch.y) * 0.004;
      pinch = next;
      return;
    }
    if (dragging) {
      const dx = e.clientX - dragFrom.x, dy = e.clientY - dragFrom.y;
      const turn = e.pointerType === "touch" && Math.abs(dy) > Math.abs(dx) ? 0 : 0.006;
      moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
      if (moved > 4) {
        userSpun = true;
        spinTarget = dragFrom.spin + dx * turn;
        leanTarget = dragFrom.lean + dy * turn;
        canvas.style.cursor = "grabbing";
      }
    } else {
      hover = nearest(e.clientX, e.clientY);
      canvas.style.cursor = hover >= 0 ? "pointer" : "grab";
    }
  });
  /** @param {PointerEvent} e */
  const endDrag = e => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size > 0) {
      startDrag(pointers.values().next().value);
      return;
    }
    dragging = false;
    canvas.style.cursor = "grab";
    if (!gestureActive && moved <= 4) {
      const i = nearest(e.clientX, e.clientY);
      const c = i >= 0 && chapterOfBody(i);
      if (c) flyTo(c.el);
    }
    gestureActive = false;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", e => {
    if (dragging) [spinTarget, leanTarget] = [dragFrom.spin, dragFrom.lean];
    pointers.delete(e.pointerId);
    if (!pointers.size) {
      dragging = false;
      gestureActive = false;
      canvas.style.cursor = "grab";
    }
  });
  canvas.addEventListener("pointerleave", () => { if (!dragging) hover = -1; });
  let nativeGesture = false, nativeScale = 1, nativeRotation = 0;
  canvas.addEventListener("gesturestart", e => {
    e.preventDefault();
    nativeGesture = true;
    nativeScale = e.scale;
    nativeRotation = e.rotation;
    userSpun = true;
  }, { passive: false });
  canvas.addEventListener("gesturechange", e => {
    e.preventDefault();
    if (pointers.size) return;
    setZoom(zoomTarget + Math.log(nativeScale / e.scale));
    spinTarget += (e.rotation - nativeRotation) * D2R;
    nativeScale = e.scale;
    nativeRotation = e.rotation;
  }, { passive: false });
  canvas.addEventListener("gestureend", e => {
    e.preventDefault();
    nativeGesture = false;
  }, { passive: false });
  canvas.addEventListener("wheel", e => {
    /* Trackpad pinch arrives as ctrl+wheel. Ordinary wheel remains page scroll. */
    if (!e.ctrlKey) return;
    e.preventDefault();
    userSpun = true;
    if (!nativeGesture) setZoom(zoomTarget + e.deltaY * 0.006);
  }, { passive: false });
  canvas.style.cursor = "grab";

  /* ---------- draw ---------- */
  const fmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const ink = css("--ink"), muted = css("--muted"), labelFont = "10.5px " + (css("--font-mono") || "monospace");
  let lastDateStr = "";

  const drawBackdrop = () => {
    ctx.clearRect(0, 0, cw, ch);
    if (!backdrop.complete || !backdrop.naturalWidth) return;
    const iw = backdrop.naturalWidth, ih = backdrop.naturalHeight;
    const sc = Math.max(cw / iw, ch / ih) * 1.06;         /* slack for parallax */
    const dw = iw * sc, dh = ih * sc;
    const oxMax = (dw - cw) / 2, oyMax = (dh - ch) / 2;
    const ox = Math.max(-oxMax, Math.min(oxMax, Math.sin(yaw * 0.5) * 40));
    const oy = Math.max(-oyMax, Math.min(oyMax, Math.sin(elev - 0.9) * 30));
    ctx.drawImage(backdrop, (cw - dw) / 2 + ox, (ch - dh) / 2 + oy, dw, dh);
  };

  /** @param {number} weight */
  const drawHeroScrim = weight => {
    if (weight <= 0) return;
    ctx.fillStyle = `rgba(12, 16, 20, ${0.38 * weight})`;
    ctx.fillRect(0, 0, cw, ch);
    const scrim = narrow ? ctx.createLinearGradient(0, ch * 0.3, 0, ch * 0.62) : ctx.createLinearGradient(0, 0, cw * 0.58, 0);
    scrim.addColorStop(0, `rgba(12, 16, 20, ${narrow ? 0 : 0.5 * weight})`);
    scrim.addColorStop(narrow ? 1 : 0.55, `rgba(12, 16, 20, ${(narrow ? 0.5 : 0.3) * weight})`);
    if (!narrow) scrim.addColorStop(1, "rgba(12, 16, 20, 0)");
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, cw, ch);
  };

  const sky = document.createElement("canvas");
  let skyKey = "", lastSkyKey = "";
  /** @param {number} weight */
  const drawSky = weight => {
    const key = [yaw, elev, cw, ch, dpr, weight, backdrop.complete].join();
    if (key === skyKey) {
      ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(sky, 0, 0, cw, ch);
      return;
    }
    drawBackdrop();
    drawHeroScrim(weight);
    if (key === lastSkyKey) {
      [sky.width, sky.height] = [canvas.width, canvas.height];
      /** @type {CanvasRenderingContext2D} */ (sky.getContext("2d")).drawImage(canvas, 0, 0);
      skyKey = key;
    }
    lastSkyKey = key;
  };

  /** @param {number} x  @param {number} y  @param {number} R */
  const drawSunGlare = (x, y, R) => {
    const reach = 4.7;
    const glare = ctx.createRadialGradient(x, y, R, x, y, R * reach);
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      glare.addColorStop(t, `rgba(255, 150, 70, ${0.5 * Math.pow(1 + t * (reach - 1), -2.8) * (1 - t * t)})`);
    }
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = glare;
    ctx.fillRect(x - R * reach, y - R * reach, R * reach * 2, R * reach * 2);
    ctx.restore();
  };

  function drawOrbits(focusIdx) {
    /* orbit paths, pen up where they pass behind the camera */
    for (let i = 0; i < EL.length; i++) {
      ctx.beginPath();
      let pen = false;
      for (const pt of warpedPaths[i]) {
        const s = projectWarped(pt);
        if (s.clip) { pen = false; continue; }
        pen ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y);
        pen = true;
      }
      ctx.strokeStyle = `color-mix(in oklab, oklch(78% 0.115 82) ${i === focusIdx ? 78 : 38}%, transparent)`;
      ctx.lineWidth = i === focusIdx ? 1.35 : 1;
      ctx.stroke();
    }
  }

  /** @param {Vec3} pt  @returns {number[]} */
  const sunlightAt = pt => {
    const w = warp(pt);
    const cyaw = Math.cos(yaw), syaw = Math.sin(yaw), se = Math.sin(elev), ce = Math.cos(elev);
    const y1 = -w.x * syaw - w.y * cyaw;
    return [-w.x * cyaw + w.y * syaw, y1 * se - w.z * ce, -y1 * ce - w.z * se];
  };

  function projectBodies(T) {
    /* one universal size rule: no body gets special treatment */
    /** @type {{ sun: boolean, i: number, p: (typeof EL)[number] | null, s: Proj, R: number, light: number[] }[]} */
    const bodies = EL.map((p, i) => {
      const pos = positionAt(p, T);
      const s = project(pos);
      const R = p.px * s.s;
      screenPos[i] = { ...s, R };
      return { sun: false, i, p, s, R, light: sunlightAt(pos) };
    });
    const sunS = project({ x: 0, y: 0, z: 0 });
    const sunR = SUNPX * sunS.s;
    sunPos = { ...sunS, R: sunR };
    bodies.push({ sun: true, i: -1, p: null, s: sunS, R: sunR, light: [0, 0, 1] });
    return bodies.sort((a, b) => a.s.zd - b.s.zd);
  }

  const labelX = (name, x, gap) => {
    const width = ctx.measureText(name).width;
    return x + gap + width > cw ? x - gap - width : x + gap;
  };

  function drawPlanet(b, focusBody, focusIdx) {
    const showAll = focusBody === "system" || Math.min(cw, ch) > 500;
    const { i, s, R, light } = b;
    const p = /** @type {(typeof EL)[number]} */ (b.p);
    const name = p.name.toLowerCase();
    if (s.x + R * 2.5 < 0 || s.x - R * 2.5 > cw || s.y + R * 2.5 < 0 || s.y - R * 2.5 > ch) return;
    const textured = name === "saturn" ? drawSaturn(s.x, s.y, R, light) : drawSphere(name, s.x, s.y, R, light);
    if (!textured) return;
    /* No ring around the focused planet: the label alone marks it, set in
       ink against the muted labels of the others. */
    const overSun = Math.hypot(s.x - sunPos.x, s.y - sunPos.y) < sunPos.R + 14;
    if (R < 60 && !overSun && focusBody !== "sun" && (showAll || [focusIdx, hover].includes(i))) {
      ctx.fillStyle = hover === i || i === focusIdx ? ink : muted;
      ctx.fillText(name, labelX(name, s.x, R + 6), s.y + 3.5);
    }
  }

  function draw(T, c) {
    surfaces.detailRadii = {};
    const focusBody = chapters[Math.round(c)].body;
    const focusIdx = IDX[focusBody] ?? -1;
    const heroWeight = Math.max(0, 1 - c);
    basis = { cyaw: Math.cos(yaw), syaw: Math.sin(yaw), se: Math.sin(elev), ce: Math.cos(elev) };
    drawSky(heroWeight);
    if (!canvas.classList.contains("is-lit") && Object.keys(surfaces.maps).length) canvas.classList.add("is-lit");
    ctx.globalAlpha = 1 - 0.6 * heroWeight;
    drawOrbits(focusIdx);
    ctx.globalAlpha = 1;
    ctx.font = labelFont;
    const bodies = projectBodies(T).filter(b => !b.s.clip);
    surfaces.prerender(ctx, bodies.map(b => b.sun ? ["sun", b.s.x, b.s.y, b.R] : [b.p.name.toLowerCase(), b.s.x, b.s.y, b.R, b.light]), yaw, elev, dpr);
    for (const b of bodies) {
      if (!b.sun) {
        drawPlanet(b, focusBody, focusIdx);
        continue;
      }
      if (surfaces.photosphere && surfaces.maps.sun) drawSunGlare(b.s.x, b.s.y, b.R);
      if (!drawSphere("sun", b.s.x, b.s.y, b.R)) continue;
      if (focusBody === "sun" && b.R < 60) {
        ctx.fillStyle = ink;
        ctx.fillText("sun", b.s.x + b.R + 8, b.s.y + 3.5);
      }
    }
    const ds = fmt.format(new Date(simMs));
    if (ds !== lastDateStr) { lastDateStr = ds; dateEl.textContent = ds; }
  }

  /* ---------- loop ---------- */
  let cSm = 0;
  let prev = performance.now(), dt = 0, loop = "running", motion = "";
  function wake() {
    if (loop !== "asleep") return;
    loop = "woken";
    requestAnimationFrame(tick);
  }
  let renderTime = 0, qualityFrames = 0;
  let qualityState = "";
  let lastFrame = "";
  let stillFrames = 0, movingScale = 0;
  const frameKey = c => [c, yaw, elev, dCam, cw, ch, cam.ax, cam.ay, surfaces.ready, surfaces.renderScale, surfaces.revision, surfaces.clock >= surfaces.detailAfter, !!surfaces.flares, !!surfaces.customSun, !!surfaces.pedro, backdrop.complete, !!ringPixels, hover, simMs].join();
  const renderFrame = (T, c) => {
    const still = speed === 0 && surfaces.ready && !surfaces.detailProgram && frameKey(c) === lastFrame;
    stillFrames = still ? stillFrames + 1 : 0;
    if (still && (surfaces.renderScale === 1 || stillFrames < 10)) return surfaces.renderScale === 1;
    if (still) [movingScale, surfaces.renderScale] = [surfaces.renderScale, 1];
    else if (movingScale) [surfaces.renderScale, movingScale] = [movingScale, 0];
    const start = performance.now();
    draw(T, c);
    lastFrame = frameKey(c);
    const state = [surfaces.ready, surfaces.revision, !!surfaces.flares, surfaces.renderScale].join();
    if (state !== qualityState) {
      qualityState = state;
      renderTime = qualityFrames = 0;
      return;
    }
    renderTime += (performance.now() - start - renderTime) * 0.15;
    qualityFrames++;
    if (renderTime <= 24 && qualityFrames < 60) return;
    if (renderTime > 24) surfaces.renderScale = Math.max(0.35, surfaces.renderScale * 0.85);
    else if (renderTime < 12) surfaces.renderScale = Math.min(1, surfaces.renderScale + 0.05);
    qualityFrames = 0;
  };
  const pending = () => frameKey(cSm) !== lastFrame || surfaces.clock < surfaces.detailAfter || surfaces.uploads.length > 0
    || (surfaces.flaresRequested && !surfaces.flaresDone) || Object.values(surfaces.retryAfter).some(t => t > surfaces.clock);
  /** @type {Record<string, string>} */
  const navGroups = { chess: "digits", maze: "digits", experience: "projects" };
  /** @param {number} index */
  const updateChapterNav = index => {
    const chapter = chapters[index];
    const target = `#${navGroups[chapter.el.id] ?? chapter.el.id}`;
    let activeLabel = chapter.body === "sun" ? "Home" : "Sections";
    document.documentElement.classList.toggle("is-hero", chapter.body === "sun");
    navLinks.forEach(link => {
      const active = link.getAttribute("href") === target;
      if (active) {
        link.setAttribute("aria-current", "location");
        activeLabel = link.textContent.trim();
      } else {
        link.removeAttribute("aria-current");
      }
    });
    menuCurrent.textContent = activeLabel;
  };
  /** @param {number} now */
  const tick = now => {
    if (loop !== "woken") dt = Math.max(0, Math.min(0.1, (now - prev) / 1000));
    prev = now;
    simMs += dt * speed * 86400000;
    if (!reduced && speed !== 0) surfaces.time += dt;
    Object.assign(surfaces, { days: daysSinceJ2000(simMs), speed, clock: now / 1000 });
    const T = centuries(simMs);

    readY = window.scrollY;
    const cRaw = chapterAt();
    surfaces.detailBody = chapters[Math.round(cRaw)].body;
    /* a jump this big is an anchor navigation or a late layout shift, not a
       scroll: snap, so the camera never flies through every planet to get
       there. A smooth in-page scroll moves well under a chapter per frame. */
    if (reduced || Math.abs(cRaw - cSm) > 1.2) cSm = cRaw;
    else cSm += (cRaw - cSm) * (1 - Math.exp(-dt * 3.2));
    updateOrbitViews(T, dt);
    cam = camFrom(cSm, T, dt);
    const activeChapter = Math.round(cSm);
    if (activeChapter !== zoomChapter) {
      zoomChapter = activeChapter;
      zoomOffset = zoomTarget = 0;
      spinTarget = leanTarget = 0;
      userSpun = false;
      updateChapterNav(activeChapter);
    }
    const inputBlend = 1 - Math.exp(-dt * 18);
    spin += (spinTarget - spin) * inputBlend;
    yaw = cam.yaw + spin;
    lean += (leanTarget - lean) * inputBlend;
    elev = cam.elev + lean;
    zoomOffset += (zoomTarget - zoomOffset) * inputBlend;
    updateCameraDistance();

    if (chapters[activeChapter].body === "system" && !userSpun && !dragging && !reduced) spinTarget += dt * 0.02;

    const unchanged = renderFrame(T, cSm);
    const planet = Math.round(cRaw);
    surfaces.updateTextures([planet, planet + 1, planet - 1].filter(k => chapters[k]).map(k => chapters[k].body));
    const key = [spin, spinTarget, lean, zoomOffset, heading.over.value, heading.rise.value, ...wide].map(v => v.toFixed(12)).join();
    loop = unchanged && key === motion && !pending() ? "asleep" : "running";
    motion = key;
    if (loop === "running") requestAnimationFrame(tick);
  };

  resize();
  window.addEventListener("resize", resize);
  new ResizeObserver(() => { recalcCenters(); wake(); }).observe(document.body);
  window.addEventListener("scroll", () => { surfaces.detailAfter = performance.now() / 1000 + 0.18; }, { passive: true });
  ["scroll", "resize", "load", "pageshow"].forEach(type => window.addEventListener(type, wake, { passive: true }));
  ["pointermove", "pointerup", "pointercancel", "pointerleave", "gesturechange", "wheel"].forEach(type => canvas.addEventListener(type, wake, { passive: true }));
  [backdrop, ringMap].forEach(image => image.addEventListener("load", wake));
  const watchDpr = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => { wake(); watchDpr(); }, { once: true });
  watchDpr();
  const settle = () => {
    cSm = chapterAt();
    cam = camFrom(cSm, centuries(simMs));
    updateCameraDistance();
  };
  /* styles.css sets scroll-behavior: smooth, so the browser's own jump to a
     fragment animated up from the top, dragged the camera through every
     planet, and was still moving when the load handler jumped, carrying the
     page past its target. Suspend smooth scrolling until the jump is done. */
  const root = document.documentElement;
  if (location.hash) root.style.scrollBehavior = "auto";
  const restoreHashPosition = () => {
    recalcCenters();
    const hash = location.hash;
    if (hash === "#top") {
      /* #top means the document origin, not the centre of the full-height
         hero chapter. Keep the fragment for new-tab fallback semantics. */
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    } else if (hash) {
      document.querySelector(hash)?.scrollIntoView({ behavior: "instant", block: "start" });
    }
    settle();
  };
  restoreHashPosition();
  window.addEventListener("load", () => {
    canvas.classList.add("is-lit");
    recalcCenters();
    settle();
    root.style.scrollBehavior = "";
  });
  requestAnimationFrame(tick);

  /* debug / verification handle: also for the curious */
  /** @type {any} */ (window).orrery = {
    date: () => new Date(simMs),
    view: () => ({ yaw, elevDeg: elev / D2R, camDist: dCam, zoom: Math.exp(-zoomOffset) }),
    scale: () => ({ mercurySunDiameters: mapR(0.38709927) / (2 * SUNPX) }),
    chapter: () => chapterAt(),
    /** @param {string} name */
    screen: name => name === "sun" ? sunPos : screenPos[IDX[String(name).toLowerCase()]],
    /** @param {string} name  @param {string | number | Date} [when] */
    state: (name, when) => {
      const i = IDX[String(name).toLowerCase()];
      if (i === undefined) return null;
      const T = centuries(when ? new Date(when).getTime() : simMs);
      const pos = positionAt(EL[i], T);
      return { rAU: pos.r, lonDeg: pos.lon, zAU: pos.z, periodDays: periodDays[i] };
    },
  };
})();
