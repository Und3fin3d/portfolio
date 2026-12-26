/* Shared plot geometry. Labels and traces occupy separate regions. */
const demoPlotCache = new WeakMap();
window.DemoPlot = function(canvas, rows, times, visibleTime, options = {}) {
  if (canvas.closest('.phone-panel')?.inert) return;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height || !times.length) return;
  const ctx = canvas.getContext('2d'), ratio = devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
  }
  canvas.dataset.timeMs = String(visibleTime);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const large = width >= 480;
  const start = options.start ?? times[0], end = options.end ?? times[times.length - 1];
  const left = large ? 44 : 34, right = width - 10, rowHeight = (height - (large ? 38 : 32)) / rows.length;
  const x = time => left + (time - start) / (end - start) * (right - left);
  const number = value => Math.abs(value) >= 100 ? value.toFixed(0) : Number(value.toFixed(1)).toString();
  rows.forEach((row, rowIndex) => {
    const top = rowIndex * rowHeight, plotTop = top + (large ? 32 : 27), bottom = top + rowHeight - 9;
    const y = value => bottom - (value - row.min) / (row.max - row.min) * (bottom - plotTop);
    ctx.font = `600 ${large ? 14 : 12}px Arial`; ctx.fillStyle = row.colour; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(row.title, 2, top + (large ? 14 : 12), width - 4);
    ctx.font = `${large ? 12 : 10}px Arial`; ctx.fillStyle = DemoTheme.colour('muted'); ctx.textAlign = 'right';
    ctx.fillText(number(row.max), left - 5, plotTop + 3);
    if (bottom - plotTop > 22) ctx.fillText(number(row.min), left - 5, bottom - 2);
    ctx.save(); ctx.beginPath(); ctx.rect(left, plotTop, right - left, Math.max(1, bottom - plotTop)); ctx.clip();
    ctx.strokeStyle = DemoTheme.colour('grid'); ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const tickX = left + i / 4 * (right - left);
      ctx.beginPath(); ctx.moveTo(tickX, plotTop); ctx.lineTo(tickX, bottom); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(left, y(row.baseline ?? 0)); ctx.lineTo(right, y(row.baseline ?? 0)); ctx.stroke();
    if (row.threshold !== undefined) {
      ctx.strokeStyle = row.thresholdColour || DemoTheme.colour('threshold'); ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(left, y(row.threshold)); ctx.lineTo(right, y(row.threshold)); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.strokeStyle = row.colour; ctx.lineWidth = row.lineWidth ?? 2; ctx.lineJoin = 'round'; ctx.beginPath();
    const cacheKey = `${start}|${end}|${width}`;
    let sampled = demoPlotCache.get(row.values);
    if (!sampled || sampled.key !== cacheKey) {
      const points = [], bins = Math.max(1, Math.ceil(right - left));
      let bucket = null;
      const flush = () => {
        if (!bucket) return;
        [...new Set([bucket.first,bucket.min,bucket.max,bucket.last])].sort((a,b)=>a-b).forEach(i=>points.push(i));
      };
      for(let i=0;i<times.length;i++) {
        if(times[i]<start)continue;if(times[i]>end)break;
        const bin=Math.floor((times[i]-start)/(end-start)*bins);
        if(!bucket||bucket.bin!==bin){flush();bucket={bin,first:i,last:i,min:i,max:i};}
        bucket.last=i;
        if(row.values[i]<row.values[bucket.min])bucket.min=i;
        if(row.values[i]>row.values[bucket.max])bucket.max=i;
      }
      flush();sampled={key:cacheKey,points};demoPlotCache.set(row.values,sampled);
    }
    const geometryKey = `${plotTop}|${bottom}|${row.min}|${row.max}`;
    if (sampled.geometryKey !== geometryKey) {
      sampled.path = new Path2D();
      sampled.points.forEach((i, index) => {
        if (index === 0) sampled.path.moveTo(x(times[i]), y(row.values[i]));
        else sampled.path.lineTo(x(times[i]), y(row.values[i]));
      });
      sampled.geometryKey = geometryKey;
    }
    // Reveal the cached curve continuously, including between stored samples.
    ctx.save(); ctx.beginPath();
    ctx.rect(left, plotTop, Math.max(0, Math.min(right, x(visibleTime)) - left), Math.max(1, bottom - plotTop));
    ctx.clip(); ctx.stroke(sampled.path); ctx.restore();
    if (row.spikes) {
      ctx.strokeStyle = DemoTheme.colour('spike'); ctx.lineWidth = 2;
      row.spikes.filter(t => t >= start && t <= visibleTime).forEach(t => {
        ctx.beginPath(); ctx.moveTo(x(t), bottom); ctx.lineTo(x(t), plotTop); ctx.stroke();
      });
    }
    ctx.strokeStyle = DemoTheme.colour('muted'); ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x(visibleTime), plotTop); ctx.lineTo(x(visibleTime), bottom); ctx.stroke();
    ctx.restore();
    if (row.markers) {
      ctx.fillStyle = row.colour;
      row.markers.filter(point => point.time >= start && point.time <= end && point.time <= visibleTime && point.value >= row.min && point.value <= row.max).forEach(point => {
        ctx.beginPath(); ctx.arc(x(point.time), y(point.value), 2.75, 0, Math.PI * 2); ctx.fill();
      });
    }
  });
  ctx.font = `${large ? 12 : 10}px Arial`; ctx.textBaseline = 'middle'; ctx.fillStyle = DemoTheme.colour('muted'); ctx.textAlign = 'center';
  for (let i = 0; i <= 4; i++) ctx.fillText(number(start + i / 4 * (end - start)), left + i / 4 * (right - left), height - 23);
  ctx.fillText('Time (ms)', (left + right) / 2, height - 8);
};

