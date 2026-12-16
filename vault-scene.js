// The vault: one round room, one camera, one light. The screens are the only light;
// the boy, the floor and the air all take their colour from what is on the big screen.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

const ROOM = { radius: 6.4, center: new THREE.Vector3(0, 0, -1.7) };
const ROW = { height: 0.6, gap: 0.085, base: 0.1 };
// Shelves by row, bottom to top. Rows repeat their films to close the ring.
// The selected films sit at the big screen's height; the rows fade towards floor and ceiling.
const ROWS = [
  { shelves: ['events', 'food'], dim: 0.42 },
  { shelves: ['nightlife'], dim: 0.7 },
  { shelves: ['selected'], dim: 0.95 },
  { shelves: ['fashion', 'food'], dim: 0.78 },
  { shelves: ['nightlife'], dim: 0.56, offset: 5 },
  { shelves: ['events', 'selected'], dim: 0.38, offset: 2 },
  { shelves: ['nightlife'], dim: 0.25, offset: 9 },
  // Only a tall phone screen looks this high.
  { shelves: ['fashion', 'events'], dim: 0.17, offset: 3 },
  { shelves: ['nightlife'], dim: 0.11, offset: 2 },
  { shelves: ['selected', 'food'], dim: 0.075, offset: 4 },
];
const MAIN = { width: 3.1, height: 3.1 * 9 / 16 };
const BOY = { height: 0.9, aspect: 640 / 608, still: 'assets/vault/boy.webp' };
const AMBIENT = new THREE.Color(0.0007, 0.0024, 0.0026); // linear, not display RGB
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const fogVertex = `
  #include <fog_pars_vertex>
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const screenFragment = `
  #include <fog_pars_fragment>
  uniform sampler2D map;
  uniform vec2 cellA;
  uniform vec2 cellB;
  uniform float mixAB;
  uniform float bright;
  varying vec2 vUv;
  void main() {
    vec3 a = texture2D(map, vUv * 0.5 + cellA).rgb;
    vec3 b = texture2D(map, vUv * 0.5 + cellB).rgb;
    vec3 c = mix(a, b, mixAB);
    // The wall shares the room's cool grade; only the big screen shows a film's own colour.
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, 0.78) * vec3(0.62, 0.95, 0.91);
    // A monitor is a touch brighter in the middle than at its edges.
    vec2 e = smoothstep(vec2(0.0), vec2(0.06, 0.04), vUv) * smoothstep(vec2(0.0), vec2(0.06, 0.04), 1.0 - vUv);
    c *= bright * mix(0.72, 1.0, e.x * e.y);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

