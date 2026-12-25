# Hello Board

A little family corkboard: everyone leaves sticky notes, and they stay put, like notes on a fridge.

The board works in two modes:
- **Local** (when `config.js` is empty): notes are saved in this browser only. Good for tinkering.
- **Shared** (when `config.js` has your Supabase details): the whole family shares one board online, and it updates live.

## Run it

It's plain HTML, CSS and JavaScript, with no build step. Open PowerShell in this folder and start a small local server with either command:

```powershell
py -m http.server 5173        # Python
npx serve -l 5173             # Node.js
```

Missing both? Install Node with `winget install OpenJS.NodeJS.LTS`, then close and reopen PowerShell.

Then open your personal link (see below), for example:
`http://localhost:5173/?name=Tristan&board=<family key>`

After you change files, press **Ctrl+Shift+R** in the board (or **Ctrl+R** twice) to load the new version.

## Turn on the shared board (one-time setup)

1. **Create the project.** Sign up at [supabase.com](https://supabase.com) (the free plan is plenty) and create a new project from the [dashboard](https://supabase.com/dashboard). Any name, any region near you, and save the database password somewhere safe.
2. **Create the notes table.** In the project, open **SQL Editor**, paste in all of `supabase/schema.sql`, and click **Run**. (The name you give the saved query doesn't matter.)
   - **Check it worked:** open **Table Editor**. You should see a `notes` table, with a **4 RLS policies** button above it. If you see a red "RLS disabled" warning instead, run the script again.
   - The Table Editor views data as the `postgres` admin, so it shows *every* note. The family-key rules only apply to the app.
3. **Copy the two values into `config.js`:**
   - `SUPABASE_URL`: your Project URL, like `https://abcdefghijkl.supabase.co`
   - `SUPABASE_KEY`: the **publishable** key (`sb_publishable_…`), or the legacy `anon` key

   Both are in **Project Settings → API Keys** (the URL is also on the project home page). Never use the `secret` or `service_role` key here.
4. **Pick a family key.** This is a long random password that everyone's link carries. It must be at least 20 characters. To make one, run this in PowerShell:
   ```powershell
   [guid]::NewGuid().ToString('N')
   ```
   Keep the key out of this repo, and share it only inside family links.
5. **Add the key to the allowed list.** In **SQL Editor**, run:
   ```sql
   insert into boards (key) values ('your-family-phrase');
   ```
   Only phrases on this list work, so strangers can't make up their own and use your database.
   To retire an old phrase: `delete from boards where key = 'old-phrase';`
6. **Open your own personal link** (see below). Leave a note, then open someone else's link in an Incognito window to see it arrive.

## Personal links

```
<board address>/?name=Mom&board=<family key>
```

The board lives at **<https://cozibot.github.io/hello/>** (GitHub Pages, which updates on every push to `main`).
When testing on your own computer, use `http://localhost:5173` instead.

Or just send the plain address, <https://cozibot.github.io/hello/>. A welcome card asks for their name
and the family phrase, and checks the phrase before saving it. (The check needs the latest `schema.sql`.)

The app saves the name and key on the first visit, then tidies them out of the address bar.
After that, the installed app knows who's writing and which board to show, with no login.
Anyone with the family key can read and write the board, so share links only with family.

## Install it like an app

In Chrome, open your personal link. A note pops up offering **Install**; click it. (Or use **⋮ menu → Cast, save and share → Install page as app**.)
To have it open at sign-in, go to `chrome://apps`, right-click Hello Board, and choose **Start app when you sign in**.

## On a phone

Open your personal link in the phone's browser. Phones get their own tall board: the oldest notes sit at the top, scattered down the page, and the newest are at the bottom. The board opens at the newest notes, and you scroll up for older ones. Notes stay where they are on the computers; a phone never rearranges them.

- **Android (Chrome):** a note pops up offering **Install**. Tap it to add Hello Board to the home screen.
- **iPhone or iPad (Safari):** tap **Share**, then **Add to Home Screen**. The home-screen app doesn't share Safari's memory, so the first time it opens it asks for your name and family phrase.

On a phone, a tap on your own note edits it, × takes it down, and ☺ adds a reaction. Dragging notes is for the computers.

## Notifications (one-time setup)

When someone leaves a note, everyone else gets a notification that says **New note from Mom** (or whoever wrote it), even with the board closed. This works on iPhones and iPads (iOS 16.4 or newer, from the home-screen app), Android phones, and Chrome or Edge on computers.

Setting it up takes about ten minutes in the Supabase dashboard:

1. **Update the database.** In **SQL Editor**, paste in all of `supabase/schema.sql` again and click **Run**. It adds a table of who wants notifications.
2. **Make a pair of notification keys.** In PowerShell, run:
   ```powershell
   npx web-push generate-vapid-keys
   ```
   It prints a **Public Key** and a **Private Key**. Keep the private one out of this repo.
3. **Save them in Supabase.** Go to **Edge Functions → Secrets** and add three secrets:
   - `VAPID_PUBLIC_KEY`: the public key
   - `VAPID_PRIVATE_KEY`: the private key
   - `VAPID_SUBJECT`: `mailto:` followed by your email address, like `mailto:you@example.com`
4. **Add the function that sends them.** Go to **Edge Functions → Deploy a new function → Via Editor**. Name it `notify`, replace the sample code with all of `supabase/functions/notify/index.ts`, and click **Deploy**.
5. **Let the board call it.** On the `notify` function's **Details** page, turn **off** "Verify JWT" (sometimes labeled "Enforce JWT verification") and save. The board's publishable key isn't the kind of key that setting expects. The function does its own checks: it only announces a real note from the last few minutes, and only once.

**Turning it on, on each device:** open the board and look for a little red dot on the 🔔 bell. Tap it, then tap **Allow**.
- **iPhone/iPad:** this only works in the home-screen app. Add the board to the Home Screen first (see above), open it from there, then tap the bell.
- The bell is one switch: 🔔 means sounds and notifications are on, 🔕 means both are off.
- No dot on the bell means notifications aren't possible there yet (setup not finished, an older iPhone, or Safari instead of the home-screen app), or they were blocked. To unblock, allow notifications for Hello Board in the phone's or browser's settings.

## Using it

- **Write a note:** type at the bottom, pick a color, then press Enter or click **Stick it**. Shift+Enter adds a new line.
- **Move notes:** drag them anywhere. Whatever you touched last sits on top.
- **Edit or remove your own notes:** click the text to edit it, and use × to take a note down.
- **Small windows:** notes shrink to fit. Hover over one to lift it up for reading.
- **React:** hover over a note and click ☺ to stick an emoji on it. Click an emoji sticker to add yours or take it back. Hover over a sticker to see who reacted.
- **Soft ping:** a gentle chime plays when someone else posts (and a quieter tick when someone reacts to your note). While the board is in the background, the taskbar icon shows a count. The 🔔 next to the colors mutes it.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | Page layout and the corkboard look |
| `app.js` | Notes, dragging, editing, names, colors, personal links |
| `store.js` | Where notes are saved: local, or shared via Supabase |
| `config.js` | Your Supabase URL and publishable key |
| `supabase/schema.sql` | Notes, reactions, allowed boards, notification sign-ups, and the family-phrase security rules |
| `supabase/functions/notify/index.ts` | Sends "New note from …" notifications (an Edge Function you paste into Supabase) |
| `vendor/supabase.js` | Supabase's browser library (v2.120.1), kept here so there's no CDN to depend on |
| `manifest.webmanifest`, `sw.js`, `icons/` | Make it installable, let it open offline, and show notifications |

## Troubleshooting

- **"Can't reach the board"** means the internet or Supabase is down. The board retries on its own.
- **Notes from others take up to 30 seconds to appear**, instead of popping in right away. Check that Realtime is on: Supabase → **Realtime → Settings** should allow public channels.
- **The board is empty for everyone, or says "That didn't save"** after you update `schema.sql`. Make sure your phrase is in the `boards` table (step 5 above).
- **The taskbar shows a plain letter instead of the icon.** Unpin it, restart Windows Explorer (Task Manager → Windows Explorer → Restart), then pin it again from the running app.
- **Free Supabase projects pause after a week with no activity.** The `Keep Supabase awake` workflow (`.github/workflows/keepalive.yml`) pings the database every 3 days so this shouldn't happen. You can check it under the repo's **Actions** tab, and run it by hand with **Run workflow**. If the project does pause anyway, press **Restore** in the Supabase dashboard.

## Next steps

1. ~~Corkboard you can play with~~
2. ~~Shared Supabase board with live sync and a family key~~
3. ~~Free hosting (GitHub Pages) and personal install links for Mom and Dad~~
4. Fun extras: ~~a chime on new notes~~, ~~reactions~~, doodles, a gentle "it's been a while" nudge
