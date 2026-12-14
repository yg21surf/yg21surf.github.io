/*
 * /space/ — an unbuilt ES module. The manifest is the only source of film copy.
 * Coordinates: Y is up; the astronaut and the route face +Z. All type stays in HTML.
 * Tune SCENE and the CSS tokens for the next visual review; no assets are rewritten.
 */
const SCENE = Object.freeze({
  background: 0x03060a,
  green: 0x164e46,
  greenLight: 0x3c7765,
  step: 2.8,
  modelScale: 1,
  walkSpeed: 1.15,
  maxWalkRate: 2,
  desktopCards: 400,
  mobileCards: 180,
  atlasSize: 2048,
  introSeconds: 6,
  crossFade: 0.28,
});

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries([
  'scene', 'loading', 'loading-progress', 'intro', 'intro-title', 'intro-caption',
  'skip', 'films-toggle', 'film-index', 'films-close', 'film-list', 'film-info',
  'film-count', 'film-title', 'film-ja', 'film-en', 'film-duration', 'play-film',
  'walk-hint', 'hint-en', 'hint-ja', 'contact', 'copyright', 'fallback',
  'player', 'player-video', 'player-title', 'player-close', 'transition-fade',
].map((id) => [id, $(id)]));
const mobileQuery = matchMedia('(max-width: 767px)');
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
const state = {
  films: [], index: 0, target: 0, phase: 'loading', mobile: mobileQuery.matches,
  reduced: motionQuery.matches, moving: false, indexOpen: false, playerOpen: false,
  hasWalked: false, resumePlayer: false, returnFocus: null,
  focusAfterArrival: false,
};
let world = null;
let fadeToken = 0;
let loopVideo = null;
let loopTexture = null;
let loopGeneration = 0;
const listButtons = [];
const fallbackItems = [];
const pad = (n) => String(n).padStart(2, '0');
const duration = (n) => {
  const seconds = Math.round(n);
  return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
};
const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

function setPhase(phase) {
  state.phase = phase;
  document.body.dataset.phase = phase;
  ui['loading'].hidden = phase !== 'loading';
  ui['skip'].hidden = phase !== 'intro';
  ui['intro'].hidden = phase !== 'intro';
  ui['walk-hint'].hidden = phase !== 'ready' || state.hasWalked;
  ui['films-toggle'].hidden = !['ready', 'fallback'].includes(phase);
  syncIndexAccess();
}

