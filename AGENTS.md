# The Burrow — AI Agent Operating Manual (`AGENTS.md` / `CLAUDE.md`)

Welcome! When you open **Claude Code**, **OpenAI Codex**, **Cursor**, or **Antigravity** in this repository, this file is loaded automatically (`CLAUDE.md` is a symlink to `AGENTS.md`).

The Burrow is a local-first, self-hosted family command center and 1920×1080 kitchen wall dashboard built with **Bun + TypeScript**, **React + Vite**, and **SQLite (`bun:sqlite`)**. It runs on any computer, NAS, Docker host, VM, or Raspberry Pi and opens on any iPad, tablet, browser, or touchscreen monitor.

Follow the seven sections below whenever you customize this repository for a family, draw their house floorplan, swap integrations, or build new modules.

---

## 1. Architecture: Shared Content, Per-Person State

The one load-bearing idea across the entire database is: **shared household content, per-person interaction state.**

- **The Remembrall (`scriptorium`)**: `notes` and `cards` are shared (one row per memory verse, quote, or flashcard for the whole family), while `verse_state` and `review_state` are keyed by `(note_id, user_id)` / `(card_id, user_id)`. Every person carries an independent FSRS-6.0 spaced-repetition schedule over the same shared material.
- **Tasks & Household Coins (`tasks`)**: task definitions (`tasks_tasks`) and chore zones are shared across the household, while task completion marks (`tasks_events`) and the coin ledger (`tasks_koin`) are append-only per person. Coin rows are immutable (enforced by SQLite triggers); a child's balance is always `SUM(amount)` over their `tasks_koin` rows, never a mutable column.
- **The Owlery (`owlery`)**: `owlery_letters` and the kitchen wall's finger-drawn Note Board (`owlery_note_sheets`) are shared household surfaces with per-recipient mail delivery.
- **Groceries & Tonight's Dinner (`grocery`)**: shared shopping list items (`grocery_items`) plus one shared dinner line per house day (`grocery_dinners`).
- **The Calendar (`calendar`)**: shared household schedule (`calendar_events`) and durable countdowns (`calendar_countdowns`, `calendar_countdown_hidden`), with automatic 60-day birthday and holiday countdowns. **Weeks start on Monday** everywhere (phone month/week, wall month/week, the wall's day picker, the server's month grid and week route): use `shared/week.ts` (`mondayOf`, `weekColumn`, `WEEK_DAY_NAMES`) and never `getUTCDay()` as a column. Weekday-name lookups indexed by `getUTCDay()` (e.g. "Saturday 28 November") are fine. Admin weekly stats (`server/admin.ts`) are separate and unchanged. **The mirror holds this whole year and the next** (1 January this year to 31 December next year, house zone; `syncWindow` / `WINDOW_YEARS_AHEAD` in `server/modules/calendar/sync.ts`): every wall read is cut to it, and wall text always names the edges with their year (`keptDay`).
- **Pensieve & The Daily Burrow (`pensieve`)**: On-This-Day family photo memories, face rings (`pensieve_faces`), and the Harry Potter–style moving-photo front page (`The Daily Burrow`).
- **Music (`music`)**: shared household favorites (`music_hearts`) and per-person default speakers (`music_home_speakers`).
- **The Watch (`client/src/wall/watch/`)**: the Weasley-style "where is everyone" clock on the idle front page. It stores nothing: it is derived from the calendar mirror on every read (see § 7).

### Configurable Family Profile & Zero-Key Demo Mode

