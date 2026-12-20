import { createLocalStore, createSupabaseStore } from './store.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const COLORS = {
  yellow: '#fff59d',
  pink: '#f8bbd0',
  blue: '#b3e5fc',
  green: '#c5e1a5',
  lavender: '#d1c4e9',
};

const board = document.getElementById('board');
const emptyMsg = document.getElementById('empty');
const composer = document.getElementById('composer');
const textBox = document.getElementById('text');
const swatches = composer.querySelector('.swatches');

const statusPill = document.getElementById('status');

// ---------- Personal link ----------
// Each person's link looks like  ?name=Mom&board=<family key>. The app saves
// both the first time, then tidies the address bar, so the installed app
// (which opens without them) still knows who's writing and which board to show.
const params = new URLSearchParams(location.search);
for (const [param, saveAs, max] of [['name', 'hello:name', 20], ['board', 'hello:board', 200]]) {
  const value = params.get(param)?.trim();
  if (value) localStorage.setItem(saveAs, value.slice(0, max));
}
if (params.has('name') || params.has('board')) history.replaceState(null, '', location.pathname);

const boardKey = localStorage.getItem('hello:board') || '';
const shared = Boolean(SUPABASE_URL && SUPABASE_KEY && self.supabase);

const STATUS = {
  offline: "Can't reach the board right now. Trying again…",
  unsaved: "That didn't save. Check your internet and try again.",
};
function setStatus(kind) {
  statusPill.textContent = STATUS[kind] || '';
  statusPill.hidden = !STATUS[kind];
}

const store = shared && boardKey
  ? createSupabaseStore({ url: SUPABASE_URL, key: SUPABASE_KEY, board: boardKey, onStatus: setStatus })
  : createLocalStore();

let me = '';
let color = localStorage.getItem('hello:color') || 'yellow';
let notes = [];
let busy = false;            // true while dragging or editing, so live updates wait
let pendingRender = false;
let ready = false;          // true once the first batch of notes is drawn
const seen = new Set();      // note ids already on screen (new ones get a little pop)

// ---------- Who am I? ----------
// Normally the personal link fills these in. Without it (a plain link, or the
// link got lost), a welcome card asks for whatever is missing.
function setupName() {
  me = localStorage.getItem('hello:name') || '';
  const needName = !me;
  const needBoard = shared && !boardKey;
  if (!needName && !needBoard) return;

  const who = document.getElementById('who');
  const nameInput = document.getElementById('who-name');
  const boardInput = document.getElementById('who-board');
  const error = document.getElementById('who-error');
  const go = document.getElementById('who-go');
  document.getElementById('who-name-row').hidden = !needName;
  document.getElementById('who-board-row').hidden = !needBoard;
  who.hidden = false;
  (needName ? nameInput : boardInput).focus();

  const showError = (msg) => { error.textContent = msg; error.hidden = !msg; };

  document.getElementById('who-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const name = nameInput.value.trim().slice(0, 20);
    const phrase = boardInput.value.trim();
    if (needName && !name) return showError('Add your name so everyone knows who wrote what.');
    if (needBoard) {
      if (!phrase) return showError('Add your family phrase to open the board.');
      go.disabled = true;
      go.textContent = 'Checking…';
      const ok = await checkPhrase(phrase);
      go.disabled = false;
      go.textContent = 'Open the board';
      if (ok === false) return showError("That phrase doesn't match. Check the spelling and capital letters.");
      if (ok === null) return showError("Can't reach the board right now. Check your internet and try again.");
      localStorage.setItem('hello:board', phrase);
    }
    if (needName) localStorage.setItem('hello:name', name);
    location.reload();   // start fresh with the saved name and phrase
  });
}

// Ask the database whether a family phrase is on the allowed list.
// true / false, or null if we couldn't ask.
async function checkPhrase(phrase) {
  try {
    const db = self.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      global: { headers: { 'x-board-key': phrase } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await db.rpc('board_is_allowed');
    if (error) {
      // An older database without the checker: let them in and trust the phrase.
      if (error.code === 'PGRST202' || error.code === '42883') return true;
      return null;
    }
    return data === true;
  } catch {
    return null;
  }
}

// ---------- Color picker ----------
function setupSwatches() {
  for (const [name, hex] of Object.entries(COLORS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.background = hex;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', name);
    b.addEventListener('click', () => {
      // In a very narrow window only the chosen dot shows; tapping it cycles.
      const names = Object.keys(COLORS);
      const cycle = name === color && matchMedia('(max-width: 420px)').matches;
      pickColor(cycle ? names[(names.indexOf(color) + 1) % names.length] : name);
    });
    swatches.append(b);
  }
  pickColor(color);
}

function pickColor(name) {
  color = COLORS[name] ? name : 'yellow';
  localStorage.setItem('hello:color', color);
  textBox.style.setProperty('--paper', COLORS[color]);
  for (const b of swatches.children) {
    b.setAttribute('aria-checked', String(b.getAttribute('aria-label') === color));
  }
}

// ---------- Writing a note ----------
composer.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = textBox.value.trim();
  if (!text || !me) return;
  const now = Date.now();
  await store.add({
    id: crypto.randomUUID(),
    author: me,
    text,
    color,
    x: 4 + Math.random() * 70,   // percent of the board
    y: 4 + Math.random() * 60,
    createdAt: now,
    updatedAt: now,
  });
  textBox.value = '';
  textBox.focus();
});

textBox.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    composer.requestSubmit();
  }
});

