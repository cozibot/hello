// Where notes live.
//
// Every store has the same small shape, so the board never cares where the
// notes are kept:
//   list()             -> Promise<Note[]>
//   add(note)          -> Promise
//   update(id, patch)  -> Promise
//   remove(id)         -> Promise
//   subscribe(fn)      -> unsubscribe()   fn(notes) runs whenever notes change
//
// Step 1 uses this local store: notes are kept in the browser, and every open
// window of the board on this computer stays in sync. Step 2 adds a Supabase
// store with the same shape so the whole family shares one board.

const KEY = 'hello:notes';

export function createLocalStore() {
  const listeners = new Set();
  let lastRaw = null;   // what we last told the board about

  const raw = () => localStorage.getItem(KEY) || '[]';
  const parse = (text) => {
    try { return JSON.parse(text) || []; }
    catch { return []; }
  };
  const read = () => parse(raw());

  // Redraw only when the saved notes really changed, however we heard about it.
  const check = () => {
    const now = raw();
    if (now === lastRaw) return;
    lastRaw = now;
    const notes = parse(now);
    listeners.forEach((fn) => fn(notes));
  };

  const channel = 'BroadcastChannel' in self ? new BroadcastChannel('hello-notes') : null;
  const write = (notes) => {
    localStorage.setItem(KEY, JSON.stringify(notes));
    check();
    channel?.postMessage('changed');
  };

  // Three ways to hear that another window changed something. Browsers can be
  // moody about any one of them (sleeping tabs, installed-app windows), so the
  // quick ones do the work and a gentle once-a-second look catches the rest.
  channel?.addEventListener('message', check);
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) check(); });
  setInterval(check, 1000);

  return {
    async list() { lastRaw = raw(); return read(); },
    async add(note) { write([...read(), note]); },
    async update(id, patch) {
      write(read().map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)));
    },
    async remove(id) { write(read().filter((n) => n.id !== id)); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