function progress(value) {
  ui['loading-progress'].textContent = `Loading ${Math.round(clamp(value, 0, 100))}%`;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function buildLists() {
  const shelves = new Map();
  state.films.forEach((film, index) => {
    if (!shelves.has(film.shelf)) {
      const section = element('section', 'film-shelf');
      const heading = element('h3', '', film.shelf);
      heading.lang = 'en';
      section.append(heading);
      ui['film-list'].append(section);
      shelves.set(film.shelf, section);
    }
    const button = element('button', 'film-item');
    button.type = 'button';
    button.append(element('span', 'film-number', pad(index + 1)),
      element('span', 'film-name', film.title), element('span', 'film-description', film.ja));
    button.addEventListener('click', () => {
      closeIndex(false);
      if (state.phase === 'fallback') {
        fallbackItems[index].scrollIntoView({ behavior: 'instant', block: 'start' });
        fallbackItems[index].querySelector('button').focus({ preventScroll: true });
      } else {
        state.focusAfterArrival = index !== state.index || state.moving;
        selectFilm(index);
        if (!state.moving) ui['play-film'].focus({ preventScroll: true });
      }
    });
    shelves.get(film.shelf).append(button);
    listButtons.push(button);

    const article = element('article', 'fallback-film');
    article.id = `film-${film.slug}`;
    const image = element('img', 'fallback-media');
    image.src = film.thumb;
    image.width = film.width;
    image.height = film.height;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    const caption = element('div', 'fallback-caption');
    const title = element('h2', 'fallback-title', film.title);
    title.id = `fallback-title-${index}`;
    const play = element('button', 'fallback-play', 'Play film');
    play.type = 'button';
    play.lang = 'en';
    play.setAttribute('aria-describedby', title.id);
    play.addEventListener('click', () => openPlayer(index));
    caption.append(element('span', 'fallback-number', `${pad(index + 1)} / ${pad(state.films.length)}`),
      title, element('p', 'fallback-ja', film.ja), play);
    article.append(image, caption);
    ui['fallback'].append(article);
    fallbackItems.push(article);
  });
}

function setInformation(index) {
  const film = state.films[index];
  const atContact = !film;
  document.body.classList.toggle('at-contact', atContact);
  ui['contact'].hidden = !atContact;
  ui['copyright'].hidden = !atContact;
  ui['film-info'].hidden = atContact;
  listButtons.forEach((button, i) => {
    if (i === index) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
  if (!film) return;
  ui['film-count'].textContent = `${pad(index + 1)} / ${pad(state.films.length)}`;
  ui['film-title'].textContent = film.title;
  ui['film-ja'].textContent = film.ja;
  ui['film-en'].textContent = film.en;
  ui['film-duration'].textContent = duration(film.duration);
  ui['film-duration'].dateTime = `PT${Math.round(film.duration)}S`;
  if (!state.mobile) {
    const button = listButtons[index];
    const box = ui['film-list'];
    const b = button.getBoundingClientRect();
    const p = box.getBoundingClientRect();
    if (b.top < p.top || b.bottom > p.bottom) {
      box.scrollTop += b.top - p.top - box.clientHeight * 0.35;
    }
  }
}

function syncIndexAccess() {
  const available = state.phase === 'ready' || state.phase === 'fallback';
  const visible = available && (!state.mobile || state.indexOpen);
  ui['film-index'].inert = !visible;
  ui['film-index'].setAttribute('aria-hidden', String(!visible));
  ui['films-toggle'].setAttribute('aria-expanded', String(state.indexOpen));
  if (state.mobile && state.indexOpen) {
    ui['film-index'].setAttribute('role', 'dialog');
    ui['film-index'].setAttribute('aria-modal', 'true');
  } else {
    ui['film-index'].removeAttribute('role');
    ui['film-index'].removeAttribute('aria-modal');
  }
}

function openIndex() {
  if (state.playerOpen || !['ready', 'fallback'].includes(state.phase)) return;
  state.indexOpen = true;
  document.body.classList.add('index-open');
  syncIndexAccess();
  (listButtons[state.index] || ui['films-close']).focus({ preventScroll: true });
  listButtons[state.index]?.scrollIntoView({ block: 'nearest' });
}

function closeIndex(restoreFocus = true) {
  state.indexOpen = false;
  document.body.classList.remove('index-open');
  syncIndexAccess();
  if (restoreFocus && state.mobile) ui['films-toggle'].focus({ preventScroll: true });
}

function releaseLoop() {
  loopGeneration += 1;
  if (loopVideo) {
    loopVideo.pause();
    loopVideo.removeAttribute('src');
    loopVideo.load();
    loopVideo = null;
  }
  if (world) {
    world.heroVideo.visible = false;
    world.heroVideo.material.map = null;
  }
  loopTexture?.dispose();
  loopTexture = null;
}

function resumeLoop() {
  if (loopVideo && !document.hidden && !state.playerOpen && !state.moving && state.phase === 'ready') {
    loopVideo.play().catch(() => { /* The thumbnail remains if autoplay is unavailable. */ });
  }
}

function startLoop(index) {
  releaseLoop();
  if (!world || !state.films[index]) return;
  const generation = loopGeneration;
  const video = document.createElement('video');
  loopVideo = video;
  video.muted = true;
  video.defaultMuted = true;
  video.loop = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.preload = 'auto';
  video.addEventListener('loadeddata', () => {
    if (generation !== loopGeneration || video !== loopVideo) return;
    loopTexture = new world.THREE.VideoTexture(video);
    loopTexture.colorSpace = world.THREE.SRGBColorSpace;
    world.heroVideo.material.map = loopTexture;
    world.heroVideo.material.needsUpdate = true;
    world.heroVideo.visible = true;
  }, { once: true });
  video.addEventListener('error', () => {
    if (generation === loopGeneration) releaseLoop();
  }, { once: true });
  video.src = state.films[index].loop;
  resumeLoop();
}

function openPlayer(index = state.index) {
  const film = state.films[index];
  if (!film || state.playerOpen || state.moving || !['ready', 'fallback'].includes(state.phase)) return;
  state.returnFocus = document.activeElement;
  state.playerOpen = true;
  state.resumePlayer = false;
  document.body.classList.add('player-open');
  loopVideo?.pause();
  world?.stop();
  ui['player-title'].textContent = film.title;
  const video = ui['player-video'];
  video.poster = film.poster;
  video.src = film.film;
  video.width = film.width;
  video.height = film.height;
  video.style.aspectRatio = `${film.width} / ${film.height}`;
  video.muted = false;
  ui['player'].showModal();
  ui['player-close'].focus();
  video.play().catch(() => { /* Native controls remain available for manual playback. */ });
}

function closePlayer() {
  if (!state.playerOpen) return;
  state.playerOpen = false;
  state.resumePlayer = false;
  const video = ui['player-video'];
  video.pause();
  video.removeAttribute('src');
  video.load();
  if (ui['player'].open) ui['player'].close();
  document.body.classList.remove('player-open');
  state.returnFocus?.focus({ preventScroll: true });
  if (!document.hidden) {
    world?.start();
    resumeLoop();
  }
}

function markWalked() {
  state.hasWalked = true;
  ui['walk-hint'].hidden = true;
  document.body.classList.add('has-walked');
}

function arrive(index) {
  state.index = index;
  state.target = index;
  state.moving = false;
  document.body.classList.remove('is-moving');
  ui['play-film'].disabled = false;
  setInformation(index);
  world?.arrive(index);
  startLoop(index);
  if (state.focusAfterArrival) {
    ui['play-film'].focus({ preventScroll: true });
    state.focusAfterArrival = false;
  }
}

function selectFilm(index) {
  if (state.phase !== 'ready' || state.playerOpen || !world) return;
  index = clamp(index, 0, state.films.length);
  if (index === state.target) return;
  markWalked();
  state.target = index;
  state.moving = true;
  ui['play-film'].disabled = true;
  document.body.classList.add('is-moving');
  releaseLoop();
  world.hero.visible = false;
  const token = ++fadeToken;
  if (state.reduced) {
    ui['transition-fade'].style.opacity = '1';
    window.setTimeout(() => {
      if (token !== fadeToken || state.phase !== 'ready') return;
      world.jump(index);
      arrive(index);
      if (!document.hidden && !state.playerOpen) world.drawStill();
      requestAnimationFrame(() => { ui['transition-fade'].style.opacity = '0'; });
    }, 140);
  } else {
    world.moveTo(index);
  }
}

function step(direction) {
  if (state.indexOpen) return;
  // A press during a walk extends the walk to the next film instead of being dropped.
  selectFilm((state.moving ? state.target : state.index) + direction);
}

function skipIntro() {
  if (!world || state.phase !== 'intro') return;
  world.jump(0);
  setPhase('ready');
  ui['intro'].style.opacity = '0';
  arrive(0);
  if (document.activeElement === ui['skip']) ui['play-film'].focus({ preventScroll: true });
}

function showFallback(error) {
  if (error) console.warn('Space view unavailable; using the film list.', error);
  ++fadeToken;
  releaseLoop();
  world?.dispose();
  world = null;
  state.moving = false;
  ui['transition-fade'].style.opacity = '0';
  ui['scene'].hidden = true;
  ui['fallback'].hidden = false;
  ui['film-info'].hidden = true;
  ui['contact'].hidden = false;
  ui['copyright'].hidden = false;
  document.body.classList.remove('is-moving', 'at-contact');
  setPhase('fallback');
}

function updateDevice() {
  state.mobile = mobileQuery.matches;
  state.reduced = motionQuery.matches;
  document.body.classList.toggle('reduced-motion', state.reduced);
  ui['hint-en'].textContent = state.mobile ? 'Swipe to walk' : 'Scroll to walk';
  ui['hint-ja'].textContent = state.mobile ? 'スワイプで進みます' : 'スクロールで進みます';
  if (!state.mobile) closeIndex(false);
  syncIndexAccess();
  if (state.reduced && state.phase === 'intro') skipIntro();
  if (state.reduced && state.moving && world) {
    ++fadeToken;
    world.jump(state.target);
    arrive(state.target);
    ui['transition-fade'].style.opacity = '0';
  }
  world?.resize();
}

function trapFocus(event, region) {
  const nodes = [...region.querySelectorAll('button:not([disabled]), a[href], video[controls]')]
    .filter((node) => node.getClientRects().length && !node.closest('[inert]'));
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (!first) return;
  if (event.shiftKey && (document.activeElement === first || !region.contains(document.activeElement))) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !region.contains(document.activeElement))) {
    event.preventDefault(); first.focus();
  }
}

function bindUI() {
  ui['skip'].addEventListener('click', skipIntro);
  ui['play-film'].addEventListener('click', () => openPlayer());
  ui['films-toggle'].addEventListener('click', () => state.indexOpen ? closeIndex() : openIndex());
  ui['films-close'].addEventListener('click', () => closeIndex());
  ui['player-close'].addEventListener('click', closePlayer);
  ui['player'].addEventListener('cancel', (event) => { event.preventDefault(); closePlayer(); });
  ui['player'].addEventListener('close', closePlayer);
  ui['player'].addEventListener('click', (event) => {
    if (event.target === ui['player']) closePlayer();
  });

  const wheel = { last: 0, sum: 0, used: false };
  window.addEventListener('wheel', (event) => {
    if (state.phase !== 'ready' || state.playerOpen || state.indexOpen || event.ctrlKey ||
        event.target.closest('#film-index')) return;
    event.preventDefault();
    const now = performance.now();
    if (now - wheel.last > 280) { wheel.sum = 0; wheel.used = false; }
    wheel.last = now;
    if (wheel.used) return;
    let delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (event.deltaMode === 1) delta *= 20;
    if (event.deltaMode === 2) delta *= innerHeight;
    if (Math.sign(delta) !== Math.sign(wheel.sum)) wheel.sum = 0;
    wheel.sum += delta;
    if (Math.abs(wheel.sum) >= 32) { wheel.used = true; step(Math.sign(wheel.sum)); }
  }, { passive: false });

  let touch = null;
  const isUI = (target) => target.closest('button, a, #film-index, #player, #fallback');
  window.addEventListener('pointerdown', (event) => {
    if (state.phase !== 'ready' || state.playerOpen || state.indexOpen || isUI(event.target)) return;
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now() };
  });
  window.addEventListener('pointercancel', () => { touch = null; });
  window.addEventListener('pointerup', (event) => {
    if (!touch || event.pointerId !== touch.id) return;
    const gesture = touch;
    touch = null;
    if (state.playerOpen || state.indexOpen || state.phase !== 'ready') return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 44) {
      step(Math.sign(Math.abs(dy) >= Math.abs(dx) ? -dy : -dx));
    } else if (Math.hypot(dx, dy) < 12 && performance.now() - gesture.time < 700 && !isUI(event.target)) {
      world?.pick(event.clientX, event.clientY);
    }
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (state.playerOpen) closePlayer();
      else if (state.indexOpen) closeIndex();
      return;
    }
    if (event.key === 'Tab') {
      if (state.playerOpen) trapFocus(event, ui['player']);
      else if (state.mobile && state.indexOpen) trapFocus(event, ui['film-index']);
      return;
    }
    if (state.playerOpen || state.indexOpen || state.phase !== 'ready' || event.altKey || event.metaKey || event.ctrlKey) return;
    if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key)) {
      event.preventDefault();
      if (!event.repeat) step(['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1);
    } else if (event.key === 'Enter' && !event.target.closest('a, button, video') && !event.repeat) {
      event.preventDefault(); openPlayer();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      state.resumePlayer = state.playerOpen && !ui['player-video'].paused;
      ui['player-video'].pause();
      loopVideo?.pause();
      world?.stop();
    } else {
      if (state.playerOpen && state.resumePlayer) ui['player-video'].play().catch(() => {});
      else if (!state.playerOpen) { world?.start(); resumeLoop(); }
    }
  });
  window.addEventListener('pagehide', () => { world?.stop(); loopVideo?.pause(); ui['player-video'].pause(); });
  window.addEventListener('pageshow', () => {
    if (!document.hidden && !state.playerOpen) { world?.start(); resumeLoop(); }
  });
  window.addEventListener('resize', updateDevice);
  mobileQuery.addEventListener('change', updateDevice);
  motionQuery.addEventListener('change', updateDevice);
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => world?.recompose()).observe(ui['film-info']);
  }
}

