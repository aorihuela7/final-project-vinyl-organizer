# Record Organizer

A web app for record collectors with hundreds or thousands of records. It models your real shelf, compartment by compartment, and **computes** where each record is and where each new record goes, based on the sort order you pick. You never place records one by one.

Project for Design, Build, Ship (MPCS 51238, UChicago, Autumn 2026). Focus: **Systems**.

**Live:** https://final-project-vinyl-organizer.vercel.app · **Plan for v2:** [`docs/v2-plan.md`](docs/v2-plan.md) · **What changed in v2:** [below](#whats-new-in-v2) · **Security pass:** [`docs/security-pass.md`](docs/security-pass.md) · **Design review:** [`docs/design-review.md`](docs/design-review.md) · **Next-level review:** [`docs/next-level-review.md`](docs/next-level-review.md)

## After v2: the next-level review

A user-experience audit of the whole app (nine walk-throughs as real users, from a first visit to a 1,500-record collection on a phone), its fixes, and two reviews of those fixes. What changed, why, and the decisions to review are in [`docs/next-level-review.md`](docs/next-level-review.md). In short:

- Shelves & order keeps unsaved edits until you generate the map or discard them, counts the records that change compartment truthfully, and can undo a removed shelf or a new map.
- "Add a new record" stays open for the next record, says where each one went and what it pushed off, and warns about another edition of a record you own.
- The map draws CD cubes as cubes, follows your shelf order, and points at the record you found; the brass rail works with the keyboard.
- Imports and syncs ride out a dropped connection, never undo a collection switch made in another tab, and keep Discogs data under six hours old in tabs left open too.
- Keyboard focus, screen-reader names, 44 px tap targets on phones, reduced motion, and one look for dialogs, fields, and headings.

## What's new in v2

