import { createLocalStore, createSupabaseStore } from './store.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const COLORS = {
  yellow: '#fff59d',
  pink: '#f8bbd0',
  blue: '#b3e5fc',
  green: '#c5e1a5',
  lavender: '#d1c4e9',
};

const EMOJIS = ['❤️', '😂', '😮', '😢', '👍', '🎉'];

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
  jumpToNewest = true;   // after posting, show the note you just wrote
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

  // On a phone, remember where the reader was before the redraw.
  const scrolled = board.scrollTop;
  const nearBottom = board.scrollHeight - board.clientHeight - scrolled < 120;

  board.querySelectorAll('.note, .phone-end').forEach((n) => n.remove());
  emptyMsg.hidden = notes.length > 0;

  if (phone.matches) {
    layoutPhone();
    // Open at the newest notes, and follow new ones in if the reader is already down there.
    // Someone scrolled up reading old notes stays where they are.
    board.scrollTop = phoneOpened && !nearBottom && !jumpToNewest ? scrolled : board.scrollHeight;
    phoneOpened = true;
    jumpToNewest = false;
    return;
  }

  // Most recently touched notes sit on top.
  const ordered = [...notes].sort((a, b) => a.updatedAt - b.updatedAt);
  for (const note of ordered) board.append(noteElement(note));
}

// ---------- Phones: a tall fridge door ----------
// A phone is too narrow for the shared corkboard, so it gets its own tall
// board: oldest notes at the top, scattered down two loose columns, and the
// newest at the bottom, where the board opens. Positions are worked out on the phone, so the
// desktop arrangement everyone shares is never touched.
const phone = matchMedia('(max-width: 600px) and (hover: none)');
let phoneOpened = false;    // false until the first phone layout, which opens at the bottom
let jumpToNewest = false;   // true right after you post, so your note scrolls into view
phone.addEventListener('change', () => {
  document.body.classList.toggle('phone', phone.matches);
  render();
});
document.body.classList.toggle('phone', phone.matches);
let turned = 0;
addEventListener('resize', () => {   // turning the phone sideways changes the width
  if (!phone.matches) return;
  clearTimeout(turned);
  turned = setTimeout(render, 150);
});

// A steady 0–1 number per note, so the mess stays the same on every redraw.
function wobble(id, salt) {
  let h = salt;
  for (const c of id) h = (h * 33 + c.charCodeAt(0)) | 0;
  return (Math.abs(h) % 1000) / 1000;
}

function layoutPhone() {
  const oldest = [...notes].sort((a, b) => a.createdAt - b.createdAt);
  const els = oldest.map((note) => noteElement(note));
  board.append(...els);   // newer notes painted later, so they sit on top where they overlap

  const width = board.clientWidth;
  const gap = 14;
  const cols = [gap + 4, gap + 44];         // how far down each column has filled (staggered start)
  for (const [i, el] of els.entries()) {
    const id = oldest[i].id;
    const col = cols[0] <= cols[1] ? 0 : 1;
    const room = Math.max(0, width - 2 * el.offsetWidth - 3 * gap);   // spare width to scatter into
    const jitterX = (wobble(id, 7) - 0.5) * Math.max(room / 2, 20);
    const x = col === 0 ? gap + room / 4 + jitterX : width - el.offsetWidth - gap - room / 4 + jitterX;
    const y = cols[col] + wobble(id, 11) * 34 - 12;   // sometimes tucked a little under the note above
    el.style.left = `${Math.max(4, Math.min(width - el.offsetWidth - 4, x))}px`;
    el.style.top = `${y}px`;
    cols[col] = y + el.offsetHeight + gap + 10;   // a little extra room for the reaction stickers
  }

  // Something at the very bottom, so the board scrolls far enough to show the last note.
  const end = document.createElement('div');
  end.className = 'phone-end';
  end.style.top = `${Math.max(...cols)}px`;
  board.append(end);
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

  el.append(text, meta, reactionsElement(note, el));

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

// ---------- Reactions ----------
// Little emoji stickers along the bottom edge of a note. Tap one to add or
// take back your own; the ☺ button opens the full set.
function reactionsElement(note, noteEl) {
  const row = document.createElement('div');
  row.className = 'note-reactions';

  const byEmoji = new Map();
  for (const r of note.reactions || []) {
    if (!byEmoji.has(r.emoji)) byEmoji.set(r.emoji, []);
    byEmoji.get(r.emoji).push(r.author);
  }
  for (const [emoji, people] of byEmoji) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'reaction';
    chip.classList.toggle('mine', people.includes(me));
    chip.textContent = people.length > 1 ? `${emoji} ${people.length}` : emoji;
    chip.title = people.join(', ');
    chip.setAttribute('aria-label', `${emoji} from ${people.join(', ')}`);
    chip.addEventListener('click', () => react(note, emoji));
    row.append(chip);
  }

  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'note-react';
  add.textContent = '☺';
  add.title = 'React';
  add.setAttribute('aria-label', 'Add a reaction');
  add.addEventListener('click', () => openPicker(note, noteEl, row));
  row.append(add);
  return row;
}

