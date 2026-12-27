const vertexShader = `
  attribute vec3 position;
  attribute vec3 normal;
  attribute vec2 uv;
  attribute vec4 strand;
  uniform vec3 anchors[5];
  uniform mat3 view;
  uniform vec4 window;
  uniform float phase;
  uniform float eruptRegion;
  uniform float eruptAge;
  varying vec2 strandUV;
  varying vec3 localPoint;
  varying float strength;
  varying float height;
  varying vec3 viewPoint;
  varying float across;
  varying float visible;
  varying float cooling;
  varying float shift;
  varying float loop;
  void main() {
    float density = strand.x, region = strand.z, arcade = strand.w;
    float lift = max(0.0, (length(position) - 1.0) / strand.y);
    vec3 anchor = anchors[int(region)];
    float anchored = sin(uv.x * 3.14159265);
    vec3 p = position + normal * sin(uv.x * 24.0 + phase * 6.0 + position.z * 17.0) * anchored * 0.0007;
    float mine = eruptAge >= 0.0 ? 1.0 - step(0.5, abs(region - eruptRegion)) : 0.0;
    float r = eruptAge < 45.0 ? clamp(eruptAge / 45.0, 0.0, 1.0) : 0.0;
    if (arcade > 0.5) {
      p = normalize(p) * (1.0 + (length(p) - 1.0) * (0.5 + 0.5 * smoothstep(20.0, 80.0, eruptAge)));
      visible = mine * smoothstep(20.0, 30.0, eruptAge) * (1.0 - smoothstep(70.0, 100.0, eruptAge));
      cooling = smoothstep(30.0, 90.0, eruptAge);
    } else {
      float strandRate = 0.6 + 0.9 * fract(density * 37.0 + region * 0.31);
      float rise = mine * lift * (0.08 * r + 1.25 * r * r * r) * strandRate;
      float twist = mine * (1.1 + 0.9 * strandRate) * r * lift;
      vec3 offset = p - anchor;
      offset = offset * cos(twist) + cross(anchor, offset) * sin(twist) + anchor * dot(anchor, offset) * (1.0 - cos(twist));
      p = anchor + offset * (1.0 + 3.2 * rise) + anchor * rise;
      float erupted = eruptAge < 45.0 ? (1.0 + 0.9 * smoothstep(0.05, 0.35, r)) * (1.0 - smoothstep(0.45, 0.85, r)) / (1.0 + 2.5 * rise) : smoothstep(80.0, 120.0, eruptAge);
      visible = mix(1.0, erupted, mine);
      cooling = 0.0;
    }
    shift = mine * max(eruptAge, 0.0) * 0.8 * (1.0 - arcade);
    loop = arcade;
    viewPoint = p * view;
    localPoint = p;
    strandUV = uv;
    strength = density;
    height = lift;
    across = abs((normal * view).z);
    gl_Position = vec4((viewPoint.xy - window.xy) / (window.zw - window.xy) * 2.0 - 1.0, 0.0, 1.0);
  }
`;

const noise = `
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.3, 0.7));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 p) {
    vec3 cell = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(cell), hash(cell + vec3(1,0,0)), f.x),
                   mix(hash(cell + vec3(0,1,0)), hash(cell + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(cell + vec3(0,0,1)), hash(cell + vec3(1,0,1)), f.x),
                   mix(hash(cell + vec3(0,1,1)), hash(cell + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float plasma(vec2 strandUV, vec3 localPoint, float phase, float shift) {
    float leg = strandUV.x < 0.5 ? strandUV.x : 1.0 - strandUV.x;
    float drain = noise(vec3(leg * 36.0 + phase * 9.0 + shift, strandUV.y * 5.0, localPoint.z * 40.0));
    float knots = noise(localPoint * 38.0 + vec3(phase * 3.0, phase, -phase * 1.5));
    return smoothstep(0.15, 0.9, drain * 0.5 + knots * 0.5);
  }
`;

