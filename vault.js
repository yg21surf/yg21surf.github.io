// The page around the vault: what is on the big screen, the library, the profile and the player.
// The 3D room lives in vault-scene.js; without WebGL the films fall back to a plain list.
const body = document.body;
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const SHELVES = [
  ['selected', 'Selected'],
  ['nightlife', 'Nightlife'],
  ['fashion', 'Fashion'],
  ['food', 'Food'],
  ['events', 'Events'],
];

const el = (tag, props = {}, children = []) => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
};
const describe = work => [
  el('span', { textContent: work.ja }),
  el('span', { textContent: work.en, lang: 'en' }),
  el('time', { textContent: work.duration }),
];

const data = await fetch('assets/vault/works.json').then(r => r.json());
const works = data.works;

// ----- The player: one film with sound and controls -----
const player = document.querySelector('.player');
const playerVideo = player.querySelector('video');
let scene = null;
const openPlayer = work => {
  player.querySelector('.player-title').textContent = work.title;
  player.querySelector('.player-description').replaceChildren(...describe(work).slice(0, 2));
  playerVideo.width = work.width;
  playerVideo.height = work.height;
  player.style.setProperty('--player-ratio', `${work.width} / ${work.height}`);
  playerVideo.poster = work.poster;
  playerVideo.src = work.video;
  playerVideo.muted = false;
  scene?.pause();
  player.showModal();
  const p = playerVideo.play();
  if (p) p.catch(() => {}); // The controls stay if the browser refuses to start with sound.
};
player.querySelector('.player-close').addEventListener('click', () => player.close());
player.addEventListener('click', event => { if (event.target === player) player.close(); });
player.addEventListener('close', () => {
  playerVideo.pause();
  playerVideo.removeAttribute('src');
  playerVideo.load();
  scene?.resume();
});

// ----- What is on the big screen -----
const nowTitle = document.querySelector('.now-title');
const nowDescription = document.querySelector('.now-description');
const nowSound = document.querySelector('.now-sound');
let current = null;
const setNow = work => {
  current = work;
  nowTitle.textContent = work ? work.title : 'Showreel';
  nowDescription.replaceChildren(...(work ? describe(work) : []));
  nowSound.hidden = !work;
};
nowSound.addEventListener('click', () => { if (current) openPlayer(current); });

// ----- Library and profile drawers -----
const drawers = new Map([...document.querySelectorAll('.drawer')].map(d => [d.id, d]));
document.querySelectorAll('[data-open]').forEach(button => {
  const drawer = drawers.get(button.dataset.open);
  button.addEventListener('click', () => {
    drawer.showModal();
    button.setAttribute('aria-expanded', 'true');
  });
  drawer.addEventListener('close', () => button.setAttribute('aria-expanded', 'false'));
});
drawers.forEach(drawer => {
  drawer.querySelector('.drawer-close').addEventListener('click', () => drawer.close());
  drawer.addEventListener('click', event => { if (event.target === drawer) drawer.close(); });
});
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  drawers.get('library').showModal();
});

const choose = work => {
  document.querySelector('.hint').classList.add('is-gone');
  document.querySelector('.label').classList.remove('is-on');
  setNow(work);
  if (scene) scene.show(work);
  else openPlayer(work);
};

const library = document.querySelector('.library');
SHELVES.forEach(([shelf, name]) => {
  const list = works.filter(w => w.shelf === shelf);
  library.append(el('section', { className: 'shelf' }, [
    el('h3', { textContent: name, lang: 'en' }),
    el('ul', {}, list.map(work => {
      const button = el('button', { type: 'button', className: 'film' }, [
        el('img', { src: `assets/posters/thumb/${work.slug}.jpg`, alt: '', width: work.width, height: work.height, loading: 'lazy', decoding: 'async' }),
        el('span', { className: 'film-title', textContent: work.title, lang: 'en' }),
        el('span', { className: 'film-description' }, describe(work)),
      ]);
      button.addEventListener('click', () => {
        drawers.get('library').close();
        choose(work);
      });
      return el('li', {}, [button]);
    })),
  ]));
});

// ----- The room -----
const hint = document.querySelector('.hint');
const label = document.querySelector('.label');
const onHover = (work, x, y) => {
  label.textContent = work ? work.title : '';
  label.classList.toggle('is-on', Boolean(work));
  if (work) label.style.translate = `${Math.round(x + 14)}px ${Math.round(y + 16)}px`;
};

const fallback = error => {
  if (error) console.warn('Vault: showing the plain list instead of the room.', error);
  body.classList.remove('is-loading');
  body.classList.add('is-fallback');
  const section = document.querySelector('.fallback');
  section.hidden = false;
  SHELVES.forEach(([shelf, name]) => {
    const list = works.filter(w => w.shelf === shelf);
    section.append(el('section', { className: 'fallback-shelf' }, [
      el('h2', { textContent: name, lang: 'en' }),
      el('ul', {}, list.map(work => {
        const button = el('button', { type: 'button' }, [
          el('img', { src: `assets/posters/thumb/${work.slug}.jpg`, alt: '', width: work.width, height: work.height, loading: 'lazy', decoding: 'async' }),
          el('span', { className: 'film-title', textContent: work.title, lang: 'en' }),
          el('span', { className: 'film-description' }, describe(work)),
        ]);
        button.addEventListener('click', () => openPlayer(work));
        return el('li', { className: work.height > work.width ? 'is-tall' : '' }, [button]);
      })),
    ]));
  });
};

const webgl = (() => {
  try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; }
})();

if (!webgl) fallback(new Error('WebGL2 is not available'));
else {
  try {
    const { createVault } = await import('./vault-scene.js');
    scene = await createVault({
      canvas: document.querySelector('.vault-canvas'),
      data,
      reducedMotion: motion.matches,
      onPick: choose,
      onHover,
      onOpenMain: () => { if (current) openPlayer(current); },
      onReady: () => {
        body.classList.remove('is-loading');
        body.classList.add('is-ready');
        if (!motion.matches) setTimeout(() => hint.classList.add('is-gone'), 7000);
      },
    });
  } catch (error) {
    scene = null;
    fallback(error);
  }
}
