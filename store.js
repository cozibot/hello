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
  const channel = 'BroadcastChannel' in self ? new BroadcastChannel('hello-notes') : null;

  const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; }
    catch { return []; }
  };
  const emit = () => {
    const notes = read();
    listeners.forEach((fn) => fn(notes));
  };
  const write = (notes) => {
    localStorage.setItem(KEY, JSON.stringify(notes));
    emit();
    channel?.postMessage('changed');   // tell the other windows
  };

  channel?.addEventListener('message', emit);

  return {
    async list() { return read(); },
    async add(note) { write([...read(), note]); },
    async update(id, patch) {
      write(read().map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)));
    },
    async remove(id) { write(read().filter((n) => n.id !== id)); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
