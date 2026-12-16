// The room has a complete HTML library as well as a pointer-operated wall.
// A single player and the scene's reusable video elements own all playback.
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
const titleLanguage = work => /[\u3040-\u30ff\u3400-\u9fff]/u.test(work.title) ? 'ja' : 'en';
const describe = work => [
  ...(work.ja ? [el('span', { textContent: work.ja, lang: 'ja' })] : []),
  ...(work.en ? [el('span', { textContent: work.en, lang: 'en' })] : []),
  ...(work.duration ? [el('time', { textContent: work.duration })] : []),
];

const player = document.querySelector('.player');
const playerVideo = player.querySelector('video');
const nowTitle = document.querySelector('.now-title');
const nowDescription = document.querySelector('.now-description');
const nowSound = document.querySelector('.now-sound');
const hint = document.querySelector('.hint');
const label = document.querySelector('.label');
const library = document.querySelector('.library');
const fallbackList = document.querySelector('.fallback');
const drawers = new Map([...document.querySelectorAll('.drawer')].map(drawer => [drawer.id, drawer]));
const returnFocus = new Map();
let data = null;
let scene = null;
let current = null;
let libraryBuilt = false;
let hintTimer = 0;
let resumePlayer = false;
let leaving = false;
let disposed = false;
let loading = false;

const syncPlayback = () => {
  if (document.hidden || leaving || document.querySelector('dialog[open]')) scene?.pause();
  else scene?.resume();
};
const restoreFocus = target => {
  if (target?.isConnected && !document.querySelector('dialog[open]')) target.focus({ preventScroll: true });
};
const dismissHint = () => {
  clearTimeout(hintTimer);
  hint.classList.add('is-gone');
};

// Native modal dialogs contain keyboard focus; each close path returns it deliberately.
const openDialog = (dialog, trigger = document.activeElement) => {
  if (dialog.open) return;
  returnFocus.set(dialog, trigger);
  dialog.showModal();
  document.querySelectorAll(`[data-open="${dialog.id}"]`).forEach(button => button.setAttribute('aria-expanded', 'true'));
  dialog.querySelector('.drawer-close, .player-close')?.focus({ preventScroll: true });
  label.classList.remove('is-on');
  syncPlayback();
};
const installDialog = dialog => {
  let outsideDown = false;
  const outside = event => {
    const rect = dialog.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };
  dialog.addEventListener('pointerdown', event => { outsideDown = event.target === dialog && outside(event); });
  dialog.addEventListener('click', event => {
    if (outsideDown && event.target === dialog && outside(event)) dialog.close();
    outsideDown = false;
  });
  dialog.querySelector('.drawer-close, .player-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    document.querySelectorAll(`[data-open="${dialog.id}"]`).forEach(button => button.setAttribute('aria-expanded', 'false'));
    restoreFocus(returnFocus.get(dialog));
    returnFocus.delete(dialog);
    syncPlayback();
  });
};
[...drawers.values(), player].forEach(installDialog);

// ----- The player: one film with sound and native controls -----
const openPlayer = work => {
  if (!work) return;
  const title = player.querySelector('.player-title');
  title.textContent = work.title;
  title.lang = titleLanguage(work);
  player.querySelector('.player-description').replaceChildren(...describe(work).filter(node => node.tagName !== 'TIME'));
  playerVideo.width = work.width;
  playerVideo.height = work.height;
  player.style.setProperty('--player-ratio', `${work.width} / ${work.height}`);
  playerVideo.poster = work.poster;
  playerVideo.src = work.video;
  playerVideo.muted = false;
  playerVideo.playsInline = true;
  playerVideo.setAttribute('aria-label', [work.title, work.ja].filter(Boolean).join(' '));
  openDialog(player, document.activeElement === body ? nowTitle : document.activeElement);
  // This stays inside the original click, preserving iPhone's user activation for sound.
  playerVideo.play()?.catch(() => {}); // Native controls remain available if playback is refused.
};
player.addEventListener('close', () => {
  resumePlayer = false;
  playerVideo.pause();
  playerVideo.removeAttribute('src');
  playerVideo.removeAttribute('poster');
  playerVideo.load();
});

// ----- What is on the big screen -----
const setNow = (work, selected = true) => {
  current = work;
  nowTitle.textContent = work.title;
  nowTitle.lang = titleLanguage(work);
  nowDescription.replaceChildren(...describe(work));
  nowSound.hidden = !selected;
  body.classList.toggle('has-work', selected);
  library.querySelectorAll('[data-work]').forEach(button => {
    if (button.dataset.work === (work.slug || 'showreel')) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
};
nowSound.addEventListener('click', () => openPlayer(current));
const choose = work => {
  dismissHint();
  label.classList.remove('is-on');
  setNow(work);
  if (scene) scene.show(work);
  else openPlayer(work);
};

// No thumbnail elements or src attributes exist until the library is first opened.
const filmButton = (work, inLibrary) => {
  const button = el('button', { type: 'button', className: inLibrary ? 'film' : '' }, [
    el('img', {
      src: work.slug ? `assets/posters/thumb/${work.slug}.jpg` : work.poster,
      alt: '', width: work.width, height: work.height, loading: 'lazy', decoding: 'async',
    }),
    el('span', { className: 'film-title', textContent: work.title, lang: titleLanguage(work) }),
    el('span', { className: 'film-description' }, describe(work)),
  ]);
  button.dataset.work = work.slug || 'showreel';
  button.setAttribute('aria-label', [work.title, work.ja, work.en, work.duration].filter(Boolean).join(' '));
  if (current && (current.slug || 'showreel') === button.dataset.work) button.setAttribute('aria-current', 'true');
  button.addEventListener('click', () => {
    if (inLibrary) {
      const drawer = drawers.get('library');
      // The selected film's title becomes the next keyboard stop, followed by sound playback.
      returnFocus.set(drawer, scene ? nowTitle : document.querySelector('[data-open="library"]'));
      drawer.close();
      choose(work);
    } else openPlayer(work);
  });
  return button;
};
const buildLibrary = () => {
  if (!data || libraryBuilt) return;
  libraryBuilt = true;
  const reel = filmButton(data.reel, true);
  reel.classList.add('film--reel');
  library.replaceChildren(reel);
  SHELVES.forEach(([shelf, name]) => {
    library.append(el('section', { className: 'shelf' }, [
      el('h3', { textContent: name, lang: 'en' }),
      el('ul', {}, data.works.filter(work => work.shelf === shelf).map(work => el('li', {}, [filmButton(work, true)]))),
    ]));
  });
};
document.querySelectorAll('[data-open]').forEach(button => {
  const drawer = drawers.get(button.dataset.open);
  button.setAttribute('aria-controls', drawer.id);
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', () => {
    if (drawer.id === 'library') buildLibrary();
    openDialog(drawer, button);
  });
});
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  if (body.classList.contains('is-fallback') && fallbackList.querySelector('button')) {
    fallbackList.querySelector('button').focus();
  } else {
    buildLibrary();
    openDialog(drawers.get('library'), event.currentTarget);
  }
});