const fragmentShader = `
  precision highp float;
  uniform float phase;
  uniform vec3 sunColour;
  uniform float sunPreserveColour;
  varying vec2 strandUV;
  varying vec3 localPoint;
  varying float strength;
  varying float height;
  varying vec3 viewPoint;
  varying float across;
  varying float visible;
  varying float cooling;
  varying float shift;
  varying float loop;
  ${noise}
  void main() {
    float r = length(viewPoint.xy);
    if (visible < 0.001 || r < 1.0 && viewPoint.z < sqrt(1.0 - r * r)) discard;
    float gas = plasma(strandUV, localPoint, phase, shift);
    float root = 1.0 - smoothstep(0.0, 0.35, height);
    vec3 prominence = mix(vec3(0.9, 0.12, 0.02), vec3(1.0, 0.45, 0.12), gas * 0.5 + root * 0.5);
    vec3 colour = mix(prominence, mix(vec3(1.0, 0.6, 0.28), vec3(0.95, 0.2, 0.04), cooling), loop);
    float intensity = dot(colour, vec3(0.2126, 0.7152, 0.0722));
    colour = mix(vec3(intensity) * sunColour, colour, sunPreserveColour);
    float alpha = min(1.0, 1.7 * pow(across, 1.4) * strength * gas) * (0.15 + 0.85 * smoothstep(0.96, 1.0, r)) * (1.0 - 0.4 * smoothstep(0.4, 1.0, height));
    colour = mix(1.055 * pow(colour, vec3(1.0 / 2.4)) - 0.055, colour * 12.92, step(colour, vec3(0.0031308)));
    gl_FragColor = vec4(colour, alpha * visible);
  }
`;