async function loadImage(src) {
  const image = new Image();
  image.decoding = 'async';
  image.src = src;
  await image.decode();
  return image;
}

/* One padded atlas supplies both the tunnel instances and all stationary cards. */
function buildAtlas(THREE, images, maxSize) {
  const size = Math.min(SCENE.atlasSize, maxSize);
  const columns = Math.ceil(Math.sqrt(images.length));
  const rows = Math.ceil(images.length / columns);
  const cellWidth = Math.floor(size / columns);
  const cellHeight = Math.floor(size / rows);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Atlas canvas unavailable');
  context.fillStyle = '#03060a';
  context.fillRect(0, 0, size, size);
  const rects = images.map((image, index) => {
    const inset = 4;
    const ratio = Math.min((cellWidth - inset * 2) / image.width, (cellHeight - inset * 2) / image.height);
    const width = Math.round(image.width * ratio);
    const height = Math.round(image.height * ratio);
    const x = (index % columns) * cellWidth + inset;
    const y = Math.floor(index / columns) * cellHeight + inset;
    context.drawImage(image, x, y, width, height);
    // Duplicate edge texels so minification never samples the neighbouring film.
    context.drawImage(image, 0, 0, 1, image.height, x - 2, y, 2, height);
    context.drawImage(image, image.width - 1, 0, 1, image.height, x + width, y, 2, height);
    context.drawImage(image, 0, 0, image.width, 1, x, y - 2, width, 2);
    context.drawImage(image, 0, image.height - 1, image.width, 1, x, y + height, width, 2);
    return [(x + 0.5) / size, 1 - (y + height - 0.5) / size, (width - 1) / size, (height - 1) / size];
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, rects };
}

function seedRandom(seed = 21) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

async function createWorld(THREE, GLTFLoader, RoomEnvironment, DRACOLoader) {
  const renderer = new THREE.WebGLRenderer({ canvas: ui['scene'], antialias: !state.mobile, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(SCENE.background);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SCENE.background);
  scene.fog = new THREE.FogExp2(SCENE.background, 0.008);
  const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.08, 650);
  const clockUniform = { value: 0 };
  const random = seedRandom();
  const textures = [];
  let disposed = false;
  let animation = 0;
  let lastFrame = 0;
  let elapsed = 0;
  let z = 0;
  let velocity = 0;
  let destination = 0;
  let flight = null;
  let idle, walk, activeAction, mixer, astronaut;
  const endZ = state.films.length * SCENE.step;

  // Allocate the environment before the model is visible: its metal visor needs it.
  const environment = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environmentTarget = pmrem.fromScene(environment, 0.04);
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = 0.2;
  environment.dispose();
  pmrem.dispose();
  // Only the astronaut takes light. A side-on sun, a blue earth bounce from below and a cool
  // rim from ahead keep the white suit from flattening and let its folds read from behind.
  scene.add(new THREE.HemisphereLight(0xdfe6ea, SCENE.green, 0.3));
  const key = new THREE.DirectionalLight(0xfff3e0, 3.6);
  const earthLight = new THREE.DirectionalLight(0x7fa6d6, 0.9);
  const rimLight = new THREE.DirectionalLight(0xe8eef5, 2.2);
  scene.add(key, key.target, earthLight, earthLight.target, rimLight, rimLight.target);
  const footLight = new THREE.PointLight(0xaacabe, 3.2, 5, 1.5);
  scene.add(footLight);
  const cardLight = new THREE.PointLight(0xe6e8de, 5, 9, 1.6);
  scene.add(cardLight);

  // The astronaut mesh is Draco-compressed; the decoder comes from the same three.js release.
  const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
  const modelLoader = new GLTFLoader().setDRACOLoader(draco);
  let thumbsLoaded = 0;
  let modelProgress = 0;
  const assetProgress = () => progress(15 + 45 * thumbsLoaded / state.films.length + 35 * modelProgress);
  let images, gltf;
  try {
    [images, gltf] = await Promise.all([
      Promise.all(state.films.map(async (film) => {
        const image = await loadImage(film.thumb);
        thumbsLoaded += 1; assetProgress(); return image;
      })),
      new Promise((resolve, reject) => modelLoader.load('assets/astronaut.glb', (result) => {
        modelProgress = 1; assetProgress(); draco.dispose(); resolve(result);
      }, (event) => {
        if (event.lengthComputable) { modelProgress = event.loaded / event.total; assetProgress(); }
      }, reject)),
    ]);
  } catch (error) {
    environmentTarget.dispose(); renderer.dispose(); throw error;
  }
  const atlas = buildAtlas(THREE, images, renderer.capabilities.maxTextureSize);
  atlas.texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  textures.push(atlas.texture);
  const plainGeometry = new THREE.PlaneGeometry(1, 1);
  function atlasGeometry(index) {
    const geometry = plainGeometry.clone();
    const uv = geometry.attributes.uv;
    const rect = atlas.rects[index];
    for (let i = 0; i < uv.count; i++) uv.setXY(i, rect[0] + uv.getX(i) * rect[2], rect[1] + uv.getY(i) * rect[3]);
    return geometry;
  }
  function basicMaterial(extra = {}) {
    return new THREE.MeshBasicMaterial({ map: atlas.texture, side: THREE.DoubleSide, toneMapped: false, ...extra });
  }

  const gallery = new THREE.Group();
  scene.add(gallery);
  const cards = state.films.map((film, index) => {
    const aspect = film.width / film.height;
    const height = aspect > 1 ? 1.65 : 2.45;
    const card = new THREE.Mesh(atlasGeometry(index), basicMaterial({ color: 0x7e8984 }));
    card.scale.set(height * aspect, height, 1);
    card.position.set((index % 2 ? -1 : 1) * (3.75 + (index % 3) * 0.25), 2.45 + (index % 3) * 0.2, index * SCENE.step + 3.8);
    card.rotation.y = (index % 2 ? -1 : 1) * 0.18;
    card.userData.index = index;
    card.userData.baseY = card.position.y;
    gallery.add(card);
    return card;
  });

  const hero = new THREE.Group();
  const heroThumb = new THREE.Mesh(atlasGeometry(0), basicMaterial());
  const heroVideo = new THREE.Mesh(plainGeometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }));
  heroVideo.position.z = 0.008;
  heroVideo.visible = false;
  hero.add(heroThumb, heroVideo);
  hero.visible = false;
  scene.add(hero);

  function tunnelCenter(depth) {
    return new THREE.Vector3(depth < 0 ? Math.sin((depth + 8) * 0.055) * 5 : Math.sin(depth * 0.025) * 2, 3, depth);
  }
  const instanceCount = SCENE.desktopCards;
  const tunnelGeometry = plainGeometry.clone();
  const atlasAttributes = new Float32Array(instanceCount * 4);
  const phases = new Float32Array(instanceCount);
  const tunnelMaterial = basicMaterial({ color: 0xc4c9c5, transparent: true, opacity: 0.78 });
  tunnelMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uDriftTime = clockUniform;
    shader.vertexShader = 'attribute vec4 atlasRect; attribute float driftPhase; uniform float uDriftTime;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = atlasRect.xy + vMapUv * atlasRect.zw;');
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += 0.035 * sin(uDriftTime * 0.22 + driftPhase);');
  };
  tunnelMaterial.customProgramCacheKey = () => 'space-atlas-drift-v1';
  const tunnel = new THREE.InstancedMesh(tunnelGeometry, tunnelMaterial, instanceCount);
  const object = new THREE.Object3D();
  // Interleave the whole route so reducing instance count preserves its full length.
  for (let i = 0; i < instanceCount; i++) {
    const index = i % state.films.length;
    const film = state.films[index];
    const introCard = i % 5 < 3;
    const ring = Math.floor(i / 10);
    const depth = introCard ? -65 + ((ring * 7) % 40) * 1.6 : -2 + ((ring * 13) % 40) / 39 * (endZ + 24);
    const angle = (i % 10) / 10 * Math.PI * 2 + ring * 0.057;
    const radius = introCard ? 7.4 + Math.sin(ring * 0.2) : 11.5 + Math.sin(ring * 0.3) * 2;
    const center = tunnelCenter(depth);
    object.position.copy(center).add(new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0));
    object.lookAt(center);
    const height = film.width > film.height ? 2.0 : 3.25;
    object.scale.set(height * film.width / film.height, height, 1);
    object.updateMatrix();
    tunnel.setMatrixAt(i, object.matrix);
    atlasAttributes.set(atlas.rects[index], i * 4);
    phases[i] = random() * Math.PI * 2;
  }
  tunnelGeometry.setAttribute('atlasRect', new THREE.InstancedBufferAttribute(atlasAttributes, 4));
  tunnelGeometry.setAttribute('driftPhase', new THREE.InstancedBufferAttribute(phases, 1));
  tunnel.count = state.mobile ? SCENE.mobileCards : SCENE.desktopCards;
  tunnel.computeBoundingSphere();
  scene.add(tunnel);

  // Three restrained star sizes, with a very small proportion of warm dust.
  const starCount = state.mobile ? 1000 : 2000;
  const starPositions = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const starPhases = new Float32Array(starCount);
  const starColors = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const azimuth = random() * Math.PI * 2;
    const elevation = Math.acos(2 * random() - 1);
    const radius = 170 + random() * 280;
    starPositions.set([Math.sin(elevation) * Math.cos(azimuth) * radius, Math.cos(elevation) * radius, Math.sin(elevation) * Math.sin(azimuth) * radius + endZ / 2], i * 3);
    starSizes[i] = i % 17 === 0 ? 2.6 : i % 4 === 0 ? 1.6 : 1;
    starPhases[i] = random() * 6.28;
    starColors.set(i % 43 === 0 ? [0.58, 0.43, 0.27] : [0.66, 0.72, 0.71], i * 3);
  }
  const starsGeometry = new THREE.BufferGeometry();
  starsGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starsGeometry.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starsGeometry.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
  starsGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const starDpr = { value: 1 };
  const starsMaterial = new THREE.ShaderMaterial({
    uniforms: { uTime: clockUniform, uDpr: starDpr },
    transparent: true, depthWrite: false, vertexColors: true,
    vertexShader: `attribute float aSize; attribute float aPhase; uniform float uDpr;
      varying float vPhase; varying vec3 vColor;
      void main() { vPhase = aPhase; vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = aSize * uDpr; }`,
    fragmentShader: `uniform float uTime; varying float vPhase; varying vec3 vColor;
      void main() { float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard;
        float pulse = .78 + .22 * sin(uTime * .45 + vPhase);
        gl_FragColor = vec4(vColor, (1. - smoothstep(.25, 1., r)) * pulse);
        #include <colorspace_fragment>
      }`,
  });
  scene.add(new THREE.Points(starsGeometry, starsMaterial));

  const nebulaMaterial = new THREE.ShaderMaterial({
    uniforms: { uTime: clockUniform, uGreen: { value: new THREE.Color(SCENE.green) }, uLight: { value: new THREE.Color(SCENE.greenLight) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main() { vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vUv; uniform float uTime; uniform vec3 uGreen; uniform vec3 uLight;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y); }
      float fbm(vec2 p) { float n=0., a=.5; for(int i=0;i<5;i++){n+=a*noise(p);p=mat2(.8,-.6,.6,.8)*p*2.1;a*=.5;}return n; }
      void main(){ vec2 p=vUv*vec2(5.,3.); float n=fbm(p+fbm(p*1.7)+vec2(uTime*.002,0.));
        float shape=exp(-pow((vUv.y-.45-sin(vUv.x*6.)*.12)*4.2,2.));
        float edge=smoothstep(0.,.18,vUv.x)*(1.-smoothstep(.7,1.,vUv.x))*smoothstep(0.,.2,vUv.y)*(1.-smoothstep(.78,1.,vUv.y));
        float cloud=smoothstep(.28,.8,n)*shape*edge;
        gl_FragColor=vec4(mix(uGreen,uLight,n*n)*.8,cloud*.6);
        #include <colorspace_fragment>
      }`,
  });
  const nebula = new THREE.Mesh(new THREE.PlaneGeometry(330, 170), nebulaMaterial);
  nebula.position.set(-50, 30, 200);
  nebula.rotation.z = -0.32;
  nebula.renderOrder = -2;
  scene.add(nebula);

  const routeLength = endZ + 7;
  const roadMaterial = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uGreen: { value: new THREE.Color(SCENE.greenLight) } },
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 vUv; uniform vec3 uGreen;
      void main(){float x=abs(vUv.x-.5)*2.; float edge=exp(-x*x*7.);
        float core=exp(-x*x*34.); float end=smoothstep(0.,.018,vUv.y)*(1.-smoothstep(.976,1.,vUv.y));
        gl_FragColor=vec4(mix(uGreen,vec3(.84,.89,.85),core),(.11*edge+.34*core)*end);
        #include <colorspace_fragment>
      }`,
  });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(2.4, routeLength), roadMaterial);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, -0.018, endZ / 2);
  scene.add(road);
  const coreRoad = new THREE.Mesh(new THREE.PlaneGeometry(0.085, routeLength), new THREE.MeshBasicMaterial({ color: 0xd8e3dc, transparent: true, opacity: 0.38, depthWrite: false }));
  coreRoad.rotation.x = -Math.PI / 2;
  coreRoad.position.copy(road.position).y += 0.002;
  scene.add(coreRoad);

  astronaut = gltf.scene;
  astronaut.scale.setScalar(SCENE.modelScale);
  scene.add(astronaut);
  mixer = new THREE.AnimationMixer(astronaut);
  idle = mixer.clipAction(THREE.AnimationClip.findByName(gltf.animations, 'Idle'));
  walk = mixer.clipAction(THREE.AnimationClip.findByName(gltf.animations, 'Walk'));
  idle.play(); activeAction = idle;
  function action(next) {
    if (activeAction === next) return;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    activeAction.crossFadeTo(next, SCENE.crossFade, false);
    activeAction = next;
  }

  const followPosition = new THREE.Vector3();
  const followTarget = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const tempVector = new THREE.Vector3();
  const compositionCamera = camera.clone();
  const screenPoint = new THREE.Vector3();
  const heroRight = new THREE.Vector3();
  const heroUp = new THREE.Vector3();
  const heroForward = new THREE.Vector3();
  const composition = { centerX: 0.4, centerY: 0.34, width: 0.5, height: 0.4 };
  function followPose(depth) {
    if (state.mobile) {
      followPosition.set(1.3, 4.0, depth - 8.6);
      followTarget.set(0.15, 1.1, depth + 3.8);
    } else {
      followPosition.set(1.8, 3.25, depth - 6.4);
      followTarget.set(-0.45, 2.3, depth + 4.0);
    }
  }
  function frameHero(index) {
    const film = state.films[index];
    hero.visible = Boolean(film) && state.phase === 'ready' && !state.moving;
    if (!film) return;
    const aspect = film.width / film.height;
    const depth = state.mobile ? 13.5 : 10.8;
    const frustumHeight = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const frustumWidth = frustumHeight * camera.aspect;
    const height = Math.min(frustumHeight * composition.height, frustumWidth * composition.width / aspect);
    hero.scale.set(height * aspect, height, 1);
    // Reserve a screen area while keeping the film a real plane in front of the figure.
    // Landscape films then also fit inside narrow tablet screens.
    camera.getWorldDirection(heroForward);
    heroRight.setFromMatrixColumn(camera.matrixWorld, 0);
    heroUp.setFromMatrixColumn(camera.matrixWorld, 1);
    const offsetY = camera.view?.enabled ? camera.view.offsetY / innerHeight : 0;
    hero.position.copy(camera.position).addScaledVector(heroForward, depth)
      .addScaledVector(heroRight, (composition.centerX - 0.5) * frustumWidth)
      .addScaledVector(heroUp, (0.5 - composition.centerY - offsetY) * frustumHeight);
    // A camera-facing plane preserves the film's exact aspect without cropping.
    hero.quaternion.copy(camera.quaternion);
    cardLight.position.set(hero.position.x, 1.5, hero.position.z - 1.1);
    cardLight.intensity = 5;
  }

  function layoutComposition() {
    const width = innerWidth;
    const height = innerHeight;
    const style = getComputedStyle(document.documentElement);
    const edge = parseFloat(style.getPropertyValue('--edge')) || 24;
    camera.clearViewOffset();
    if (state.mobile) {
      followPose(z);
      compositionCamera.copy(camera);
      compositionCamera.position.copy(followPosition);
      compositionCamera.lookAt(followTarget);
      compositionCamera.updateMatrixWorld();
      screenPoint.set(0, 0, z).project(compositionCamera);
      const feetY = (1 - screenPoint.y) * height / 2;
      const infoTop = ui['film-info'].hidden ? height * 0.75 : ui['film-info'].getBoundingClientRect().top;
      const safeFeetY = Math.min(height * 0.71, infoTop - 24);
      const verticalOffset = Math.max(0, feetY - safeFeetY);
      camera.setViewOffset(width, height, 0, verticalOffset, width, height);
      screenPoint.set(0, 1.83 * SCENE.modelScale, z).project(compositionCamera);
      const headY = (1 - screenPoint.y) * height / 2 - verticalOffset;
      const top = Math.max(104, height * 0.14);
      const bottom = Math.max(top + 80, Math.min(height * 0.5, headY - 20));
      composition.centerX = 0.5;
      composition.centerY = (top + bottom) / (2 * height);
      composition.width = (width - edge * 2) / width;
      composition.height = (bottom - top) / height;
    } else {
      const indexLeft = ui['film-index'].getBoundingClientRect().left;
      const left = Math.max(edge, width * 0.12);
      const right = Math.min(width * 0.65, indexLeft - 32);
      composition.centerX = (left + right) / (2 * width);
      composition.centerY = 0.34;
      composition.width = Math.max(0.2, (right - left) / width);
      composition.height = 0.4;
    }
  }
  function setHeroThumb(index) {
    if (!state.films[index]) return;
    heroThumb.geometry.dispose();
    heroThumb.geometry = atlasGeometry(index);
  }

  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, state.mobile ? 1.5 : 2));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = state.mobile ? 53 : 48;
    camera.updateProjectionMatrix();
    starDpr.value = renderer.getPixelRatio();
    tunnel.count = state.mobile ? SCENE.mobileCards : SCENE.desktopCards;
    layoutComposition();
    if (state.phase !== 'intro') {
      followPose(z);
      camera.position.copy(followPosition);
      lookTarget.copy(followTarget);
      camera.lookAt(lookTarget);
      frameHero(state.index);
    }
  }

  function updateIntro(t) {
    if (t < 3.5) {
      const p = smooth(t / 3.5);
      const depth = THREE.MathUtils.lerp(-62, -10, p);
      camera.position.copy(tunnelCenter(depth));
      camera.position.y += 0.3;
      lookTarget.copy(tunnelCenter(depth + 13));
      lookTarget.y = 2.5;
      camera.lookAt(lookTarget);
    } else {
      // A two-part continuous arc: rise above the figure, then descend behind it.
      const p = smooth((t - 3.5) / 2.5);
      const start = tunnelCenter(-10); start.y += 0.3;
      followPose(0);
      const over = new THREE.Vector3(0, 13, -0.35);
      if (p < 0.5) camera.position.lerpVectors(start, over, smooth(p * 2));
      else camera.position.lerpVectors(over, followPosition, smooth((p - 0.5) * 2));
      tempVector.set(0, 1.1, 0.6);
      if (p < 0.5) lookTarget.lerpVectors(tunnelCenter(3), tempVector, smooth(p * 2));
      else lookTarget.lerpVectors(tempVector, followTarget, smooth((p - 0.5) * 2));
      camera.lookAt(lookTarget);
      tunnelMaterial.opacity = THREE.MathUtils.lerp(0.78, 0.27, p);
    }
    const opacity = smooth((t - 1.5) / 0.55) * (1 - smooth((t - 3.55) / 0.45));
    ui['intro'].style.opacity = String(opacity);
    if (t >= SCENE.introSeconds) skipIntro();
  }

  function updateTravel(dt) {
    if (flight) {
      flight.time += dt;
      const t = clamp(flight.time / flight.duration, 0, 1);
      z = THREE.MathUtils.lerp(flight.start, destination, smooth(t));
      astronaut.position.y = Math.sin(t * Math.PI) * 0.18;
      action(idle);
      if (t >= 1) { flight = null; astronaut.position.y = 0; arrive(state.target); }
    } else if (state.moving) {
      const delta = destination - z;
      const maxSpeed = SCENE.walkSpeed * SCENE.modelScale * SCENE.maxWalkRate;
      const desired = Math.sign(delta) * Math.min(maxSpeed, Math.sqrt(Math.abs(delta) * 8));
      velocity += (desired - velocity) * (1 - Math.exp(-dt * 11));
      const distance = velocity * dt;
      if (Math.abs(delta) <= Math.max(Math.abs(distance), 0.008)) {
        z = destination; velocity = 0; action(idle); arrive(state.target);
      } else {
        z += distance;
        action(walk);
        walk.setEffectiveTimeScale(Math.min(SCENE.maxWalkRate, Math.abs(velocity) / (SCENE.walkSpeed * SCENE.modelScale)));
      }
    }
    const targetAngle = state.moving && !flight && velocity < -0.02 ? Math.PI : 0;
    const difference = Math.atan2(Math.sin(targetAngle - astronaut.rotation.y), Math.cos(targetAngle - astronaut.rotation.y));
    astronaut.rotation.y += difference * (1 - Math.exp(-dt * 9));
    astronaut.position.z = z;
    followPose(z);
    if (flight) followPosition.y += Math.sin(Math.PI * flight.time / flight.duration) * 2.3;
    const damping = 1 - Math.exp(-dt * 7);
    camera.position.lerp(followPosition, damping);
    lookTarget.lerp(followTarget, damping);
    camera.lookAt(lookTarget);
    frameHero(state.index);
  }

  function update(dt) {
    elapsed += dt;
    clockUniform.value = state.reduced ? 0 : elapsed;
    if (state.phase === 'intro') updateIntro(elapsed);
    else if (state.phase === 'ready') updateTravel(dt);
    if (!state.reduced) mixer.update(dt);
    footLight.position.set(0, 0.55, z + 0.6);
    key.position.set(6, 4.5, z - 1.5);
    key.target.position.set(0, 1, z);
    earthLight.position.set(-4, -1.5, z + 2);
    earthLight.target.position.set(0, 1, z);
    rimLight.position.set(-1.5, 4.5, z + 6);
    rimLight.target.position.set(0, 1.2, z);
    cardLight.intensity = state.moving || state.index === state.films.length ? 0 : 5;
    gallery.visible = state.phase !== 'intro' || elapsed > 4.2;
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      card.visible = i !== state.index || state.moving;
      card.position.y = card.userData.baseY + (state.reduced ? 0 : Math.sin(elapsed * 0.35 + i * 0.8) * 0.07);
    }
  }

  function tick(now) {
    animation = 0;
    if (disposed || document.hidden || state.playerOpen || state.phase === 'fallback') return;
    const frameInterval = state.mobile ? 1000 / 30 : 1000 / 60;
    if (lastFrame && now - lastFrame < frameInterval - 0.8) {
      animation = requestAnimationFrame(tick); return;
    }
    const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.07) : 1 / 60;
    lastFrame = now;
    update(dt);
    renderer.render(scene, camera);
    animation = requestAnimationFrame(tick);
  }
  function start() {
    if (!animation && !disposed && !document.hidden && !state.playerOpen && state.phase !== 'fallback') {
      lastFrame = 0;
      animation = requestAnimationFrame(tick);
    }
  }
  function stop() {
    cancelAnimationFrame(animation); animation = 0; lastFrame = 0;
  }
  function jump(index) {
    z = index * SCENE.step;
    destination = z; velocity = 0; flight = null;
    astronaut.position.set(0, 0, z);
    astronaut.rotation.y = 0;
    action(idle);
    followPose(z);
    camera.position.copy(followPosition);
    lookTarget.copy(followTarget);
    camera.lookAt(lookTarget);
    tunnelMaterial.opacity = 0.27;
  }
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function pick(x, y) {
    if (state.moving) return;
    pointer.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    if (hero.visible && raycaster.intersectObject(hero, true).length) { openPlayer(); return; }
    const hit = raycaster.intersectObjects(cards.filter((card) => card.visible), false)[0];
    if (hit) selectFilm(hit.object.userData.index);
  }
  function dispose() {
    if (disposed) return;
    disposed = true; stop();
    mixer.stopAllAction();
    const geometries = new Set();
    const materials = new Set();
    scene.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach((m) => materials.add(m));
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    textures.forEach((texture) => texture.dispose());
    environmentTarget.dispose();
    renderer.dispose();
  }
  ui['scene'].addEventListener('webglcontextlost', (event) => {
    event.preventDefault(); showFallback(new Error('WebGL context lost'));
  }, { once: true });
  resize();
  return {
    THREE, hero, heroVideo, start, stop, resize, jump, pick, dispose,
    recompose() { if (!disposed) { layoutComposition(); frameHero(state.index); } },
    drawStill() {
      if (document.hidden || state.playerOpen || disposed) return;
      update(0); renderer.render(scene, camera);
    },
    moveTo(index) {
      destination = index * SCENE.step;
      if (Math.abs(destination - z) >= SCENE.step * 2.9) {
        flight = { start: z, time: 0, duration: clamp(Math.abs(destination - z) * 0.025, 1.1, 2.2) };
        velocity = 0;
      } else { flight = null; astronaut.position.y = 0; }
    },
    arrive(index) {
      astronaut.position.y = 0;
      action(idle);
      setHeroThumb(index);
      layoutComposition();
      frameHero(index);
    },
  };
}