function react(note, emoji) {
  if (!me) return;
  store.react(note.id, emoji, me);
}

function openPicker(note, noteEl, row) {
  if (row.querySelector('.picker')) return;
  busy = true;   // hold live redraws while the picker is open
  noteEl.classList.add('picking');

  const picker = document.createElement('div');
  picker.className = 'picker';
  for (const emoji of EMOJIS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = emoji;
    b.setAttribute('aria-label', `React with ${emoji}`);
    b.addEventListener('click', () => { close(); react(note, emoji); });
    picker.append(b);
  }
  row.append(picker);

  const outside = (e) => { if (!picker.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    picker.remove();
    noteEl.classList.remove('picking');
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey);
    busy = false;
    if (pendingRender) render();
  }
  setTimeout(() => {
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey);
  });
}

// ---------- A soft ping when family posts ----------
// A gentle two-note chime for a new note from someone else, a single soft
// tick when someone reacts to one of yours. Plus a count on the taskbar icon
// and tab title while the board isn't in front. The bell button mutes it.
const bell = document.getElementById('bell');
let muted = localStorage.getItem('hello:muted') === '1';
let audio = null;
let unread = 0;

// The bell also looks after notifications ("New note from Mom" on a phone or
// computer, even with the board closed). Where they're possible but not on yet,
// the bell wears a little dot, and the first tap asks to turn them on.
// After that the bell is one switch: on means sounds and notifications, off means neither.
let pushKey = '';            // the board's public notification key, fetched at start
let pushOn = false;          // this device is signed up for notifications

function pushPossible() {
  return Boolean(pushKey && store.push && 'PushManager' in self && 'Notification' in self
    && Notification.permission !== 'denied');
}

function showBell() {
  const nudge = !muted && pushPossible() && !pushOn;
  bell.textContent = muted ? '🔕' : '🔔';
  bell.title = muted ? 'Sounds and notifications off'
    : nudge ? 'Tap to get notifications for new notes'
    : pushOn ? 'Sounds and notifications on' : 'Sounds on';
  bell.setAttribute('aria-pressed', String(!muted));
  bell.setAttribute('aria-label', bell.title);
  bell.classList.toggle('nudge', nudge);
}

bell.addEventListener('click', async () => {
  if (!muted && pushPossible() && !pushOn) {
    // Ask right away: iPhones only allow the question straight after a tap.
    const answer = await Notification.requestPermission();
    if (answer === 'granted') await startPush();
    showBell();
    return;
  }
  muted = !muted;
  localStorage.setItem('hello:muted', muted ? '1' : '0');
  if (muted) await stopPush();
  else {
    chime('note');
    if (pushPossible() && Notification.permission === 'granted') await startPush();
  }
  showBell();
});
showBell();

function keyBytes(base64url) {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function startPush() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription()
      ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) });
    pushOn = await store.push.save(sub, me);
  } catch (err) {
    console.warn('Hello Board: notifications could not start', err);
    pushOn = false;
  }
}

async function stopPush() {
  pushOn = false;
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (!sub) return;
    await store.push.forget(sub.endpoint);
    await sub.unsubscribe();
  } catch { /* already off */ }
}