// ----- The room and its readable fallback -----
const onHover = (work, x, y) => {
  label.textContent = work ? work.title : '';
  label.classList.toggle('is-on', Boolean(work));
  if (work) {
    const left = Math.max(8, Math.min(x + 14, innerWidth - label.offsetWidth - 16));
    const top = Math.max(8, Math.min(y + 16, innerHeight - label.offsetHeight - 16));
    label.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
  }
};
const fallback = error => {
  if (error) console.warn('Vault: showing the film list.', error);
  scene?.dispose();
  scene = null;
  clearTimeout(hintTimer);
  body.classList.remove('is-loading', 'is-ready');
  body.classList.add('is-fallback');
  label.classList.remove('is-on');
  fallbackList.hidden = false;
  fallbackList.replaceChildren();
  if (!data) return;
  SHELVES.forEach(([shelf, name]) => {
    fallbackList.append(el('section', { className: 'fallback-shelf' }, [
      el('h2', { textContent: name, lang: 'en' }),
      el('ul', {}, data.works.filter(work => work.shelf === shelf).map(work =>
        el('li', { className: work.height > work.width ? 'is-tall' : '' }, [filmButton(work, false)]))),
    ]));
  });
};
const loadStatus = (container, failed) => {
  const message = el('p', { className: 'library-status', textContent: failed ? '作品を読み込めませんでした。' : '作品を読み込んでいます。' });
  message.setAttribute('role', 'status');
  container.replaceChildren(message);
  if (failed) {
    const retry = el('button', { type: 'button', className: 'library-retry', textContent: 'もう一度読み込む' });
    retry.addEventListener('click', load);
    container.append(retry);
  }
};
const load = async () => {
  if (loading) return;
  loading = true;
  loadStatus(library, false);
  if (body.classList.contains('is-fallback')) loadStatus(fallbackList, false);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('assets/vault/works.json', { signal: controller.signal });
    if (!response.ok) throw new Error(`Film data returned ${response.status}`);
    const result = await response.json();
    if (!result.reel || !Array.isArray(result.works) || !result.works.length) throw new Error('Film data is incomplete');
    data = result;
    libraryBuilt = false;
    setNow(data.reel, false);
    if (drawers.get('library').open) buildLibrary();
  } catch (error) {
    fallback(error);
    loadStatus(library, true);
    loadStatus(fallbackList, true);
    loading = false;
    return;
  } finally {
    clearTimeout(timeout);
  }
  try {
    const { createVault } = await import('./vault-scene.js');
    if (disposed) return;
    let failed = false;
    const created = await createVault({
      canvas: document.querySelector('.vault-canvas'), data, reducedMotion: motion.matches,
      onPick: choose, onHover, onOpenMain: () => openPlayer(current),
      onError: error => { failed = true; fallback(error); },
      onReady: () => {
        if (failed || disposed) return;
        body.classList.remove('is-loading', 'is-fallback');
        body.classList.add('is-ready');
        fallbackList.hidden = true;
        if (!motion.matches) hintTimer = setTimeout(dismissHint, 7000);
      },
    });
    if (failed || disposed) created.dispose();
    else {
      scene = created;
      scene.setReducedMotion(motion.matches);
      syncPlayback();
      if (current !== data.reel) scene.show(current);
    }
  } catch (error) {
    fallback(error);
  } finally {
    loading = false;
  }
};

motion.addEventListener('change', event => {
  scene?.setReducedMotion(event.matches);
  if (event.matches) clearTimeout(hintTimer);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    resumePlayer = resumePlayer || (player.open && !playerVideo.paused);
    playerVideo.pause();
  } else if (resumePlayer && player.open && !leaving) {
    resumePlayer = false;
    playerVideo.play()?.catch(() => {});
  }
  syncPlayback();
});
addEventListener('pagehide', event => {
  leaving = true;
  resumePlayer = resumePlayer || (player.open && !playerVideo.paused);
  playerVideo.pause();
  syncPlayback();
  if (!event.persisted) {
    disposed = true;
    clearTimeout(hintTimer);
    scene?.dispose();
    scene = null;
    playerVideo.removeAttribute('src');
    playerVideo.load();
  }
});
addEventListener('pageshow', () => {
  leaving = false;
  syncPlayback();
  if (resumePlayer && player.open && !document.hidden) {
    resumePlayer = false;
    playerVideo.play()?.catch(() => {});
  }
});

load();