async function boot() {
  bindUI();
  updateDevice();
  setPhase('loading');
  progress(0);
  try {
    const response = await fetch('films.json');
    if (!response.ok) throw new Error(`Film manifest ${response.status}`);
    state.films = await response.json();
    if (!Array.isArray(state.films) || !state.films.length) throw new Error('Film manifest is empty');
    buildLists();
    ui['intro-title'].textContent = `${state.films.length} films, adrift.`;
    ui['intro-caption'].textContent = `宇宙に浮かぶ ${state.films.length} 本から、一本を選んでください。`;
    progress(5);
    // Dynamic imports keep the HTML film list usable even when the CDN is blocked.
    const [THREE, { GLTFLoader }, { RoomEnvironment }, { DRACOLoader }] = await Promise.all([
      import('three'), import('three/addons/loaders/GLTFLoader.js'), import('three/addons/environments/RoomEnvironment.js'),
      import('three/addons/loaders/DRACOLoader.js'),
    ]);
    progress(15);
    world = await createWorld(THREE, GLTFLoader, RoomEnvironment, DRACOLoader);
    progress(100);
    if (state.reduced) {
      setPhase('ready'); world.jump(0); arrive(0);
    } else {
      setPhase('intro');
    }
    world.start();
  } catch (error) {
    showFallback(error);
  }
}

boot();