Most of these changes come from watching four collectors use v1 ([what we saw](docs/v2-plan.md#what-we-saw-when-people-used-v1)); the rest come from reviewing v2 ourselves.

- **Nogal mid-century design:** walnut furniture on tapered legs, brass nameplates with letter ranges ("# – Al", "Rock A – Fe"), a brass rail for the whole collection with a mustard marker, and every compartment drawn with its records leaning into the free space (`src/lib/visual/lean.ts`, tested for overlaps on ~10 million pairs).
  - *Why:* v1 looked like any generated interface, and its range labels ("5 Seconds Of Summer · 5 – Almendra · Almendra") were hard to read and got cut off on phones. A map that looks like the real cabinet, with short letter ranges and every compartment drawn, is easier to match with the shelf in front of you.
- **LPs and singles on separate shelves:** records are grouped by size from their Discogs formats (12″ and 10″ LPs, 7″ singles, CDs); a 7″ never sits on an LP shelf.
  - *Why:* small records get lost behind 12″ ones (one tester lost a 10″ that way), and v1 treated all vinyl the same, so a 7″ could land between two LPs. Singles, the smallest, now get their own shelves.
- **Minimum-move insertion** for new records, with a **purchase simulator** that compares it with v1's naive method on your own collection ([results](docs/algorithm.md#6b-minimum-move-insertion-v2-insertts-with-strategy-minimum)).
  - *Why:* every record the app moves is one you have to shift by hand, and v1's cascade only pushed forward. On a real collection of 1,755 records at 98% full, it moves about 20% fewer records sorted by artist; with the default 10% free space, both methods move less than one record per 100 purchases.
- **Live capacity** while you build a shelf, for shelves up to 20×20, whose names follow their size ("Tower 1×5" becomes "Tower 3×5"); an optional **thickness by format** (a double LP takes two places).
  - *Why:* one tester's map was one or two compartments off by the end of the shelf, because 80 records per cube is a guess and double albums take more room. Seeing capacity while you build, and counting a double album as two, keeps the map matched to the real shelf.
- **Temporary locations** (gig bag, next to the turntable…) and **Put it back**; **sections** that pin a genre to a shelf.
  - *Why:* three of four testers lose records outside the sorted shelf: a DJ's gig bag, a "discards" box. Put it back gives the exact spot and the neighbors. Sections cover the other thing testers asked for: not keeping the whole collection in one order ("jazz lives in the studio tower").
- **CDs at their real size:** a cube shelf holds two rows of CDs per cube with a board between them, so each row of CDs is a compartment, drawn low and wide, with every shelf on the map at the same scale.
  - *Why:* a CD drawn as tall as an LP gave the wrong picture, and a compartment the size of the whole cube couldn't say which of the two rows a CD is in.
- **Guest mode:** a revocable read-only link to your shelf.
  - *Why:* one tester lost a record when a guest put it back in the wrong place during a party. With the link, a guest finds a record and sees where it goes, without an account. It works because the shelf lives on the server, not on one phone.
- **Tracklists** from Discogs in the record card; **English, Español, Português**; a **guided tour** for first-time users, which **Help** in the header shows again.
  - *Why:* the tracklist lets you check what's on a record without leaving for Discogs. The languages open the app to collectors who don't read English. The tour helps a new person do the core task with no one helping, and "Help" is the word people look for when they're stuck.
- **Hardening and a security pass:** a Content-Security-Policy for Clerk, generic error messages, a nightly purge of Discogs data from inactive accounts, a Clerk webhook that deletes an account's rows, the shared Discogs budget split fairly between imports and searches, per-account quotas so nobody can fill the free database, and cross-site checks on the import routes ([details](docs/security-pass.md)).
  - *Why:* the Discogs terms ask us not to keep data longer than necessary, so data from deleted and inactive accounts goes away. The whole app shares one Discogs token and one free database, so no single account should be able to use them up for everyone else.

## What you can do

1. **Open it without an account** and try the demo collection: about 1,000 real records from a public Discogs collection, on prebuilt shelves (a cube shelf 4×4 with two compartments blocked by the turntable, and a 1×5 tower for CDs).
2. **Import your own collection** by typing your Discogs username (the collection must be public). You create an account right before the import; it runs in steps of 100 records, rides out a dropped connection, and resumes if you close the tab and come back within five hours (after that it starts over). Started with the demo? Import yours later from "Shelves & order": it replaces the demo, and you set up your shelves for it.
   - **No Discogs collection?** Pick one of the public collections listed under the username field (each with its size, live from Discogs), or **start from scratch** with an empty collection and add your records one by one with "Add a new record".
   - Change collections whenever you like (the demo, from scratch, or another import); if you already have one, the app asks before replacing it.
3. **Build your shelf from templates:** the app suggests shelves sized to your collection plus about 20% free (50 LPs get one cube, not a 4×4), or pick cube shelf 4×4 or 5×5, low unit 4×2, tower 1×5, crates in a row, record box, or custom. Edit rows and columns (up to 20 each; the name follows the size), tap compartments to block them, set the capacity per shelf or per compartment, choose whether it's read by rows or by columns, and whether it holds LPs (12″ and 10″), singles (7″), or CDs (two rows per cube), and optionally pin a section (a genre). Several shelves, in order. How many records fit updates as you edit, and your edits stay until you generate the map or discard them; a removed shelf and a new map can be undone.
4. **Pick the sort order:** up to three levels from genre, artist, year, label, and title, with "ignore articles". Free space and thickness by format are in "Room on the shelves".
5. **See the map:** walnut furniture where every compartment shows its letters on a brass plate, how full it is, and a drawing of its records; a brass rail per format shows the whole collection, and dragging its marker (or the arrow keys, then Enter) picks the record there. Open a compartment to see the same drawing up close and its records in order.
6. **Search a record** (up to 50 matches, in shelf order): shelf, row, column, how far into the compartment ("about 40% in from the left", as the drawing shows it), the two records on each side, and its tracklist. Not sure what to look for? "Try:" offers the artists you have most of, or a random record.
7. **Add a new record.** Search Discogs for a new purchase (results show the format, country, catalog number, and the shelf it goes on), see where it goes and what has to move (with minimum moves), and add it; the dialog stays open for the next one. The app warns if you already have it or another edition of it, offers to build the shelf it needs or make a full one bigger, and "Undo" puts everything back. Records added by hand can be removed from their card.
8. **Take a record out** to a temporary place and **put it back** in its spot; **share** a read-only link with guests (the share card says until when they can see it, and "Update now" gives six more hours).

Signing up is only needed to save your shelf or to import your own collection.

## How it works

- `src/lib/layout/`: the layout algorithm in pure TypeScript (sort key, traversal, format groups, initial layout over the fewest compartments that hold the collection, naive insertion with cascading overflow, minimum-move insertion, purchase simulator, calibration, position, neighbors). **Read [`docs/algorithm.md`](docs/algorithm.md)** for the explanation and a worked 10-record example.
- `src/lib/import/` and `src/app/api/import/*`: resumable import jobs stored in Postgres (`import_jobs`), one page per step, upserted by Discogs instance id. The browser retries a dropped connection, and a job is picked up again only within five hours of its start (an older one starts over). When a full sync finishes, records it didn't see are deleted, and then the records added by hand are refreshed from Discogs, 10 per step. The collection's `last_synced_at` is the oldest Discogs data it keeps (at most a day back), and data older than 6 hours is refreshed when you open the app or come back to a tab left open ("Updating from Discogs…"). A background sync reads the account's collection first, and the server refuses one whose collection changed in the meantime (409).
- Starting from scratch is, behind the scenes, an import of an empty public Discogs collection (`ZERO_START` in `src/lib/config.ts`), so it syncs like any other, and every sync refreshes the records you add by hand from Discogs. A record whose release is gone from Discogs leaves only when Discogs says so twice, and you're told how many left. Those records belong to your account; the import ignores anything that Discogs collection might gain, so two people who start from scratch never see each other's records.
- `src/lib/discogs/`: the server-only Discogs client (app token, unique User-Agent, reads `X-Discogs-Ratelimit-Remaining`, exponential backoff on 429) and the pure mapping to our rows.
- `supabase/migrations/`: schema, row-level security, grants, and the `save_setup` / `apply_placements` functions that write a whole change in one transaction.
- `src/components/app/`: the app screens. Without an account, state lives in `localStorage`; signed in, in Supabase. Both use the same algorithm. Unsaved shelf edits live in `sessionStorage` for the tab, and the purchase simulator runs in a Web Worker (`simulate.worker.ts`), so the page keeps responding.
- `src/styles/tokens.css`: every design token (colors, type, radii, shadows, spine palette).

Stack: Next.js 16 (App Router, TypeScript, Tailwind 4) · Clerk for accounts · Supabase Postgres through Supabase's third-party auth integration with Clerk · Discogs API · Vitest and Playwright.

## Run it locally

Requirements: Node 24, npm, the Supabase CLI (for migrations), and a `.env.local` with these variables (values are never in the repo):

| Variable | Where it's used |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (browser and server) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key, `sb_publishable_…` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key |
| `CLERK_SECRET_KEY` | Clerk, server only |
| `DISCOGS_TOKEN` | Discogs personal token, server only |
| `DISCOGS_USER_AGENT` | Unique User-Agent for Discogs requests |
| `CRON_SECRET` | Protects `/api/cron/keepalive` |
| `CLERK_WEBHOOK_SIGNING_SECRET` | Verifies Clerk's account deletion webhook (optional until set up) |
| `USER_DELETION_SECRET` | Lets that webhook call `delete_user_data` (its SHA-256 is stored in `private.settings`) |

```bash
npm install
supabase link --project-ref <your-project-ref>
supabase db push --remote          # apply the migrations
npm run dev                        # http://localhost:3000
```

Supabase must have Clerk added as a third-party auth provider (Authentication → Sign In / Providers → Third-Party Auth), and the Clerk instance must have the Supabase integration activated, so session tokens carry `role: authenticated`.

## Tests

```bash
npm run test           # Vitest: the layout algorithm, Discogs mapping, search, validation, rate limits, freshness and retries, the import service (on a fake Supabase), and the app's main hook
npm run build          # production build
npm run lint
npm run test:rls       # two Clerk test users: one can't read or change the other's rows, plus the database limits (needs .env.local)
npm run check:import   # full import and demo import through the API; counts match Discogs (needs npm run dev)
npm run test:e2e       # Playwright on desktop and a Pixel 7: the core task as a new user, the v2 features, and the flows from the next-level review (needs .env.local)
npx tsx --env-file=.env.local scripts/simulate.ts [username]   # purchase simulator on a real collection
```

Playwright reuses the dev server on port 3000 (or starts one) and runs one test at a time: about 12 minutes on desktop (`npx playwright test --project=desktop`) and 5 on mobile (`--project=mobile`). `core-task`, `flows`, `screens`, and `start-from-scratch` call the real Discogs API; the rest load the demo from the server's cache, seed it in the browser, or mock the Discogs routes. Don't run `npm run test:rls` or `npm run test-users -- --delete` during an end-to-end run: the extra load on the free database can make a save time out.

The end-to-end tests sign up new users with Clerk's testing helpers (`@clerk/testing`) and `+clerk_test` emails, which only work on a Clerk development instance. That instance allows at most 100 users and each run adds about 25, so clean up after running them: `npm run test-users` counts them, and `npm run test-users -- --delete` deletes the e2e users (only `e2e-…+clerk_test@example.com`) and their rows.

## Deploy

Vercel, framework preset Next.js, with the seven environment variables above. `vercel.json` schedules a daily cron to `/api/cron/keepalive` (Vercel sends `CRON_SECRET` as a bearer token), which runs one minimal query so the free Supabase project isn't paused.

## Data and Discogs

This application uses Discogs' API but is not affiliated with, sponsored or endorsed by Discogs. 'Discogs' is a trademark of Zink Media, LLC.

- Data shown in the app is provided by Discogs and links back to each release.
- Covers are displayed straight from Discogs' image URLs with `<img loading="lazy">`; they are never downloaded, proxied, or optimized through our server.
- Collection data is refreshed when it's more than 6 hours old, also in a tab left open. The demo for visitors without an account is cached on the server for at most 2 hours and kept in the visitor's browser until it's 6 hours old.
- What we store per user: the records of their collection (to compute the shelf), their shelves, their sort settings, where each record is, temporary locations, guest links, preferences, and a log of layout changes. Records of accounts that haven't opened the app in 90 days are deleted every night (`pg_cron`); deleting a Clerk account deletes its rows (once the webhook is configured).
- The public collections offered under the username field show their size from Discogs, cached on the server for at most 2 hours; one that stops being public drops out of the list.
- Tracklists are fetched from Discogs when a record card stays on a record for a moment, cached on the server for at most 6 hours, and kept in the browser's memory during the visit until 6 hours after Discogs sent them; they're never stored in the database.
- "Add a new record" clears its Discogs results and the chosen release 6 hours after Discogs sent them, and stores a record with the server's time for its data, never the device's clock.
- Guest links show a shelf only while its Discogs data is less than 6 hours old, even in a tab left open.
- Only public collections can be imported (no Discogs OAuth), and nothing is ever written to Discogs.