// ---------- Drawing the board ----------
const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function timeAgo(t) {
  const s = Math.round((t - Date.now()) / 1000);
  if (s > -60) return 'just now';
  const m = Math.round(s / 60);
  if (m > -60) return ago.format(m, 'minute');
  const h = Math.round(m / 60);
  if (h > -24) return ago.format(h, 'hour');
  const d = Math.round(h / 24);
  if (d > -7) return ago.format(d, 'day');
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// A steady little tilt per note, so notes don't wobble on every redraw.
function tiltFor(id) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return ((Math.abs(h) % 70) / 10 - 3.5).toFixed(1);
}

function render() {
  if (busy) { pendingRender = true; return; }
  pendingRender = false;

  board.querySelectorAll('.note').forEach((n) => n.remove());
  emptyMsg.hidden = notes.length > 0;

  // Most recently touched notes sit on top.
  const ordered = [...notes].sort((a, b) => a.updatedAt - b.updatedAt);
  for (const note of ordered) board.append(noteElement(note));
}

function noteElement(note) {
  const mine = note.author === me;
  const el = document.createElement('article');
  el.className = 'note';
  if (ready && !seen.has(note.id)) el.classList.add('fresh');
  seen.add(note.id);
  el.dataset.id = note.id;
  el.style.setProperty('--paper', COLORS[note.color] || COLORS.yellow);
  el.style.setProperty('--tilt', `${tiltFor(note.id)}deg`);
  el.style.left = `min(${note.x}%, calc(100% - 10em))`;    // keep notes on the board
  el.style.top = `min(${note.y}%, calc(100% - 7.5em))`;

  const text = document.createElement('p');
  text.className = 'note-text';
  text.textContent = note.text;
  if (mine) {
    text.contentEditable = 'true';
    text.spellcheck = false;
    text.title = 'Click to edit';
    text.addEventListener('focus', () => { busy = true; });
    text.addEventListener('blur', () => finishEdit(note, text));
    text.addEventListener('keydown', (e) => { if (e.key === 'Escape') text.blur(); });
  }

  const meta = document.createElement('div');
  meta.className = 'note-meta';
  const who = document.createElement('b');
  who.textContent = note.author;
  meta.append(who, ` · ${timeAgo(note.createdAt)}`);

  el.append(text, meta);

  if (mine) {
    const del = document.createElement('button');
    del.className = 'note-delete';
    del.type = 'button';
    del.textContent = '×';
    del.setAttribute('aria-label', 'Take this note down');
    del.addEventListener('click', () => store.remove(note.id));
    el.append(del);
  }

  el.addEventListener('pointerdown', (e) => startDrag(e, el, note, text));
  return el;
}

async function finishEdit(note, textEl) {
  const text = textEl.innerText.trim().slice(0, 280);
  busy = false;
  if (text && text !== note.text) await store.update(note.id, { text });
  else if (pendingRender || !text) render();
}

// ---------- Moving notes around ----------
function startDrag(e, el, note, textEl) {
  if (e.button !== 0 || e.target.closest('.note-delete')) return;
  if (document.activeElement === textEl) return;   // let them edit in peace
  e.preventDefault();

  const startX = e.clientX;
  const startY = e.clientY;
  const startLeft = el.offsetLeft;
  const startTop = el.offsetTop;
  let moved = false;

  const onMove = (ev) => {
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    if (!moved) {
      moved = true;
      busy = true;
      el.classList.add('dragging');
      board.append(el);   // bring to front
    }
    const maxX = board.clientWidth - el.offsetWidth;
    const maxY = board.clientHeight - el.offsetHeight;
    el.style.left = `${Math.max(0, Math.min(maxX, startLeft + dx))}px`;
    el.style.top = `${Math.max(0, Math.min(maxY, startTop + dy))}px`;
  };

  const onUp = async () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);

    if (!moved) {
      // A plain click on your own note's text means "edit it".
      if (textEl.isContentEditable && e.target === textEl) placeCaretAtEnd(textEl);
      return;
    }
    el.classList.remove('dragging');
    busy = false;
    await store.update(note.id, {
      x: (el.offsetLeft / board.clientWidth) * 100,
      y: (el.offsetTop / board.clientHeight) * 100,
    });
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

function placeCaretAtEnd(el) {
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

// ---------- Start up ----------
setupName();
setupSwatches();
store.subscribe((next) => { notes = next; render(); });
notes = await store.list();
notes.forEach((n) => seen.add(n.id));
render();
ready = true;
setInterval(() => render(), 60_000);   // keep "5 minutes ago" honest

// Belt and braces: whenever the board comes back into view, re-read the notes.
async function refresh() { notes = await store.list(); render(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.addEventListener('focus', refresh);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

// ---------- "Install me" banner ----------
// Chrome tells us when the board can be installed; we show a friendly,
// obvious button instead of relying on the little icon in the address bar.
const installBar = document.getElementById('install');
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if (localStorage.getItem('hello:install-dismissed')) return;
  document.getElementById('install-text').textContent =
    me ? `Hi ${me}! Keep Hello Board on your desktop?` : 'Keep Hello Board on your desktop?';
  installBar.hidden = false;
});
document.getElementById('install-yes').addEventListener('click', async () => {
  installBar.hidden = true;
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
});
document.getElementById('install-no').addEventListener('click', () => {
  installBar.hidden = true;
  localStorage.setItem('hello:install-dismissed', '1');
});
addEventListener('appinstalled', () => { installBar.hidden = true; });