- **Personal Family Profile (`data/family.local.json`) vs. Demo Defaults (`data/family.json`)**: `data/family.json` ships the tracked demo family (`houseName`: `"The Burrow"`, `dailyTitle`: `"The Daily Burrow"`, `coinName`: `"Burrow Koin"`, and sample members). When customizing for a real family, **always write personal family rosters to `data/family.local.json`** (which is gitignored and preferred automatically by `server/seed.ts` so public GitHub forks never commit real children's names, birthdays, or PINs!). After writing `data/family.local.json`, run `bun run reset-family --yes` to checkpoint WAL frames, archive any existing `var/burrow.sqlite`, and reseed cleanly (avoiding append-only `tasks_koin` trigger conflicts).
- **In-Memory Demo Providers**: when `.env` credentials for Google Calendar, Immich, Home Assistant, or Music Assistant are unset, each module falls back independently to an in-memory demo provider so `/panel` and `/` work out of the box in 30 seconds.
- **Hard Rule for Demo Providers**: demo providers must **never** write fake events, photos, or smart-home states into durable SQLite tables. They compute and serve demo responses in memory only, so setting a live `.env` key switches that single integration to live data cleanly.

---

## 2. The module contract

A module in The Burrow is **one `BurrowModule` object** registered in `MODULES` inside `server/modules/index.ts`. That single registry entry automatically wires six surfaces:

1. **Schema migrations** (`migrations`)
2. **Authenticated portal API routes** (`/api/m/<id>/*`) and **Wall panel API routes** (`/api/panel/m/<id>/*`)
3. **Navigation entry** (`nav`)
4. **Home screen widget** (`widget`)
5. **1920×1080 Wall panel block** (`panel`)
6. **Durable Markdown/JSON export and restore** (`exportContent` and `restore`)

Deleting a module's entry from `MODULES` removes all six surfaces cleanly.

### Files a New Module Must Touch

When adding or removing a module, update this exact checklist:

| File | What to Update |
|---|---|
| `server/modules/<id>/index.ts` | Export the `BurrowModule` implementation (`id`, `title`, `nav`, `migrations`, `routes`, `panelApi`, `widget`, `panel`, `exportContent`, `restore`). |
| `server/modules/index.ts` | Import the module and add it to the `MODULES` array. |
| `server/auth.ts` | Add `'<id>:keeper'` to `KEEPER_SCOPES` (hand-written by design so registering a module never silently opens an admin-by-proxy lane). If the module is family-only or parents-only, add `'<id>'` to `FAMILY_ONLY_MODULES` or `PARENTS_ONLY_MODULES`. |
| `server/admin.ts` | Add a human-readable label for `'<id>:keeper'` in `scopeOptions`. |
| `client/src/nav.ts` | Add the module's `href` (`/<id>`) to its group in `NAV_GROUPS` and map its icon in `NAV_ICON`. |
| `client/src/api.ts`, `client/src/App.tsx`, `client/src/screens/Home.tsx`, `client/src/screens/Panel.tsx` | Add TypeScript response types, the route screen in `client/src/App.tsx`, the home widget card in `client/src/screens/Home.tsx`, and (if shown on the kitchen wall) the wall place in `client/src/screens/Panel.tsx` / `client/src/wall/contract.ts` (`WALL_BLOCK_PLACES`). |
| `server/restore-drill.ts` | If your module creates any intentionally transient or cache tables, list each one in `NOT_IN_THE_EXPORT` with a clear explanation. Every durable table **must** be exported in `module.exportContent()` and restored in `module.restore()`. |

### Server Handler Invariants

- **Audit Every Mutation**: every non-GET route handler that mutates state must call `audit(db, ...)` inside the handler body (`test/burrow.test.ts` sweeps handler sources to enforce this).
- **One Request Body Guard**: always read JSON, multipart, or binary request bodies through `ctx.body` / `readRequestBody` (`server/lib/request-body.ts`), never raw `req.json()`. It validates malformed Unicode before any SQLite write.
- **Magic-Byte Media Validation**: never trust a filename extension for uploaded files; verify media types via magic bytes.

---

## 3. The 1920×1080 No-Scroll Wall Geometry Contract

The kitchen wall (`/panel`) is a fixed **1920×1080** stage (`WALL_W = 1920`, `WALL_H = 1080` in `client/src/wall/contract.ts`). Whether displayed on a 27-inch wall monitor, a TV, or an iPad/tablet scaled to fit, its internal coordinate system is locked:

- **Zero Scrollbars Ever**: at `1920×1080`, `document.documentElement.scrollWidth` must equal `1920` and `scrollHeight` must equal `1080`. Content inside cards must budget its row counts (like `TODAY_BUDGET` in `client/src/wall/home/places.ts`) rather than overflowing the stage.
- **Fixed Card & Place Boxes (`client/src/wall/home/places.ts`)**: `WALL_CARDS` (`header`, `today`, `music`, `tasks`, `photo`, `verse`, `dock`) and `WALL_PLACES` (`weather`, `timer`, `note`, `dinner`, `countdown`, `koin`, `people`) define exact pixel bounding boxes so features never collide.
- **Arm's-Length Touch Ergonomics**:
  - Interactive touch targets on the wall must be at least **`64×64px`**.
  - Readable body text on wall cards must be at least **`20px`**.
- **LAN-Only Wall Security**:
  - Every `/api/panel` and `/api/panel/*` route returns **HTTP `404`** if the request carries untrusted reverse-proxy headers (`cf-connecting-ip`, `x-forwarded-for`, `x-real-ip`, `forwarded`, `true-client-ip`) unless `BURROW_TRUST_PROXY=1`.
  - Wall writes (such as Note pad saves, Timer starts, Burrow Koin reward requests, or wall calendar event adds) and full photo album reads require the client IP to match `BURROW_WALL_NETS` (which defaults to `127.0.0.1,::1` when unset).

---

## 4. The Mockup-First Workflow

Whenever a human asks for a new screen, a new wall card, or a visual layout redesign:

1. **Build a Standalone HTML Mockup First**: before editing React components in `client/src/`, create a self-contained HTML mockup file (for example in `var/mockup-draft.html`) that inline-imports or copies the CSS tokens from `design/tokens.css`.
2. **Include Realistic States**: render the screen at its real target dimensions (`1920×1080` for the kitchen wall, `390×844` for mobile phones, `1280×800` for desktop portal) including fullest-data and empty-data states.
3. **Get Human Approval Before Wiring React**: once the human confirms the layout, typography, and contrast in the HTML mockup, port the markup and styles into `client/src/` and verify with `bun run verify-custom`.

---

## 5. CSS & React Traps That Have Actually Bitten

Read these carefully before writing a single line of CSS or React in `client/src/`:

1. **Two Ink Scales (`--ink*` vs `--on-*`)**:
   - `--ink`, `--ink-2`, and `--ink-muted` are dark ink tokens for text painted **on a cream/parchment card** (`background: var(--paper)` or `var(--card)`).
   - `--on-ground` and `--on-ground-muted` are light cream/gold tokens for text painted **directly on the dark crimson/jewel ground**.
   - Which scale applies depends on **whether the element paints its own card background**, never where it sits in the component hierarchy. Mixing them up produces unreadable `1.2:1` contrast.
2. **Never Transition a `var()` Background Colour Across `[data-theme]`**:
   - Do **not** write `transition: background ...` or `transition: background-color ...` anywhere in client CSS. When `[data-theme]` or `[aria-pressed]` swaps a CSS custom property (`var(--paper)`), browsers can pin the computed value at the old colour permanently.
   - `grep -nE 'transition:[^;]*background'` over `client/src/` must return **0 matches** (enforced by `bun run verify-custom`).
3. **No Raw Hex Colours in Component CSS**:
   - Every colour in `client/src/**/*.css` must use a semantic token from `design/tokens.css` (`var(--ink)`, `var(--paper)`, `var(--gold)`, `var(--crimson)`, etc.).
4. **Never Read a React Event (or Mutable Ref) Inside a `setState` Updater**:
   - React nulls `event.currentTarget` as soon as the event handler returns, while `setState(prev => ...)` updater functions run asynchronously during flush.
   - **Always capture event fields (`clientX`, `clientY`, `value`, `getBoundingClientRect()`) into local `const` variables at the top of the event handler**, and use only `prev` and those local constants inside the state updater.
5. **Interactive Touch Surfaces Must Be HTML Elements, Never `<svg>` Roots**:
   - WebKit on iPads and touch monitors does not reliably honor `touch-action` or pointer events on `<svg>` roots. Keep `<svg>` elements purely presentational (`pointer-events: none`) inside interactive HTML `<button>` or `<div>` hit targets.
6. **Use `overflow-x: clip` (Not `hidden`) and `100dvh` (Not `100%`)**:
   - `overflow-x: hidden` turns an ancestor into a scroll container and silently breaks `position: sticky` headers. Use `overflow-x: clip`.
   - `min-height: 100%` cannot resolve against a `min-height` parent; use `100dvh`.

---

## 6. Verification Gates

Never claim a customization or feature is complete without running these verification commands and reading their output:

```bash
# 1. Validate family.json / family.local.json, Map ROOMS/MAP_PLAN/SVG parity, CSS token rules, AGENTS.md, and TypeScript types:
bun run verify-custom

# 2. Run the TypeScript compiler check directly (must exit 0 with zero output):
bunx tsc --noEmit

# 3. Build the production Vite client bundle:
bun run build

# 4. Run the automated test suite (size to the test file you touched while iterating, then full suite):
bun test

# 5. Verify durable export and restore-drill parity across all SQLite tables:
bun run seed && bun run export && bun run restore-drill && bun run roundtrip
```

---

## 7. The Watch — the "where is everyone" clock

The idle front page (`/idle`, and the wall after five quiet minutes) shows **The Watch**: a Harry Potter–style clock that tells the time *and* points one spoon-shaped hand at every family member's current whereabouts: the hand's spire points at the place, and the person's face sits in the spoon's bowl at the opposite end. All its logic lives in one client module, `client/src/wall/watch/`; nothing is stored in SQLite.

### Module layout

| File | Responsibility |
|---|---|
| `places.ts` | **The only place to change the dial**: the nine fixed places, their hours and keyword patterns, the three dynamic hours, the match precedence and the commute/look-ahead timings. |
| `classify.ts` | One calendar event → a fixed place, a dynamic label, or nowhere. |
| `slots.ts` | Picks the three dynamic places and keeps each on its hour across reads. |
| `whereabouts.ts` | `watchState()` — the dial's twelve places and everyone's current place. The one function the component draws from. |
| `geometry.ts` | Artwork measurements (bowl ovals, label ring), hand fan-out, clock angles in the house zone, label arcs. |
| `Watch.tsx` / `watch.css` | The presentational component (no touch targets), used by `client/src/wall/front/FrontPageView.tsx`. |
| `server/modules/calendar/watch.ts` | Server lane: adds `blocks.calendar.watch` to the wall panel — every event from now through the next 14 days (`WATCH_DAYS`, mirrored by `LOOKAHEAD_DAYS`) that is not over, soonest first, max 80. Demo events are merged in memory like every other calendar read. |
| `test/watch.test.ts` | Covers the dial layout, classification, labels, slots, whereabouts and geometry. |

### The dial (12 hour positions)

- **Most-used places as far apart as possible**: Home **12**, Work **4**, School **8**.
- **Three dynamic places, also as far apart as possible**: hours **1**, **5**, **9**.
- **Remaining fixed places**: Commute **2** (between Home and Work), Doctors **3**, Away **6** (opposite Home), Friends **7**, Family **10**, Sports **11**.

### The rules

1. **Whose event**: the people its title names (`people/match.ts`, same as the rest of the wall); a `work`-feed event belongs to the work feed's person; an event that names no one belongs to the whole family.
2. **Which place** (`classify.ts`): the title's keywords first, then **"the title is only a visit to someone outside the family" → Friends** (`onlyAboutSomeoneElse`: once family names are removed, only another person's name is left — `"Eli's"`, `"At Eli's"`, `"Maya at Eli's"`, `"Bei Eli"`, `"Leo zu Jonas"`), then the location's keywords (precedence in `MATCH_ORDER`: doctors → sports → school → work → family → friends → away → commute → home), then "the location contains the house name" → Home. A `work`-feed event is always Work unless its title says Doctors, Away or Commute. Keywords are English + German; `word()` matches whole words, `stem()` also matches at either end of a German compound (Kinder**arzt**, **Grundschule**).
3. **Dynamic places** (`slots.ts`): look at every family member's upcoming events, drop those a fixed place covers and all-day events, then give hours 1 → 5 → 9 to the **next three distinct places**, soonest first, labelled from the title with **every** name removed — family members' names and anyone else's possessive name — so a name never appears on the dial (`"Maya's Piano Lesson"` → `Piano`, `"Nora's Art Club"` → `Art Club`, `"Eli's Library Story Time"` → `Library`; max 11 characters, whole words; never a fixed place's name). A name with an activity is that activity; a name with nothing else is a visit (rule 2). Outside names are recognised by an English possessive (`'s`, `’s`, `'`) or by `at/bei/zu/visit` + one capitalised name at the end; a German possessive without an apostrophe (`"Noras Kunst"`) is only caught for family names. A place already on the dial keeps its hour; only freed hours take new places. Unused dynamic hours show a small dot.
4. **Where a person is now** (`whereabouts.ts`), first match wins: inside a timed event → its place (a dynamic place without an hour falls back to Away) · inside an all-day event that fits a fixed place (e.g. a trip) → that place · up to 30 min before / 15 min after a timed event away from home → Commute · otherwise → Home. All-day events that fit no fixed place (birthdays, "Taco Night") never move a hand.
5. **Drawing**: people at the same place fan out 7° apart and take hand sizes large → medium → small in family order, so their faces stack outward; longer hands are drawn under shorter ones. Faces are the parent-picked `WallPerson.face` crops (never Pensieve memories), falling back to the initial. Time hands (hour, minute, second) read `HOUSE_TZ`. Hands sweep with a transform transition only.

### Artwork

Source PNGs live in `var/aligned/` (1600 × 1600, transparent, every pivot at the exact centre). They are served as 1200 × 1200 WebP from `client/public/wall/watch/` (`dial`; `hand-hour|minute` = `zeiger_skinny_klein|gross`, `hand-second` = `zeiger_uhr_gross`; `person-large|medium|small` = `zeiger_foto_gross|mittel|klein`), so every layer is stacked full-size and rotated about its centre. If the art is re-exported, regenerate the WebPs at the same size and re-measure the bowl ovals in `geometry.ts` (`PERSON_HANDS[*].bowl`, art units of the 1600 source). The dial's fixed inks are the `--watch-*` tokens in `design/tokens.css`.

