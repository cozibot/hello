# Hello Board

A little family corkboard: everyone leaves sticky notes, and they stay put, like notes on a fridge.

This is **step 1**. The board works, but notes are saved only on this computer for now.
Open it in two windows to watch them sync. Step 2 swaps in a shared online database,
so Mom, Dad and you all see the same board.

## Run it

It's plain HTML, CSS and JavaScript, with no build step. Browsers won't run it straight from
the file, so serve the folder from this directory with either of these:

```
npx serve -l 5173
```
or
```
python -m http.server 5173
```

Then open <http://localhost:5173/?name=Tristan>.

## Try it out

- **Write a note:** type at the bottom, pick a color, then press Enter or click **Stick it**. Shift+Enter adds a new line.
- **Move notes:** drag them anywhere. Whatever you touched last sits on top.
- **Edit or remove your own notes:** click the text to edit it, and use × to take a note down. Other people's notes are read-only for you.
- **See live sync:** open a second window and drop a note in one. It appears in the other.
- **Pretend to be someone else:** open `?name=Mom` in another window. *(Locally, every window
  shares one saved name, so whichever link you opened last wins. On the real board, each person
  has their own computer.)*

## Personal links

Each person's link carries their name, like `…/?name=Mom`. The app remembers it after the first visit,
so the installed app knows who's writing without a login. With no name, it asks once.

## Install it like an app

In Chrome, open the board, then go to **⋮ menu → Cast, save and share → Install page as app**.
To have it open at sign-in, go to `chrome://apps`, right-click Hello Board, and choose **Start app when you sign in**.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page layout |
| `style.css` | Corkboard and sticky-note look |
| `app.js` | Notes, dragging, editing, names, colors |
| `store.js` | Where notes are saved (the only file step 2 changes) |
| `manifest.webmanifest`, `sw.js`, `icons/` | Make it installable and let it open offline |

## Next steps

1. ~~Corkboard you can play with~~
2. Shared Supabase board with live sync and a per-family key
3. Free hosting (GitHub Pages or Netlify) and personal install links
4. Fun extras: chime on new notes, reactions, doodles, a gentle "it's been a while" nudge
