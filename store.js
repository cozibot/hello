// Where notes live.
//
// Every store has the same small shape, so the board never cares where the
// notes are kept:
//   list()             -> Promise<Note[]>
//   add(note)          -> Promise
//   update(id, patch)  -> Promise
//   remove(id)         -> Promise
//   react(id, emoji, author) -> Promise   toggles that person's emoji on a note
//   subscribe(fn)      -> unsubscribe()   fn(notes) runs whenever notes change
//   push               -> null, or { publicKey(), save(sub, author), forget(endpoint) }
//                         for notifications (shared board only)
//
// createLocalStore keeps notes in this browser only (handy for trying things out).
// createSupabaseStore keeps them online so the whole family shares one board.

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
    push: null,   // notifications need the shared board
    async list() { lastRaw = raw(); return read(); },
    async add(note) { write([...read(), note]); },
    async update(id, patch) {
      write(read().map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)));
    },
    async remove(id) { write(read().filter((n) => n.id !== id)); },
    async react(id, emoji, author) {
      write(read().map((n) => (n.id === id ? { ...n, reactions: toggleReaction(n.reactions, emoji, author) } : n)));
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

// Add this person's emoji, or take it back off if it's already there.
function toggleReaction(reactions = [], emoji, author) {
  const had = reactions.some((r) => r.emoji === emoji && r.author === author);
  return had
    ? reactions.filter((r) => !(r.emoji === emoji && r.author === author))
    : [...reactions, { emoji, author }];
}

// ---------------------------------------------------------------------------
// The shared family board, kept in Supabase.
//
// Every request carries the family key in an "x-board-key" header; the
// database rules (supabase/schema.sql) only show notes with that key.
// When anyone changes something, their app sends a tiny "changed" ping on a
// realtime channel named after the key, and every other open board re-reads
// the notes. A slow background check and a re-read on focus catch anything
// a ping misses (sleepy laptops, flaky wifi).

const COLUMNS = 'id, author, text, color, x, y, created_at, updated_at, reactions(author, emoji, created_at)';

export function createSupabaseStore({ url, key, board, onStatus = () => {} }) {
  const db = self.supabase.createClient(url, key, {
    global: { headers: { 'x-board-key': board } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const listeners = new Set();
  let notes = [];
  const emit = () => listeners.forEach((fn) => fn(notes));

  const fromRow = (r) => ({
    id: r.id,
    author: r.author,
    text: r.text,
    color: r.color,
    x: r.x,
    y: r.y,
    createdAt: Date.parse(r.created_at),
    updatedAt: Date.parse(r.updated_at),
    reactions: (r.reactions || [])
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(({ author, emoji }) => ({ author, emoji })),
  });

  async function fetchAll() {
    const { data, error } = await db.from('notes').select(COLUMNS).order('updated_at');
    if (error) throw error;
    notes = data.map(fromRow);
    onStatus('');
  }

  let refreshing = null;
  function refresh() {
    // Collapse bursts of pings into one read.
    refreshing ??= fetchAll()
      .then(emit)
      .catch((err) => { console.warn('Hello Board: could not load notes', err); onStatus('offline'); })
      .finally(() => { refreshing = null; });
    return refreshing;
  }

  const channel = db
    .channel(`board-${board}`)
    .on('broadcast', { event: 'changed' }, () => refresh())
    .subscribe((state) => { if (state === 'SUBSCRIBED') refresh(); });

  const announce = () =>
    channel.send({ type: 'broadcast', event: 'changed', payload: {} }).catch(() => {});

  // Show the change right away, save it, then tell everyone else.
  async function save(localChange, request) {
    notes = localChange(notes);
    emit();
    const { error } = await request;
    if (error) {
      console.warn('Hello Board: could not save', error);
      onStatus('unsaved');
      await refresh();   // put the board back the way the server has it
      return false;
    }
    onStatus('');
    announce();
    return true;
  }

  setInterval(refresh, 30_000);
  addEventListener('online', () => refresh());

  return {
    async list() {
      try { await fetchAll(); } catch (err) { console.warn(err); onStatus('offline'); }
      return notes;
    },
    refresh,
    async add(note) {
      const saved = await save(
        (ns) => [...ns, note],
        db.from('notes').insert({
          id: note.id, board, author: note.author, text: note.text,
          color: note.color, x: note.x, y: note.y,
        }),
      );
      // Ping everyone else's phones. If notifications aren't set up yet, this quietly does nothing.
      if (saved) db.functions.invoke('notify', { body: { note_id: note.id } }).catch(() => {});
    },
    push: {
      async publicKey() {
        const { data, error } = await db.functions.invoke('notify', { method: 'GET' });
        return error ? '' : data?.publicKey || '';
      },
      async save(sub, author) {
        const { endpoint, keys } = sub.toJSON();
        const { data, error } = await db.rpc('save_push', {
          p_endpoint: endpoint, p_author: author, p_p256dh: keys.p256dh, p_auth: keys.auth,
        });
        if (error) console.warn('Hello Board: could not save notification sign-up', error);
        return !error && data === true;
      },
      async forget(endpoint) {
        await db.rpc('forget_push', { p_endpoint: endpoint });
      },
    },
    update(id, patch) {
      return save(
        (ns) => ns.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)),
        db.from('notes').update(patch).eq('id', id),
      );
    },
    remove(id) {
      return save((ns) => ns.filter((n) => n.id !== id), db.from('notes').delete().eq('id', id));
    },
    react(id, emoji, author) {
      const note = notes.find((n) => n.id === id);
      if (!note) return Promise.resolve();
      const had = (note.reactions || []).some((r) => r.emoji === emoji && r.author === author);
      const match = { note_id: id, author, emoji };
      return save(
        (ns) => ns.map((n) => (n.id === id ? { ...n, reactions: toggleReaction(n.reactions, emoji, author) } : n)),
        had
          ? db.from('reactions').delete().match(match)
          : db.from('reactions').insert({ ...match, board }),
      );
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