const mainFragment = `
  #include <fog_pars_fragment>
  uniform sampler2D map;
  uniform float videoAspect;
  uniform float screenAspect;
  uniform float fade;
  uniform float bright;
  uniform float mapIsVideo;
  varying vec2 vUv;
  void main() {
    vec2 uv = vUv;
    float k = videoAspect / screenAspect;
    if (k < 1.0) uv.x = (uv.x - 0.5) / k + 0.5; else uv.y = (uv.y - 0.5) * k + 0.5;
    float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    vec3 c = texture2D(map, clamp(uv, 0.0, 1.0)).rgb * inside;
    // r160 uploads VideoTexture as RGBA8. Unlike sRGB image textures, it
    // needs an explicit transfer to linear light in a custom shader.
    // The same inline decode r160 uses for video maps (DECODE_VIDEO_TEXTURE).
    if (mapIsVideo > 0.5) c = mix(pow(c * 0.9478672986 + vec3(0.0521327014), vec3(2.4)), c * 0.0773993808, vec3(lessThanEqual(c, vec3(0.04045))));
    c *= bright * fade;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

const haloFragment = `
  uniform vec3 tint;
  uniform vec2 rect;
  uniform float strength;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * rect * 2.6;
    vec2 d = max(abs(p) - rect * 0.5, 0.0);
    // Light spills a hand's width around the screen; in linear light that is a small number.
    float r = length(d);
    float g = (exp(-r * 8.0) * 0.94 + exp(-r * 2.8) * 0.06) * step(0.0001, r);
    gl_FragColor = vec4(tint * g * strength, 1.0);
    #include <colorspace_fragment>
  }`;

const boyFragment = `
  uniform sampler2D map;
  uniform vec3 light;
  uniform vec3 ambient;
  uniform vec2 texel;
  uniform vec2 lightDir;
  uniform float rimWidth;
  uniform float softness;
  varying vec2 vUv;
  void main() {
    // A silhouette against the screen. The figure is soft and nearly black, and only
    // its outline catches the film's light. The picture's own detail (the glinting hair,
    // the smooth cloth) is left out on purpose: it is what made him read as generated.
    float soft = texture2D(map, vUv).a * 0.2, wide = 0.0;
    vec2 grad = vec2(0.0);
    for (int i = 0; i < 8; i++) {
      float angle = float(i) * 0.7853982;
      vec2 d = vec2(cos(angle), sin(angle));
      soft += texture2D(map, vUv + d * texel * softness).a * 0.1;
      float w = texture2D(map, vUv + d * texel * rimWidth).a;
      wide += w * 0.125;
      grad += d * w;
    }
    float a = clamp((soft - 0.04) / 0.92, 0.0, 1.0);
    // The rim is the thin band just inside the outline, brightest on the side facing the screen.
    vec2 outward = -grad / max(length(grad), 1e-4);
    float edge = pow(clamp(soft - wide, 0.0, 1.0), 1.4);
    // Light from the screen reaches his head, shoulders and knees, not the side of him near the floor.
    float facing = smoothstep(-0.15, 0.8, dot(outward, lightDir)) * smoothstep(0.42, 0.82, vUv.y);
    float form = min(dot(texture2D(map, vUv).rgb, vec3(0.2126, 0.7152, 0.0722)), 0.12);
    vec3 lit = light * (edge * facing * 2.0 + form * 0.02) + ambient * 0.1;
    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a);
  }`;

const shadowFragment = `
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    // Local +y faces the screen. Contact is at the rear edge of the
    // cast shadow, exactly beneath the silhouette's bottom edge.
    float contact = exp(-(p.x * p.x * 2.4 + pow(p.y - 0.58, 2.0) * 32.0));
    float tail = exp(-p.x * p.x * 3.2) * smoothstep(-1.0, -0.5, p.y) * (1.0 - smoothstep(0.35, 0.8, p.y));
    float a = clamp(contact * 0.92 + tail * 0.36, 0.0, 0.94);
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
  }`;

const floorShader = {
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    camPos: { value: new THREE.Vector3() },
    tint: { value: new THREE.Color() },
    pool: { value: new THREE.Vector4(0, -5, 2.2, 3.4) },
    texel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
    lowQuality: { value: 0 },
  },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 vUvProj;
    varying vec3 vWorld;
    void main() {
      vUvProj = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform vec3 camPos;
    uniform vec3 tint;
    uniform vec4 pool;
    uniform vec2 texel;
    uniform float lowQuality;
    varying vec4 vUvProj;
    varying vec3 vWorld;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
    }
    void main() {
      vec2 uv = vUvProj.xy / vUvProj.w;
      float grain = noise(vWorld.xz * vec2(52.0, 31.0));
      float streak = noise(vWorld.xz * vec2(18.0, 1.8));
      uv += (vec2(streak, grain) - 0.5) * texel * vec2(2.0, 5.0);
      vec3 acc = vec3(0.0);
      float wsum = 0.0;
      // A glossy floor: reflections smear far more along the depth than across it.
      for (int i = -3; i <= 3; i++) {
        for (int j = -1; j <= 1; j++) {
          if (lowQuality > 0.5 && j != 0) continue;
          vec2 o = vec2(float(j) * 1.5, float(i) * 7.0) * texel;
          float w = exp(-float(i * i) / 5.0 - float(j * j) / 2.0);
          acc += texture2D(tDiffuse, uv + o).rgb * w;
          wsum += w;
        }
      }
      vec3 refl = acc / wsum;
      float dist = length(vWorld.xz - camPos.xz);
      float near = smoothstep(0.5, 3.6, dist);
      vec2 q = (vWorld.xz - pool.xy) / pool.zw;
      vec3 c = color * mix(0.62, 1.0, grain)
        + refl * mix(0.018, 0.19, near) * mix(0.6, 1.0, streak) * mix(0.76, 1.0, grain)
        + tint * 0.0025 * exp(-dot(q, q));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

const grainShader = {
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform float time;
    uniform vec2 aspect;
    uniform vec2 resolution;
    uniform vec4 leftQuiet;
    uniform vec4 rightQuiet;
    varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030) + time * 0.37); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
    void main() {
      vec2 p = (vUv - 0.5) * vec2(min(aspect.x, 1.5), 1.0);
      float av = smoothstep(0.4, 0.95, length(p)) * 0.5;
      // Screen-space falloff keeps the moving wall out of the lettering.
      // These rectangles are measured from the live header, in CSS pixels.
      vec2 px = vec2(vUv.x, 1.0 - vUv.y) * resolution;
      vec2 dl = max(max(leftQuiet.xy - px, px - leftQuiet.zw), 0.0);
      vec2 dr = max(max(rightQuiet.xy - px, px - rightQuiet.zw), 0.0);
      float quiet = max(exp(-dot(dl, dl) / 1800.0), exp(-dot(dr, dr) / 1800.0)) * 0.86;
      av = max(av, quiet);
      float ag = 0.012 * (1.0 - av);
      float n = hash(floor(gl_FragCoord.xy));
      float a = av + ag;
      gl_FragColor = vec4(vec3(n) * ag / max(a, 1e-4), a);
    }`,
};