const add = (a, b, scale = 1) => a.map((v, i) => v + b[i] * scale);
const scale = (a, s) => a.map(v => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = ([ax, ay, az], [bx, by, bz]) => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
const unit = a => scale(a, 1 / Math.hypot(...a));
const turn = (x, y, angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
const join = (Type, parts) => {
  const all = new Type(parts.length * parts[0].length);
  parts.forEach((part, i) => all.set(part, i * part.length));
  return all;
};
const toSurface = ([x, y, z], tilt, spin) => {
  const [north, up] = turn(y, z, tilt);
  return [...turn(x, north, spin), up];
};

export class SolarFlares {
  constructor(regions, sunColour, sunPreserveColour, fit) {
    this.fit = fit;
    this.gl = document.createElement("canvas").getContext("webgl2");
    this.anchors = regions.map(([longitude, latitude]) => [Math.cos(longitude) * Math.cos(latitude), Math.sin(longitude) * Math.cos(latitude), Math.sin(latitude)]);
    this.colour = [sunColour, sunPreserveColour ? 1 : 0];
    this.vertices = [];
    this.indices = [];
    this.eruptRegion = 0;
    this.eruptAge = -1;
    this.wait = 30;
    this.clock = 0;
  }

  static async create(regions, sunColour, sunPreserveColour, fit) {
    const flares = new SolarFlares(regions, sunColour, sunPreserveColour, fit), gl = flares.gl;
    const nextFrame = () => new Promise(resolve => setTimeout(resolve));
    const program = flares.compile(), parallel = gl.getExtension("KHR_parallel_shader_compile");
    for (const [i, region] of regions.entries()) {
      flares.addRegion(region, i);
      await nextFrame();
    }
    while (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) await nextFrame();
    flares.prepare(program);
    return flares;
  }

  get extent() {
    return this.eruptAge >= 0 && this.eruptAge < 45 ? 2.2 : 1.3;
  }

  compile() {
    const gl = this.gl, program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return program;
  }

  prepare(program) {
    const gl = this.gl;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, join(Float32Array, this.vertices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, join(Uint32Array, this.indices), gl.STATIC_DRAW);
    for (const [name, size, start] of [["position", 3, 0], ["normal", 3, 3], ["uv", 2, 6], ["strand", 4, 8]]) {
      const at = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 48, start * 4);
    }
    this.count = this.indices.length * this.indices[0].length;
    this.vertices = this.indices = null;
    this.uniforms = Object.fromEntries(["phase", "eruptRegion", "eruptAge", "sunColour", "sunPreserveColour", "anchors", "view", "window"].map(name => [name, gl.getUniformLocation(program, name)]));
    gl.uniform3fv(this.uniforms.sunColour, this.colour[0]);
    gl.uniform1f(this.uniforms.sunPreserveColour, this.colour[1]);
    gl.uniform3fv(this.uniforms.anchors, this.anchors.flat());
    gl.enable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
  }

  addRegion([longitude, , height, width, lean], region) {
    const normal = this.anchors[region], east = [-Math.sin(longitude), Math.cos(longitude), 0];
    const tangent = add(scale(east, Math.cos(lean)), cross(normal, east), Math.sin(lean)), side = cross(normal, tangent);
    const place = (up, along, across) => add(add(scale(normal, up), tangent, along), side, across);
    for (let i = 0; i < 28; i++) {
      const haze = i % 6 === 0;
      const spread = 0.5 + 0.5 * Math.sin(i * 4.13 + region * 1.9);
      const archHeight = height * (0.18 + spread * 0.82);
      const archWidth = width * (0.42 + spread * 0.58);
      const row = (Math.sin(i * 2.399 + region) * 0.5) * width * 1.1;
      const radius = haze ? height * 0.14 : 0.003 + (0.5 + 0.5 * Math.sin(i * 1.71)) * 0.004;
      const density = haze ? 0.25 : 0.12 + 0.4 * (0.5 + 0.5 * Math.sin(i * 7.31 + region * 3.7)) ** 2;
      this.addTube(t => {
        const arch = Math.sin(t);
        const along = Math.cos(t) * archWidth;
        const radial = Math.sqrt(1 - along * along) - 0.006 + arch * archHeight * (1 + 0.16 * Math.sin(t + region));
        const twist = arch * Math.sin(t * 2 + region) * height * 0.12;
        const ripple = arch * Math.sin(t * 9 + i * 0.7) * height * 0.012;
        return place(radial + ripple, along + arch * lean * height * 0.22, row + twist);
      }, side, radius, [density, height, region, 0]);
    }
    for (let i = 0; i < 16; i++) {
      const row = (i / 15 - 0.5) * width * 1.8;
      const archWidth = width * (0.7 + 0.12 * Math.sin(i * 2.1 + region));
      const archHeight = height * (0.6 + 0.12 * Math.sin(i * 1.3));
      this.addTube(t => {
        const along = Math.cos(t) * archWidth;
        return place(Math.sqrt(1 - along * along) - 0.004 + Math.sin(t) * archHeight, along, row);
      }, side, 0.006, [0.7, height, region, 1]);
    }
  }

  addTube(path, side, radius, strand) {
    const [segments, sides] = [64, 7], first = this.vertices.length * (segments + 1) * (sides + 1), vertices = [], indices = [];
    for (let i = 0; i <= segments; i++) {
      const u = i / segments, t = u * Math.PI, centre = path(t), tangent = add(path(t + 0.001), path(t - 0.001), -1);
      const right = unit(cross(tangent, side)), up = unit(cross(right, tangent));
      for (let j = 0; j <= sides; j++) {
        const angle = j / sides * 2 * Math.PI, c = Math.cos(angle), s = Math.sin(angle);
        const ox = right[0] * c + up[0] * s, oy = right[1] * c + up[1] * s, oz = right[2] * c + up[2] * s;
        vertices.push(centre[0] + ox * radius, centre[1] + oy * radius, centre[2] + oz * radius, ox, oy, oz, u, j / sides, ...strand);
        const here = first + i * (sides + 1) + j, back = here - sides - 1;
        if (i && j) indices.push(back - 1, back, here - 1, here - 1, back, here);
      }
    }
    this.vertices.push(new Float32Array(vertices));
    this.indices.push(new Uint32Array(indices));
  }

  erupt(dt, spin, sunRate, tilt, eye) {
    const pace = Math.max(1, sunRate * 120 / 0.7);
    if (this.eruptAge < 0) {
      this.wait -= dt;
      if (this.wait > 0) return;
      const facing = angle => this.anchors.map(anchor => dot(anchor, toSurface(eye, tilt, angle)));
      const now = facing(spin), later = facing(spin - sunRate * 22 / pace);
      const limb = later.map((dot, i) => Math.abs(dot - 0.1) + (dot < now[i] ? 1 : 0));
      this.eruptRegion = limb.indexOf(Math.min(...limb));
      this.eruptAge = 0;
    }
    this.eruptAge += dt * pace;
    if (this.eruptAge >= 120) [this.eruptAge, this.wait] = [-1, 45 + Math.random() * 75];
  }

  draw(ctx, box, view, spin, sunRate, tilt, time) {
    const { gl, uniforms } = this, canvas = gl.canvas;
    const axes = [view.slice(0, 3), view.slice(3, 6), view.slice(6)];
    const size = this.fit.size(canvas, box, performance.now());
    if (size) [canvas.width, canvas.height] = size;
    this.erupt(Math.min(0.1, time - this.clock), spin, sunRate, tilt, axes[2]);
    this.clock = time;
    gl.viewport(0, 0, box.dw, box.dh);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uniforms.phase, time * 0.0135);
    gl.uniform1f(uniforms.eruptRegion, this.eruptRegion);
    gl.uniform1f(uniforms.eruptAge, this.eruptAge);
    gl.uniform4fv(uniforms.window, box.window);
    gl.uniformMatrix3fv(uniforms.view, false, axes.flatMap(axis => toSurface(axis, tilt, spin)));
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
    ctx.drawImage(canvas, 0, canvas.height - box.dh, box.dw, box.dh, box.x0, box.y0, box.w, box.h);
  }
}