// At start: learn the key, and if this device already said yes, refresh its
// sign-up (it carries the name, and phones sometimes swap their address).
async function setupPush() {
  if (!store.push || !('PushManager' in self) || !('serviceWorker' in navigator)) return;
  pushKey = await store.push.publicKey().catch(() => '');
  if (pushKey && !muted && Notification.permission === 'granted' && me) await startPush();
  showBell();
}

// Browsers only allow sound after the first click or keypress.
const unlockAudio = () => {
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
};
addEventListener('pointerdown', unlockAudio, { once: true });
addEventListener('keydown', unlockAudio, { once: true });

function chime(kind) {
  if (muted) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const now = audio.currentTime;
    const tones = kind === 'note' ? [[784, 0], [1047, 0.14]] : [[1319, 0]];   // G5 → C6, or a soft E6
    const peak = kind === 'note' ? 0.12 : 0.06;
    for (const [freq, at] of tones) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(peak, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.9);
      osc.connect(gain).connect(audio.destination);
      osc.start(now + at);
      osc.stop(now + at + 1);
    }
  } catch { /* no sound available; that's okay */ }
}

function noticeNews(before, after) {
  if (!ready || !me) return;
  const old = new Map(before.map((n) => [n.id, n]));
  const othersOn = (n) => (n?.reactions || []).filter((r) => r.author !== me).length;

  const newNotes = after.filter((n) => !old.has(n.id) && n.author !== me).length;
  const newReactions = after
    .filter((n) => n.author === me)
    .reduce((sum, n) => sum + Math.max(0, othersOn(n) - othersOn(old.get(n.id))), 0);

  if (!newNotes && !newReactions) return;
  chime(newNotes ? 'note' : 'reaction');
  if (document.hidden || !document.hasFocus()) {
    unread += newNotes + newReactions;
    showUnread();
  }
}

function showUnread() {
  document.title = unread ? `(${unread}) Hello Board` : 'Hello Board';
  if (!('setAppBadge' in navigator)) return;
  (unread ? navigator.setAppBadge(unread) : navigator.clearAppBadge()).catch(() => {});
}
const clearUnread = () => { if (unread) { unread = 0; showUnread(); } };
addEventListener('focus', clearUnread);
document.addEventListener('visibilitychange', () => { if (!document.hidden && document.hasFocus()) clearUnread(); });

async function finishEdit(note, textEl) {
  const text = textEl.innerText.trim().slice(0, 280);
  busy = false;
  if (text && text !== note.text) await store.update(note.id, { text });
  else if (pendingRender || !text) render();
}

// ---------- Moving notes around ----------
function startDrag(e, el, note, textEl) {
  if (phone.matches) return;   // on a phone a swipe scrolls the board, and a tap edits as usual
  if (e.button !== 0 || e.target.closest('.note-delete, .note-reactions')) return;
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
store.subscribe((next) => { noticeNews(notes, next); notes = next; render(); });
notes = await store.list();
notes.forEach((n) => seen.add(n.id));
render();
ready = true;
setInterval(() => render(), 60_000);   // keep "5 minutes ago" honest

// Belt and braces: whenever the board comes back into view, re-read the notes.
async function refresh() { const next = await store.list(); noticeNews(notes, next); notes = next; render(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.addEventListener('focus', refresh);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
setupPush();

// ---------- "Install me" banner ----------
// Chrome tells us when the board can be installed; we show a friendly,
// obvious button instead of relying on the little icon in the address bar.
const installBar = document.getElementById('install');
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if (localStorage.getItem('hello:install-dismissed')) return;
  const where = phone.matches ? 'home screen' : 'desktop';
  document.getElementById('install-text').textContent =
    me ? `Hi ${me}! Keep Hello Board on your ${where}?` : `Keep Hello Board on your ${where}?`;
  installBar.hidden = false;
});

// iPhones and iPads never offer the install prompt above, so explain the two taps instead.
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (apple && !navigator.standalone && !localStorage.getItem('hello:install-dismissed')) {
  document.getElementById('install-text').textContent =
    'To keep Hello Board handy, tap Share, then "Add to Home Screen".';
  document.getElementById('install-yes').hidden = true;
  installBar.hidden = false;
}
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