export async function createVault({ canvas, data, reducedMotion, onPick, onHover, onOpenMain, onReady, onError }) {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance' });
  if (!renderer.capabilities.isWebGL2) { renderer.dispose(); throw new Error('WebGL2 is required'); }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x020304, 1);
  renderer.autoClear = false;
  let dprCap = coarse ? 1.5 : 1.75;
  let disposed = false, held = false, running = false, rafId = 0, readyTimer = 0;
  let lightened = false, overlay = null, floor = null, resizeObserver = null;
  const events = new AbortController();
  const listen = (target, name, callback) => target.addEventListener(name, callback, { signal: events.signal });
  const ownedTextures = new Set();
  const videos = [];
  const ownTexture = texture => { ownedTextures.add(texture); return texture; };
  const releaseTexture = texture => { if (texture) { texture.dispose(); ownedTextures.delete(texture); } };
  const canPlay = () => !disposed && !held && !document.hidden;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x020605, 0.065);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 40);
  const lookTarget = new THREE.Vector3();
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    running = false;
    cancelAnimationFrame(rafId);
    clearTimeout(readyTimer);
    events.abort();
    resizeObserver?.disconnect();
    videos.forEach(video => { video.pause(); video.removeAttribute('src'); video.load(); });
    const geometries = new Set(), shaderMaterials = new Set();
    [scene, overlay].filter(Boolean).forEach(root => root.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) shaderMaterials.add(object.material);
    }));
    geometries.forEach(geometry => geometry.dispose());
    shaderMaterials.forEach(material => material.dispose());
    ownedTextures.forEach(texture => texture.dispose());
    ownedTextures.clear();
    floor?.getRenderTarget().dispose();
    renderer.dispose();
    onHover?.(null);
  };
  try {

  const loader = new THREE.TextureLoader();
  const loadTexture = url => new Promise(resolve => {
    loader.load(url, texture => {
      if (disposed) { texture.dispose(); resolve(null); return; }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      resolve(ownTexture(texture));
    }, undefined, () => resolve(null));
  });

  // Tint: the average colour of the big screen, followed slowly.
  const tint = new THREE.Color(0.25, 0.32, 0.32);
  const tintTarget = tint.clone();
  const tintLight = new THREE.Color();
  const sampler = document.createElement('canvas');
  sampler.width = 16; sampler.height = 9;
  const sampleContext = sampler.getContext('2d', { willReadFrequently: true });

  // ----- The wall -----
  const wall = new THREE.Group();
  wall.position.copy(ROOM.center);
  scene.add(wall);
  const works = data.works;
  const bySlug = new Map(works.map(w => [w.slug, w]));
  const materials = [];
  const textures = new Map();
  const textureFor = work => {
    if (!textures.has(work.slug)) textures.set(work.slug, loadTexture(work.screen));
    return textures.get(work.slug);
  };
  const screens = [];
  const screenGeometry = new THREE.PlaneGeometry(1, 1);
  const cells = [[0, 0.5], [0.5, 0.5], [0, 0], [0.5, 0]];

  const materialFor = (work, row) => {
    const known = materials.find(m => m.userData.work === work && m.userData.row === row);
    if (known) return known;
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      map: { value: null }, cellA: { value: new THREE.Vector2(0, 0.5) }, cellB: { value: new THREE.Vector2(0.5, 0.5) },
      mixAB: { value: 0 }, bright: { value: 0 },
    }]);
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: fogVertex, fragmentShader: screenFragment, fog: true });
    const start = Math.floor(Math.random() * 4);
    material.userData = { work, row, cell: start, next: 4 + Math.random() * 6, base: 0, active: 0, hover: 0 };
    uniforms.cellA.value.set(...cells[start]);
    uniforms.cellB.value.set(...cells[(start + 1) % 4]);
    materials.push(material);
    return material;
  };

  const circumference = Math.PI * 2 * ROOM.radius;
  ROWS.forEach((row, index) => {
    const films = works.filter(w => row.shelves.includes(w.shelf));
    const list = [];
    let length = 0;
    for (let i = row.offset || 0; length < circumference; i++) {
      const work = films[i % films.length];
      const width = ROW.height * work.width / work.height;
      if (length + width + ROW.gap > circumference + width * 0.5) break;
      list.push({ work, width });
      length += width + ROW.gap;
    }
    const gap = ROW.gap + (circumference - length) / list.length;
    const y = ROW.base + index * (ROW.height + ROW.gap) + ROW.height / 2;
    let along = (index % 2) * 0.7;
    list.forEach(({ work, width }) => {
      const theta = (along + width / 2) / ROOM.radius;
      along += width + gap;
      const material = materialFor(work, index);
      material.userData.base = 0.32 * row.dim;
      const mesh = new THREE.Mesh(screenGeometry, material);
      mesh.scale.set(width, ROW.height, 1);
      mesh.position.set(ROOM.radius * Math.sin(theta), y, -ROOM.radius * Math.cos(theta));
      mesh.rotation.y = -theta;
      mesh.userData.work = work;
      wall.add(mesh);
      screens.push(mesh);
    });
  });

  // ----- The big screen -----
  const mainUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    map: { value: null }, mapIsVideo: { value: 0 }, videoAspect: { value: 16 / 9 }, screenAspect: { value: 16 / 9 }, fade: { value: 0 }, bright: { value: 1.08 },
  }]);
  const main = new THREE.Mesh(new THREE.PlaneGeometry(MAIN.width, MAIN.height),
    new THREE.ShaderMaterial({ uniforms: mainUniforms, vertexShader: fogVertex, fragmentShader: mainFragment, fog: true }));
  scene.add(main);

  const haloUniforms = { tint: { value: new THREE.Color() }, rect: { value: new THREE.Vector2(MAIN.width, MAIN.height) }, strength: { value: 0.003 } };
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(MAIN.width * 2.6, MAIN.height * 2.6),
    new THREE.ShaderMaterial({ uniforms: haloUniforms, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: haloFragment, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.renderOrder = 2;
  scene.add(halo);

  const mainVideo = document.createElement('video');
  videos.push(mainVideo);
  Object.assign(mainVideo, { muted: true, loop: true, playsInline: true, preload: 'auto' });
  mainVideo.setAttribute('playsinline', '');
  mainVideo.setAttribute('muted', '');
  const mainTexture = ownTexture(new THREE.VideoTexture(mainVideo));
  mainTexture.colorSpace = THREE.SRGBColorSpace;
  let mainPlaying = false;
  let showing = null, showRequest = 0, mainPoster = null, sourcePending = false;
  let fadeTarget = 0;

  const play = video => { if (!canPlay()) return; const p = video.play(); if (p) p.catch(() => {}); };
  const show = async item => {
    if (disposed || showing === item) return;
    const request = ++showRequest;
    showing = item;
    fadeTarget = 0;
    sourcePending = true;
    mainVideo.pause();
    materials.forEach(m => { m.userData.active = item.slug && m.userData.work.slug === item.slug ? 1 : 0; });
    const poster = await loadTexture(item.poster);
    if (disposed || request !== showRequest) { releaseTexture(poster); return; }
    mainPlaying = false;
    mainUniforms.map.value = poster;
    mainUniforms.mapIsVideo.value = 0;
    mainUniforms.videoAspect.value = item.width / item.height;
    mainUniforms.fade.value = 0;
    releaseTexture(mainPoster);
    mainPoster = poster;
    fadeTarget = 1;
    // Keep one r160 VideoTexture/rVFC chain, but reset its GPU allocation
    // when a source changes dimensions. Poster ownership stays bounded to one.
    mainTexture.dispose();
    mainVideo.src = item.video;
    mainVideo.load();
    sourcePending = false;
    play(mainVideo);
  };
  listen(mainVideo, 'playing', () => {
    if (!canPlay() || sourcePending) { mainVideo.pause(); return; }
    mainPlaying = true;
    mainTexture.needsUpdate = true;
    mainUniforms.map.value = mainTexture;
    mainUniforms.mapIsVideo.value = 1;
    if (mainVideo.videoWidth) mainUniforms.videoAspect.value = mainVideo.videoWidth / mainVideo.videoHeight;
  });

  // ----- The boy -----
  const boyUniforms = {
    map: { value: null }, light: { value: new THREE.Color(0.5, 0.5, 0.5) }, ambient: { value: AMBIENT.clone() },
    texel: { value: new THREE.Vector2(1 / 640, 1 / 608) }, lightDir: { value: new THREE.Vector2(0.4, 0.9) }, rimWidth: { value: 4 }, softness: { value: 2.5 },
  };
  const boy = new THREE.Mesh(new THREE.PlaneGeometry(BOY.height * BOY.aspect, BOY.height),
    new THREE.ShaderMaterial({
      uniforms: boyUniforms, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: boyFragment, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
  boy.renderOrder = 5;
  scene.add(boy);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: shadowFragment, transparent: true, depthWrite: false,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.layers.set(1); // kept out of the floor's mirror camera, which sees layer 0 only
  camera.layers.enable(1);
  shadow.renderOrder = 3;
  scene.add(shadow);

  const boyStill = await loadTexture(BOY.still);
  if (boyStill) {
    boyStill.colorSpace = THREE.NoColorSpace;
    boyUniforms.map.value = boyStill;
    if (boyStill.image?.width) boyUniforms.texel.value.set(1 / boyStill.image.width, 1 / boyStill.image.height);
  }
  // A coarse copy of his silhouette, so taps beside him reach the screens behind.
  let silhouette = null;
  if (boyStill?.image) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 61;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(boyStill.image, 0, 0, 64, 61);
      silhouette = ctx.getImageData(0, 0, 64, 61).data;
    }
  }
  const onBoy = uv => {
    if (!silhouette) return false;
    const x = Math.min(63, Math.max(0, Math.floor(uv.x * 64)));
    const y = Math.min(60, Math.max(0, Math.floor((1 - uv.y) * 61)));
    return silhouette[(y * 64 + x) * 4 + 3] > 96;
  };
  // He holds still: a moving generated figure gave itself away.

  // ----- The floor -----
  floor = new Reflector(new THREE.CircleGeometry(ROOM.radius + 0.6, 72), {
    clipBias: 0.003, textureWidth: 512, textureHeight: 512, color: 0x000000, multisample: 0, shader: floorShader,
  });
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(ROOM.center.x, 0, ROOM.center.z);
  floor.material.uniforms.color.value = new THREE.Color(0.0007, 0.0009, 0.001);
  scene.add(floor);
  const floorUniforms = floor.material.uniforms;

  // ----- Grain and vignette, drawn over everything -----
  overlay = new THREE.Scene();
  const overlayCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const grainUniforms = {
    time: { value: 0 }, aspect: { value: new THREE.Vector2(1, 1) }, resolution: { value: new THREE.Vector2() },
    leftQuiet: { value: new THREE.Vector4() }, rightQuiet: { value: new THREE.Vector4() },
  };
  overlay.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: grainUniforms, vertexShader: grainShader.vertexShader, fragmentShader: grainShader.fragmentShader,
    transparent: true, depthTest: false, depthWrite: false,
  })));

  // ----- Layout: one camera for every screen shape -----
  let width = 1, height = 1, mainBase = 1, mainY = 1.9, shape = 16 / 9;
  const groundRay = new THREE.Vector3();
  const nowElement = document.querySelector('.now');
  const measureQuiet = (selector, uniform) => {
    const rect = document.querySelector(selector)?.getBoundingClientRect();
    if (rect) uniform.value.set(rect.left - 8, rect.top - 8, rect.right + 8, rect.bottom + 8);
  };
  const layout = () => {
    if (disposed) return;
    width = canvas.clientWidth || innerWidth;
    height = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap));
    renderer.setSize(width, height, false);
    const aspect = width / height;
    const t = clamp((aspect - 0.5) / 1.1, 0, 1);
    camera.aspect = aspect;
    camera.fov = lerp(58, 48, t);
    camera.position.set(0, 0.6, 0);
    lookTarget.set(lerp(0.0, 0.3, t), lerp(0.84, 1.08, t), -6);
    camera.lookAt(lookTarget);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    mainY = lerp(2.05, 1.9, t);
    main.position.set(lerp(0.0, 0.5, t), mainY, -6.15);
    mainBase = lerp(0.84, 1.06, t);
    main.lookAt(camera.position.x, main.position.y - 0.2, camera.position.z);
    halo.position.copy(main.position).add(new THREE.Vector3(0, 0, -0.06));
    halo.quaternion.copy(main.quaternion);
    halo.scale.setScalar(mainBase);

    // Intersect the desired seat position with the real floor. On phones,
    // reserve space for a two-line caption even before a film is selected.
    const phone = width < 700 && aspect < 1;
    const captionStyle = nowElement && getComputedStyle(nowElement);
    const captionBottom = phone ? parseFloat(captionStyle?.bottom) || 68 : 0;
    const reservedCaption = phone ? Math.max(120, nowElement?.offsetHeight || 0) : 0;
    const seatY = phone ? Math.min(0.755, (height - captionBottom - reservedCaption - 16) / height) : 0.92;
    groundRay.set(lerp(0.42, 0.34, t) * 2 - 1, 1 - seatY * 2, 0.5).unproject(camera).sub(camera.position);
    const distance = -camera.position.y / groundRay.y;
    const boyHeight = lerp(0.92, 1.04, t);
    boy.position.copy(camera.position).addScaledVector(groundRay, distance);
    boy.position.y = boyHeight / 2 - 0.004;
    boy.scale.setScalar(boyHeight / BOY.height);
    boy.lookAt(camera.position.x, boy.position.y, camera.position.z);
    const boyOnScreen = boy.position.clone().project(camera), screenOnScreen = main.position.clone().project(camera);
    boyUniforms.lightDir.value.set((screenOnScreen.x - boyOnScreen.x) * aspect, screenOnScreen.y - boyOnScreen.y).normalize();
    shadow.position.set(boy.position.x, 0.004, boy.position.z + 0.38);
    shadow.scale.set(boyHeight * BOY.aspect * 1.16, 1.3, 1);

    floorUniforms.pool.value.set(main.position.x, main.position.z + 1.6, 2.4, 3.2);
    const rt = floor.getRenderTarget();
    const reflectionScale = Math.min(lightened ? 0.22 : 0.36,
      (lightened ? 384 : coarse ? 512 : 768) / (Math.max(width, height) * renderer.getPixelRatio()));
    const rw = Math.max(1, Math.round(width * renderer.getPixelRatio() * reflectionScale));
    const rh = Math.max(1, Math.round(height * renderer.getPixelRatio() * reflectionScale));
    rt.setSize(rw, rh);
    floorUniforms.texel.value.set(1 / rw, 1 / rh);
    floorUniforms.lowQuality.value = lightened ? 1 : 0;
    grainUniforms.aspect.value.set(aspect, 1);
    grainUniforms.resolution.value.set(width, height);
    measureQuiet('.masthead', grainUniforms.leftQuiet);
    measureQuiet('.contact', grainUniforms.rightQuiet);
  };
  layout();
  listen(window, 'resize', layout);
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(layout);
    [canvas, nowElement, document.querySelector('.masthead'), document.querySelector('.contact')]
      .filter(Boolean).forEach(element => resizeObserver.observe(element));
  }

  // ----- Input: drag the wall round, point at a screen, tap to choose -----
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let rotation = 0, velocity = 0, drag = null, lastInput = -1e9, hovered = null, hoverMain = false;
  const autoSpeed = (Math.PI * 2) / 120;

  const pick = (x, y) => {
    const bounds = canvas.getBoundingClientRect();
    pointer.set(((x - bounds.left) / width) * 2 - 1, -((y - bounds.top) / height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    scene.updateMatrixWorld();
    const hit = raycaster.intersectObjects([boy, main, ...screens], false).find(h => h.object !== boy || onBoy(h.uv));
    if (!hit || hit.object === boy) return null;
    return hit.object;
  };
  const setHover = (object, x, y) => {
    const work = object && object !== main ? object.userData.work : null;
    hovered = work;
    hoverMain = object === main;
    materials.forEach(m => { m.userData.hover = work && m.userData.work === work ? 1 : 0; });
    canvas.style.cursor = object ? 'pointer' : drag ? 'grabbing' : 'grab';
    onHover?.(work, x, y);
  };
  listen(canvas, 'pointerdown', event => {
    if (!canPlay() || !event.isPrimary || event.button !== 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, t: performance.now(), lx: event.clientX };
    canvas.setPointerCapture(event.pointerId);
    velocity = 0;
    lastInput = performance.now();
  });
  listen(canvas, 'pointermove', event => {
    if (drag) {
      if (event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x;
      if (Math.abs(dx) > 6 || Math.abs(event.clientY - drag.y) > 6) drag.moved = true;
      if (drag.moved) {
        const now = performance.now();
        const step = -(event.clientX - drag.lx) / width * 2.4;
        rotation += step;
        velocity = reducedMotion ? 0 : clamp(step / Math.max(1, now - drag.t) * 1000, -2, 2);
        drag.t = now; drag.lx = event.clientX;
        lastInput = now;
        setHover(null);
        canvas.style.cursor = 'grabbing';
      }
      return;
    }
    if (event.pointerType === 'mouse') setHover(pick(event.clientX, event.clientY), event.clientX, event.clientY);
  });
  const endDrag = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const wasClick = !drag.moved;
    const stale = performance.now() - drag.t > 100;
    drag = null;
    if (event.type !== 'pointerup' || stale) velocity = 0;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    lastInput = performance.now();
    if (event.type === 'pointerup' && wasClick) {
      const object = pick(event.clientX, event.clientY);
      if (object === main) onOpenMain?.();
      else if (object) onPick?.(object.userData.work);
    }
    setHover(event.pointerType === 'mouse' && event.type === 'pointerup' ? pick(event.clientX, event.clientY) : null, event.clientX, event.clientY);
  };
  listen(canvas, 'pointerup', endDrag);
  listen(canvas, 'pointercancel', endDrag);
  listen(canvas, 'lostpointercapture', endDrag);
  listen(canvas, 'pointerleave', () => { if (!drag) setHover(null); });
  listen(window, 'keydown', event => {
    if (!canPlay() || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open]')) return;
    if (event.target.closest?.('button, a, input, textarea, select, video, [contenteditable="true"]')) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const direction = event.key === 'ArrowLeft' ? 1 : -1;
    if (reducedMotion) rotation += direction * 0.08; else velocity = direction * 0.9;
    lastInput = performance.now();
  });

  // ----- The loop -----
  let last = performance.now(), frames = 0, readySent = false;
  let budgetStart = last, budgetFrames = 0, lastSample = 0, lastWallScan = -Infinity;
  const frustum = new THREE.Frustum(), viewProjection = new THREE.Matrix4();
  const linearByte = Float32Array.from({ length: 256 }, (_, index) => {
    const value = index / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const loadVisibleScreens = now => {
    if (now - lastWallScan < 350) return;
    lastWallScan = now;
    wall.updateMatrixWorld(true);
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    screens.forEach(mesh => {
      const material = mesh.material;
      if (material.userData.requested || !frustum.intersectsObject(mesh)) return;
      material.userData.requested = true;
      textureFor(material.userData.work).then(texture => {
        if (disposed || !texture) return;
        material.uniforms.map.value = texture;
        material.userData.loaded = true;
      });
    });
  };
  const sampleTint = now => {
    if (!sampleContext || now - lastSample < 200) return;
    lastSample = now;
    const source = mainPlaying ? mainVideo : mainUniforms.map.value?.image;
    if (!source || (source === mainVideo && mainVideo.readyState < 2)) return;
    try {
      sampleContext.drawImage(source, 0, 0, 16, 9);
      const px = sampleContext.getImageData(0, 0, 16, 9).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < px.length; i += 4) {
        r += linearByte[px[i]]; g += linearByte[px[i + 1]]; b += linearByte[px[i + 2]];
      }
      const n = px.length / 4;
      tintTarget.setRGB(r / n, g / n, b / n);
    } catch { /* a frame that is not ready yet */ }
  };

  const frame = now => {
    rafId = 0;
    if (!running || !canPlay()) return;
    try {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    // A two-second average catches alternating fast/slow frames as well.
    budgetFrames++;
    if (now - budgetStart >= 2000) {
      if (!lightened && budgetFrames * 1000 / (now - budgetStart) < 40) {
        lightened = true;
        dprCap = 1;
        layout();
      }
      budgetStart = now; budgetFrames = 0;
    }

    if (!drag) {
      velocity *= Math.pow(0.04, dt);
      const idle = now - lastInput > 3500 && !hovered && !hoverMain;
      rotation += (velocity + (idle && !reducedMotion ? autoSpeed : 0)) * dt;
    }
    rotation %= Math.PI * 2;
    wall.rotation.y = rotation;
    loadVisibleScreens(now);

    sampleTint(now);
    tint.lerp(tintTarget, 1 - Math.pow(0.02, dt));
    const lum = 0.2126 * tint.r + 0.7152 * tint.g + 0.0722 * tint.b;
    const peak = Math.max(tint.r, tint.g, tint.b, 1e-4);
    const level = mainUniforms.fade.value * clamp(0.28 + lum * 1.6, 0.28, 0.9);
    // The film supplies most of the rim, with the surrounding teal wall
    // still present when a film contains neutral white light.
    tintLight.setRGB(lerp(0.18, tint.r / peak, 0.78) * level,
      lerp(0.65, tint.g / peak, 0.78) * level, lerp(0.6, tint.b / peak, 0.78) * level);
    boyUniforms.light.value.copy(tintLight);
    haloUniforms.tint.value.copy(tintLight);
    haloUniforms.strength.value = Math.min(0.008, 0.0025 + lum * 0.0075);
    floorUniforms.tint.value.copy(tintLight);
    floorUniforms.camPos.value.copy(camera.position);

    mainUniforms.fade.value += (fadeTarget - mainUniforms.fade.value) * (1 - Math.pow(0.002, dt));
    // The screen takes the shape of the film: a tall frame for a vertical reel, never wider than 16:9.
    const shapeTarget = clamp(mainUniforms.videoAspect.value, 9 / 16, 16 / 9);
    shape += (shapeTarget - shape) * (reducedMotion ? 1 : 1 - Math.pow(0.004, dt));
    const sy = 1 + 0.32 * clamp((1 - shape) / (1 - 9 / 16), 0, 1); // a tall frame stands a little taller
    const sx = shape / (16 / 9) * sy;
    main.scale.set(mainBase * sx, mainBase * sy, 1);
    // The lower edge remains above his head as a portrait film grows.
    main.position.y = mainY + MAIN.height * mainBase * (sy - 1) / 2;
    mainUniforms.screenAspect.value = shape;
    halo.position.copy(main.position).addScaledVector(new THREE.Vector3(0, 0, -1), 0.06);
    halo.scale.set(mainBase * sx, mainBase * sy, 1);
    haloUniforms.rect.value.set(MAIN.width * sx, MAIN.height * sy);

    materials.forEach(material => {
      const u = material.uniforms, d = material.userData;
      if (!d.loaded) { u.bright.value = 0; return; }
      if (!reducedMotion) {
        d.next -= dt;
        if (d.next <= 0 && u.mixAB.value === 0) { d.next = 5 + Math.random() * 5; d.fading = true; }
        if (d.fading) {
          u.mixAB.value = Math.min(1, u.mixAB.value + dt / 1.4);
          if (u.mixAB.value >= 1) {
            d.fading = false;
            d.cell = (d.cell + 1) % 4;
            u.cellA.value.set(...cells[d.cell]);
            u.cellB.value.set(...cells[(d.cell + 1) % 4]);
            u.mixAB.value = 0;
          }
        }
      }
      const target = d.base * (1 + d.active * 0.55 + d.hover * 0.4);
      u.bright.value += (target - u.bright.value) * (1 - Math.pow(0.01, dt));
    });

    grainUniforms.time.value = reducedMotion ? 0 : (now / 1000) % 100;

    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(overlay, overlayCamera);

    frames++;
    if (!readySent && frames > 2 && mainUniforms.fade.value > 0.2) { readySent = true; onReady?.(); }
    if (running && canPlay()) rafId = requestAnimationFrame(frame);
    } catch (error) {
      dispose();
      onError?.(error);
    }
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(rafId); rafId = 0;
    mainVideo.pause();
    if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    drag = null; velocity = 0; setHover(null);
  };
  const start = () => {
    if (running || !canPlay()) return;
    running = true; last = performance.now();
    budgetStart = last; budgetFrames = 0;
    if (mainVideo.getAttribute('src') && !sourcePending) play(mainVideo);
    rafId = requestAnimationFrame(frame);
  };
  listen(document, 'visibilitychange', () => {
    if (document.hidden) stop();
    else if (!held) start();
  });
  const pause = () => { held = true; stop(); };
  const resume = () => { held = false; start(); };
  const setReducedMotion = value => {
    if (disposed) return;
    reducedMotion = Boolean(value);
    velocity = 0;
    if (reducedMotion) grainUniforms.time.value = 0;
  };
  listen(canvas, 'webglcontextlost', event => {
    event.preventDefault();
    dispose();
    onError?.(new Error('The WebGL context was lost'));
  });

  show(data.reel);
  start();
  readyTimer = setTimeout(() => { if (!disposed && !readySent) { readySent = true; onReady?.(); } }, 4000);

  return { show, pause, resume, setReducedMotion, dispose, bySlug };
  } catch (error) {
    dispose();
    throw error;
  }
}