/* Regular playback uses one time scale for the diagrams and graphs. */
window.DemoClockMap = function({ start, end }) {
  const duration = end - start;
  return {
    at(fraction) { return start + Math.max(0, Math.min(1, fraction)) * duration; },
    fraction(time) { return Math.max(0, Math.min(1, (time - start) / duration)); }
  };
};

/* The two synapse demos draw the same neurons. */
window.DemoDrawing = (() => {
  function seeded(seed) {
    let value = seed >>> 0;
    return () => {
      value = (value + 0x6d2b79f5) >>> 0;
      let t = Math.imul(value ^ (value >>> 15), 1 | value);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function taperedPath(points, startWidth, endWidth) {
    const left = [];
    const right = [];
    for (let i = 0; i < points.length; i++) {
      const previous = points[Math.max(0, i - 1)];
      const next = points[Math.min(points.length - 1, i + 1)];
      let dx = next[0] - previous[0];
      let dy = next[1] - previous[1];
      const length = Math.hypot(dx, dy) || 1;
      dx /= length;
      dy /= length;
      const fraction = i / Math.max(1, points.length - 1);
      const half = (startWidth + (endWidth - startWidth) * fraction) / 2;
      left.push([points[i][0] - dy * half, points[i][1] + dx * half]);
      right.push([points[i][0] + dy * half, points[i][1] - dx * half]);
    }
    right.reverse();
    const format = list => list.map(p => p[0].toFixed(2) + " " + p[1].toFixed(2)).join(" L");
    return "M" + format(left) + " L" + format(right) + " Z";
  }

  // A neurite segment: a slightly curved polyline that drifts with the random
  // walk so branches never look like straight rays.
  function neurite(x, y, angle, length, steps, rng, curl) {
    const points = [[x, y]];
    let direction = angle;
    for (let i = 0; i < steps; i++) {
      direction += (rng() - 0.5) * curl;
      const step = length / steps;
      const last = points[points.length - 1];
      points.push([last[0] + Math.cos(direction) * step, last[1] + Math.sin(direction) * step]);
    }
    return { points, endAngle: direction };
  }

  function dendriteTree(x, y, angle, length, width, depth, rng, output) {
    const segment = neurite(x, y, angle, length, 7, rng, 0.34);
    const endWidth = Math.max(0.7, width * 0.55);
    output.push(taperedPath(segment.points, width, endWidth));
    if (depth <= 0) return;
    const tip = segment.points[segment.points.length - 1];
    const spread = 0.42 + rng() * 0.3;
    const children = depth > 1 ? 2 : (rng() > 0.35 ? 2 : 1);
    for (let i = 0; i < children; i++) {
      const side = children === 1 ? (rng() - 0.5) * 0.6 : (i === 0 ? -spread : spread);
      dendriteTree(tip[0], tip[1], segment.endAngle + side, length * (0.62 + rng() * 0.18), endWidth, depth - 1, rng, output);
    }
  }

  // Closed Catmull-Rom outline: an irregular soma that bulges where dendrites
  // leave it, rather than a circle or an ellipse.
  function somaPath(cx, cy, radius, angles, rng) {
    const count = 26;
    const points = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      let bulge = 0;
      angles.forEach(a => {
        const difference = Math.abs(((angle - a + Math.PI) % (Math.PI * 2)) - Math.PI);
        bulge = Math.max(bulge, Math.exp(-Math.pow(difference / 0.34, 2)));
      });
      const r = radius * (0.88 + 0.05 * Math.sin(i * 2.3) + (rng() - 0.5) * 0.07 + 0.26 * bulge);
      points.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r * 0.92]);
    }
    let d = "M" + points[0][0].toFixed(2) + " " + points[0][1].toFixed(2);
    for (let i = 0; i < count; i++) {
      const p0 = points[(i - 1 + count) % count];
      const p1 = points[i];
      const p2 = points[(i + 1) % count];
      const p3 = points[(i + 2) % count];
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += " C" + c1[0].toFixed(2) + " " + c1[1].toFixed(2) + "," + c2[0].toFixed(2) + " " + c2[1].toFixed(2) + "," + p2[0].toFixed(2) + " " + p2[1].toFixed(2);
    }
    return d + " Z";
  }

  function node(name, attributes, parent) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    parent.appendChild(element);
    return element;
  }

  // Multipolar neuron: irregular soma, several tapering branched dendrites, one
  // axon leaving a distinct hillock.
  function drawNeuron(parent, options) {
    const rng = seeded(options.seed);
    const group = node("g", {}, parent);
    const dendritePaths = [];
    options.dendriteAngles.forEach(angle => {
      const start = [
        options.cx + Math.cos(angle) * options.radius * 0.85,
        options.cy + Math.sin(angle) * options.radius * 0.8
      ];
      dendriteTree(start[0], start[1], angle, options.dendriteLength * (0.8 + rng() * 0.45), options.radius * 0.34, 2, rng, dendritePaths);
    });
    dendritePaths.forEach(d => node("path", { d, fill: options.fill, stroke: options.stroke, "stroke-width": 1.1, "stroke-linejoin": "round" }, group));

    node("path", {
      d: somaPath(options.cx, options.cy, options.radius, options.dendriteAngles.concat([options.axonAngle]), seeded(options.seed + 7)),
      fill: options.fill,
      stroke: options.stroke,
      "stroke-width": 2.2
    }, group);
    node("ellipse", { cx: options.cx + options.radius * 0.05, cy: options.cy, rx: options.radius * 0.42, ry: options.radius * 0.36, fill: "var(--demo-paper)", stroke: options.stroke, "stroke-width": 1.4 }, group);
    node("circle", { cx: options.cx + options.radius * 0.12, cy: options.cy + options.radius * 0.05, r: options.radius * 0.13, fill: options.stroke, opacity: .55 }, group);
    return group;
  }

  return { seeded, taperedPath, node, drawNeuron };
})();
