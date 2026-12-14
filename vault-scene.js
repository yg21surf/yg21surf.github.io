// The vault: one round room, one camera, one light. The screens are the only light;
// the boy, the floor and the air all take their colour from what is on the big screen.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

const ROOM = { radius: 6.4, center: new THREE.Vector3(0, 0, -1.7) };
const ROW = { height: 0.6, gap: 0.085, base: 0.1 };
// Shelves by row, bottom to top. Rows repeat their films to close the ring.
// The selected films sit at the big screen's height; the rows fade towards floor and ceiling.
const ROWS = [
  { shelves: ['events', 'food'], dim: 0.55 },
  { shelves: ['nightlife'], dim: 0.8 },
  { shelves: ['selected'], dim: 0.95 },
  { shelves: ['fashion', 'food'], dim: 0.85 },
  { shelves: ['nightlife'], dim: 0.68, offset: 5 },
  { shelves: ['events', 'selected'], dim: 0.48, offset: 2 },
  { shelves: ['nightlife'], dim: 0.32, offset: 9 },
  // Only a tall phone screen looks this high.
  { shelves: ['fashion', 'events'], dim: 0.24, offset: 3 },
  { shelves: ['nightlife'], dim: 0.17, offset: 2 },
  { shelves: ['selected', 'food'], dim: 0.12, offset: 4 },
];
const MAIN = { width: 3.1, height: 3.1 * 9 / 16 };
const BOY = { height: 0.9, aspect: 640 / 608, video: 'assets/vault/boy-pack.mp4', still: 'assets/vault/boy.webp' };
const AMBIENT = new THREE.Color(0.0022, 0.0038, 0.0042); // linear: the wall's faint teal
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
    c = mix(vec3(l), c, 0.72) * vec3(0.8, 0.98, 1.0);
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
  varying vec2 vUv;
  void main() {
    vec2 uv = vUv;
    float k = videoAspect / screenAspect;
    if (k < 1.0) uv.x = (uv.x - 0.5) / k + 0.5; else uv.y = (uv.y - 0.5) * k + 0.5;
    float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    vec3 c = texture2D(map, clamp(uv, 0.0, 1.0)).rgb * inside;
    c = c * bright * fade + vec3(0.004);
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
    float g = (exp(-r * 6.0) * 0.9 + exp(-r * 1.8) * 0.1) * step(0.0001, r);
    gl_FragColor = vec4(tint * g * strength, 1.0);
    #include <colorspace_fragment>
  }`;

const boyFragment = `
  uniform sampler2D map;
  uniform float packed;
  uniform vec3 light;
  uniform vec3 ambient;
  varying vec2 vUv;
  vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
  void main() {
    vec3 c; float a;
    if (packed > 0.5) {
      vec4 col = texture2D(map, vec2(vUv.x * 0.5, vUv.y));
      a = texture2D(map, vec2(0.5 + vUv.x * 0.5, vUv.y)).r;
      c = toLinear(col.rgb / max(a, 0.004));
    } else {
      vec4 col = texture2D(map, vUv);
      a = col.a;
      c = toLinear(col.rgb);
    }
    a = clamp((a - 0.02) / 0.96, 0.0, 1.0);
    // Shot under white light only, so the rim takes the colour of the film he is watching.
    // His back faces away from the screen: only the lit rim follows the film; the shadow side stays dark.
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float rim = smoothstep(0.03, 0.35, l);
    vec3 lit = c * light * mix(0.42, 1.25, rim) + ambient * (0.3 + c * 6.0);
    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a);
  }`;

const shadowFragment = `
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float contact = exp(-(p.x * p.x * 2.2 + pow(p.y + 0.62, 2.0) * 30.0));
    float tail = exp(-p.x * p.x * 3.0) * smoothstep(-0.75, -0.45, p.y) * (1.0 - smoothstep(-0.5, 0.95, p.y));
    float a = clamp(contact * 0.85 + tail * 0.42, 0.0, 0.9);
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
    varying vec4 vUvProj;
    varying vec3 vWorld;
    void main() {
      vec2 uv = vUvProj.xy / vUvProj.w;
      vec3 acc = vec3(0.0);
      float wsum = 0.0;
      // A glossy floor: reflections smear far more along the depth than across it.
      for (int i = -5; i <= 5; i++) {
        for (int j = -1; j <= 1; j++) {
          vec2 o = vec2(float(j) * 2.0, float(i) * 4.5) * texel;
          float w = exp(-float(i * i) / 12.0 - float(j * j) / 2.0);
          acc += texture2D(tDiffuse, uv + o).rgb * w;
          wsum += w;
        }
      }
      vec3 refl = acc / wsum;
      float dist = length(vWorld.xz - camPos.xz);
      float near = smoothstep(0.5, 3.6, dist);
      vec2 q = (vWorld.xz - pool.xy) / pool.zw;
      vec3 c = color + refl * mix(0.012, 0.15, near) + tint * 0.008 * exp(-dot(q, q));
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
    varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030) + time * 0.37); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
    void main() {
      vec2 p = (vUv - 0.5) * aspect;
      float av = smoothstep(0.38, 1.05, length(p)) * 0.6;
      float ag = 0.03 * (1.0 - av);
      float n = hash(floor(gl_FragCoord.xy));
      float a = av + ag;
      gl_FragColor = vec4(vec3(n) * ag / max(a, 1e-4), a);
    }`,
};

export async function createVault({ canvas, data, reducedMotion, onPick, onHover, onOpenMain, onReady }) {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance' });
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL2 is required');
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x020304, 1);
  renderer.autoClear = false;
  let dprCap = coarse ? 1.5 : 1.75;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x030506, 0.085);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 40);
  const lookTarget = new THREE.Vector3();

  const loader = new THREE.TextureLoader();
  const loadTexture = url => new Promise(resolve => {
    loader.load(url, texture => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      resolve(texture);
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
    textureFor(work).then(texture => {
      if (!texture) return;
      uniforms.map.value = texture;
      material.userData.loaded = true;
    });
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
      material.userData.base = 0.36 * row.dim;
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
    map: { value: null }, videoAspect: { value: 16 / 9 }, screenAspect: { value: 16 / 9 }, fade: { value: 0 }, bright: { value: 1.18 },
  }]);
  const main = new THREE.Mesh(new THREE.PlaneGeometry(MAIN.width, MAIN.height),
    new THREE.ShaderMaterial({ uniforms: mainUniforms, vertexShader: fogVertex, fragmentShader: mainFragment, fog: true }));
  scene.add(main);

  const haloUniforms = { tint: { value: new THREE.Color() }, rect: { value: new THREE.Vector2(MAIN.width, MAIN.height) }, strength: { value: 0.5 } };
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(MAIN.width * 2.6, MAIN.height * 2.6),
    new THREE.ShaderMaterial({ uniforms: haloUniforms, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: haloFragment, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.renderOrder = 2;
  scene.add(halo);

  const mainVideo = document.createElement('video');
  Object.assign(mainVideo, { muted: true, loop: true, playsInline: true, preload: 'auto' });
  mainVideo.setAttribute('playsinline', '');
  mainVideo.setAttribute('muted', '');
  const mainTexture = new THREE.VideoTexture(mainVideo);
  mainTexture.colorSpace = THREE.SRGBColorSpace;
  let mainPlaying = false;
  let showing = null;
  let fadeTarget = 0;

  const play = video => { const p = video.play(); if (p) p.catch(() => {}); };
  const show = async item => {
    showing = item;
    fadeTarget = 0;
    materials.forEach(m => { m.userData.active = item.slug && m.userData.work.slug === item.slug ? 1 : 0; });
    const [poster] = await Promise.all([loadTexture(item.poster), new Promise(r => setTimeout(r, mainUniforms.fade.value > 0.05 ? 280 : 0))]);
    if (showing !== item) return;
    mainPlaying = false;
    mainVideo.pause();
    if (poster) {
      mainUniforms.map.value = poster;
      mainUniforms.videoAspect.value = item.width / item.height;
    }
    fadeTarget = 1;
    mainVideo.src = item.video;
    play(mainVideo);
  };
  mainVideo.addEventListener('playing', () => {
    mainPlaying = true;
    mainUniforms.map.value = mainTexture;
    if (mainVideo.videoWidth) mainUniforms.videoAspect.value = mainVideo.videoWidth / mainVideo.videoHeight;
  });

  // ----- The boy -----
  const boyUniforms = { map: { value: null }, packed: { value: 0 }, light: { value: new THREE.Color(0.5, 0.5, 0.5) }, ambient: { value: AMBIENT.clone() } };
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

  const boyStill = await new Promise(resolve => new THREE.TextureLoader().load(BOY.still, resolve, undefined, () => resolve(null)));
  if (boyStill) { boyStill.colorSpace = THREE.NoColorSpace; boyUniforms.map.value = boyStill; }
  // A coarse copy of his silhouette, so taps beside him reach the screens behind.
  let silhouette = null;
  if (boyStill?.image) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 61;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(boyStill.image, 0, 0, 64, 61);
    silhouette = ctx.getImageData(0, 0, 64, 61).data;
  }
  const onBoy = uv => {
    if (!silhouette) return true;
    const x = Math.min(63, Math.max(0, Math.floor(uv.x * 64)));
    const y = Math.min(60, Math.max(0, Math.floor((1 - uv.y) * 61)));
    return silhouette[(y * 64 + x) * 4 + 3] > 96;
  };
  const boyVideo = document.createElement('video');
  Object.assign(boyVideo, { muted: true, loop: true, playsInline: true, preload: 'auto' });
  boyVideo.setAttribute('playsinline', '');
  boyVideo.setAttribute('muted', '');
  const boyTexture = new THREE.VideoTexture(boyVideo);
  boyTexture.colorSpace = THREE.NoColorSpace;
  boyVideo.addEventListener('playing', () => { boyUniforms.map.value = boyTexture; boyUniforms.packed.value = 1; });
  if (!reducedMotion) { boyVideo.src = BOY.video; play(boyVideo); }

  // ----- The floor -----
  const floor = new Reflector(new THREE.CircleGeometry(ROOM.radius + 0.6, 72), {
    clipBias: 0.003, textureWidth: 512, textureHeight: 512, color: 0x000000, multisample: 0, shader: floorShader,
  });
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(ROOM.center.x, 0, ROOM.center.z);
  floor.material.uniforms.color.value = new THREE.Color(0.0007, 0.0009, 0.001);
  scene.add(floor);
  const floorUniforms = floor.material.uniforms;

  // ----- Grain and vignette, drawn over everything -----
  const overlay = new THREE.Scene();
  const overlayCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const grainUniforms = { time: { value: 0 }, aspect: { value: new THREE.Vector2(1, 1) } };
  overlay.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: grainUniforms, vertexShader: grainShader.vertexShader, fragmentShader: grainShader.fragmentShader,
    transparent: true, depthTest: false, depthWrite: false,
  })));

  // ----- Layout: one camera for every screen shape -----
  let width = 1, height = 1, mainBase = 1, shape = 16 / 9;
  const layout = () => {
    width = canvas.clientWidth || innerWidth;
    height = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap));
    renderer.setSize(width, height, false);
    const aspect = width / height;
    const t = clamp((aspect - 0.5) / 1.1, 0, 1);
    camera.aspect = aspect;
    camera.fov = lerp(58, 48, t);
    camera.position.set(0, lerp(0.7, 0.6, t), 0);
    lookTarget.set(lerp(0.0, 0.3, t), lerp(1.35, 1.12, t), -6);
    camera.lookAt(lookTarget);
    camera.updateProjectionMatrix();

    main.position.set(lerp(0.0, 0.5, t), lerp(2.05, 1.9, t), -6.15);
    mainBase = lerp(0.84, 1, t);
    main.lookAt(camera.position.x, main.position.y - 0.2, camera.position.z);
    halo.position.copy(main.position).add(new THREE.Vector3(0, 0, -0.06));
    halo.quaternion.copy(main.quaternion);
    halo.scale.setScalar(mainBase);

    boy.position.set(lerp(-0.15, -0.55, t), BOY.height / 2 - 0.012, lerp(-1.9, -2.0, t));
    boy.lookAt(camera.position.x, boy.position.y, camera.position.z);
    shadow.position.set(boy.position.x, 0.004, boy.position.z + 0.3);
    shadow.scale.set(BOY.height * BOY.aspect * 1.25, 1.3, 1);

    floorUniforms.pool.value.set(main.position.x, main.position.z + 1.6, 2.4, 3.2);
    const rt = floor.getRenderTarget();
    const rw = Math.round(width * renderer.getPixelRatio() * 0.4), rh = Math.round(height * renderer.getPixelRatio() * 0.4);
    rt.setSize(rw, rh);
    floorUniforms.texel.value.set(1 / rw, 1 / rh);
    grainUniforms.aspect.value.set(aspect, 1);
  };
  layout();
  addEventListener('resize', layout);

  // ----- Input: drag the wall round, point at a screen, tap to choose -----
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let rotation = 0, velocity = 0, drag = null, lastInput = -1e9, hovered = null, hoverMain = false;
  const autoSpeed = reducedMotion ? 0 : (Math.PI * 2) / 120;

  const pick = (x, y) => {
    pointer.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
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
  canvas.addEventListener('pointerdown', event => {
    drag = { x: event.clientX, y: event.clientY, start: rotation, moved: false, t: performance.now(), lx: event.clientX };
    canvas.setPointerCapture(event.pointerId);
    velocity = 0;
    lastInput = performance.now();
  });
  canvas.addEventListener('pointermove', event => {
    if (drag) {
      const dx = event.clientX - drag.x;
      if (Math.abs(dx) > 6 || Math.abs(event.clientY - drag.y) > 6) drag.moved = true;
      if (drag.moved) {
        const now = performance.now();
        const step = -(event.clientX - drag.lx) / width * 2.4;
        rotation += step;
        velocity = step / Math.max(1, now - drag.t) * 1000;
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
    if (!drag) return;
    const wasClick = !drag.moved;
    drag = null;
    lastInput = performance.now();
    if (event.type === 'pointerup' && wasClick) {
      const object = pick(event.clientX, event.clientY);
      if (object === main) onOpenMain?.();
      else if (object) onPick?.(object.userData.work);
    }
    if (event.pointerType === 'mouse') setHover(pick(event.clientX, event.clientY), event.clientX, event.clientY);
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => { if (!drag) setHover(null); });
  addEventListener('keydown', event => {
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'ArrowLeft') { velocity = 0.9; lastInput = performance.now(); }
    if (event.key === 'ArrowRight') { velocity = -0.9; lastInput = performance.now(); }
  });

  // ----- The loop -----
  let running = true, last = performance.now(), frames = 0, slowSince = 0, lightened = false, readySent = false;
  let lastSample = 0;
  const sampleTint = now => {
    if (now - lastSample < 200) return;
    lastSample = now;
    const source = mainPlaying ? mainVideo : mainUniforms.map.value?.image;
    if (!source || (source === mainVideo && mainVideo.readyState < 2)) return;
    try {
      sampleContext.drawImage(source, 0, 0, 16, 9);
      const px = sampleContext.getImageData(0, 0, 16, 9).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; }
      const n = px.length / 4;
      tintTarget.setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
    } catch { /* a frame that is not ready yet */ }
  };

  const frame = now => {
    if (!running) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    // Frame budget: if the phone cannot keep up, give up the sharper reflections first.
    if (dt > 0.025) { slowSince ||= now; } else slowSince = 0;
    if (!lightened && slowSince && now - slowSince > 2000) {
      lightened = true;
      dprCap = 1;
      layout();
    }

    if (!drag) {
      velocity *= Math.pow(0.04, dt);
      const idle = now - lastInput > 3500;
      rotation += (velocity + (idle ? autoSpeed : 0)) * dt * (idle ? 1 : 1);
    }
    wall.rotation.y = rotation;

    sampleTint(now);
    tint.lerp(tintTarget, 1 - Math.pow(0.02, dt));
    const lum = 0.2126 * tint.r + 0.7152 * tint.g + 0.0722 * tint.b;
    const peak = Math.max(tint.r, tint.g, tint.b, 1e-4);
    const level = mainUniforms.fade.value * clamp(0.55 + lum * 2.4, 0.55, 1.35);
    tintLight.setRGB(tint.r / peak * level, tint.g / peak * level, tint.b / peak * level);
    boyUniforms.light.value.copy(tintLight).multiplyScalar(0.95);
    haloUniforms.tint.value.copy(tintLight);
    haloUniforms.strength.value = 0.035 + lum * 0.2;
    floorUniforms.tint.value.copy(tintLight);
    floorUniforms.camPos.value.copy(camera.position);

    mainUniforms.fade.value += (fadeTarget - mainUniforms.fade.value) * (1 - Math.pow(0.002, dt));
    // The screen takes the shape of the film: a tall frame for a vertical reel, never wider than 16:9.
    const shapeTarget = clamp(mainUniforms.videoAspect.value, 9 / 16, 16 / 9);
    shape += (shapeTarget - shape) * (1 - Math.pow(0.004, dt));
    const sy = 1 + 0.32 * clamp((1 - shape) / (1 - 9 / 16), 0, 1); // a tall frame stands a little taller
    const sx = shape / (16 / 9) * sy;
    main.scale.set(mainBase * sx, mainBase * sy, 1);
    mainUniforms.screenAspect.value = shape;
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

    grainUniforms.time.value = (now / 1000) % 100;

    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(overlay, overlayCamera);

    frames++;
    if (!readySent && frames > 2 && mainUniforms.fade.value > 0.2) { readySent = true; onReady?.(); }
  };

  let held = false;
  const stop = () => { running = false; mainVideo.pause(); boyVideo.pause(); };
  const start = () => {
    if (running) return;
    running = true; last = performance.now();
    if (mainVideo.src) play(mainVideo);
    if (boyVideo.src) play(boyVideo);
    requestAnimationFrame(frame);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (!held) start();
  });
  const pause = () => { held = true; stop(); };
  const resume = () => { held = false; if (!document.hidden) start(); };

  show({ ...data.reel, slug: null });
  requestAnimationFrame(frame);
  setTimeout(() => { if (!readySent) { readySent = true; onReady?.(); } }, 4000);

  return { show: work => show(work), pause, resume, bySlug };
}
