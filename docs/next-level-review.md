# Next-level review

A user-experience audit of the whole app, the fixes that came out of it, two reviews of those fixes, and the decisions taken while Ale was away. It all lives on the branch `next-level`, written from November 26 to December 1, 2026: 185 commits on top of `main` before these notes, with no schema change, no new dependency, and nothing deployed or merged. Ale reviews it before merging.

How to read it: "What changed" goes area by area, in plain words. "Decisions to review" lists every choice made for Ale, with the alternative and where to see it. Then come the decisions log entries the branch changes, what was skipped, what's still open, the strings to review, and how to test.

## How the audit worked

1. **Walk-throughs as real users.** Nine auditors drove the running app on a laptop screen (1280×900) and a phone (Pixel 7), signed out and with Clerk test accounts. Each one had a journey or a lens:
   - a first-time visitor from a record fair: landing page, demo, rail, tour, languages;
   - a collector importing a Discogs collection (the public collection `wooda`, mostly CDs), then the map, search, "Add a new record", taking a record out and putting it back, and a guest link opened on a phone;
   - someone without Discogs who starts from scratch and adds records one by one;
   - a meticulous collector trying every control in Shelves & order;
   - accessibility: keyboard only, screen-reader names, contrast, 44 px tap targets, 200% zoom, reduced motion;
   - visual design against the Nogal spec, at 390, 768, 1280, and 1440 px;
   - copy: all three dictionaries read in full, then the app in Spanish and Portuguese on a phone;
   - the code, looking for races (two tabs, a sync during an edit, double clicks), stale data, and lost work;
   - performance with 1,000 to 1,560 records, on a phone with its CPU slowed four times.
2. **Synthesis.** Their 148 findings were merged and ranked into 13 packages (P1 to P13) holding 107 findings. Four proposals were dropped because they were out of scope or would change a recorded decision (see "Skipped and why"). The audit's own skeptic pass per package didn't run (the session hit its usage limit), so the agent of each package confirmed every finding in the running app or in the code before fixing it. A few turned out partly real, and their fixes say so.
3. **One package at a time.** One agent per package, in order, in the same working tree: confirm, fix with a test, check screenshots at 390×844 and 1280×900, commit.
4. **Two reviews, each finding checked twice.** Review A read P1 to P7 in four dimensions (shelves, sync, Discogs rules and security, interface logic). It found 37 problems, all confirmed by a second, adversarial pass, and fixed in FIX-1 to FIX-4. Review B read P8 to P13 and those fixes (correctness, languages, rules and security, interface and accessibility). It confirmed 31 and refuted 1; they were fixed in FIX-B1 to FIX-B4.
5. **Verification.** At the end: 658 Vitest tests in 79 files, `npm run build`, eslint with no warnings, `npm run test:rls` with 47 of 47 checks, and two full Playwright runs on both projects. The last one passed 105 tests on desktop (7 skipped) and 90 on mobile (22 skipped); the skipped tests are written for the other screen size. The first full run found one real bug (a race between two focus hand-offs), fixed with a test. A security review of the branch against `main` found no issue (`docs/security-pass.md`, section 5).

## What changed, by area

### Start and import

- The landing page and the app's first screen are one start screen: "Try the demo collection" and "Start from scratch" side by side, a line under them saying what starting from scratch is (and that it asks for a free account), the Discogs import, and the example shelf, right after the buttons on phones. The landing copy says how the app works, and page titles follow the language ("Mi repisa – Record Organizer").
- The browser demo starts without waiting for Clerk. A busy demo says so and keeps trying for about two minutes, then shows a calm card with Try again. If Clerk can't load, the demo stays in the browser, and Import and Start from scratch say why they wait.
- Clerk's sign-up, sign-in, and account menu are in the visitor's language and look like the app's own forms.
- A collection typed before signing up is imported only by the sign-up it opened, within 30 minutes. `?start=demo` is answered once and leaves the address, so a reload never offers to replace your collection again.
- Replacing a collection asks once and says exactly what goes and what comes next. A replacement that fails (a typo, a private collection) lands back on your unchanged shelf with the reason, and one that stops halfway leaves nothing behind.
- Imports ride out a dropped connection ("Connection lost. Retrying…"), count pages instead of records, and stop with their own message at the 25,000-record quota. An import left for more than five hours starts over instead of picking up hours-old pages.
- Every error shows in the user's language; no server text reaches the screen.
- From the landing page, the demo link, a signed-in Import, Start from scratch, and Help load the app fresh, so they always do what was asked even when the app was visited before in that tab.
- On phones the Import button sits under the username field, and the list of public collections opens inside the page.

### The map

- CD cube shelves are drawn and described in cubes: each cube is one opening with its board across the middle, and a place reads "row 2, column 1, bottom row of CDs".
- Format groups appear in your shelf order, each with its own heading and space. Suggested shelves put your biggest format first.
- The found record keeps its mustard body, now with an ink outline, and a small locator (a marker above it and a tick on the floor) points at it at every size.
- Plates fit on phones (no screws, and tight ranges like "Ma–Mo" in the narrowest compartments) and never read backwards ("Sa – St"; "a-ha" files under "A").
- Count badges turn mustard only when a compartment eats into its free space or is full, not from 90%.
- One demo strip instead of two banners, so the first row of cubes is on the first phone screen.
- Every format without a shelf, LPs included, gets a banner with "Add a … shelf", which opens Shelves & order with that shelf sized for those records. Collections started from scratch get a one-time hint that Generate map spreads records added one by one.
- The brass rail: letters too narrow to name merge into range buttons ("N–Q"); before a record is found the marker waits in brass at the left end; the arrow keys preview and Enter picks; from 900 px the rail stays at the top while its shelves scroll.
- The whole compartment, plate included, is the tap target.

### Search and the record card

- Search lists its matches in shelf order, up to 50 with "Showing 50 of N…" (it used to stop at 12, in the order they were added), closes when you leave it, and tells screen readers how many it found.
- "How far in" uses the drawing's scale: record 6 of 6 in a cube for 80 reads about 7%, where the drawing shows it, not 92%.
- The card's actions (Take it out…, Show on the map, Remove) sit above the tracklist, and what they do appears right under them.
- Tracklists are kept in the browser for the visit (until six hours after Discogs sent them), load after a short pause on a record, and ride out a busy minute on their own.
- Before the first search, "Try:" offers the three artists you have most records of, or a random record.
- A record off the map says why: no shelf for its format, no shelf for records outside a section, or no room.
- Suggested temporary places follow the language (Spanish "Bolso de DJ").
- Closing the card on a phone keeps its compartment in view.

### Add a new record

- The dialog stays open after adding: a line says where the record went (with Undo, Show it, and the moves), above an empty search for the next record.
- It tells the truth about what happens: no room, a record pushed off the shelves (named), or the moves. When adding can't go well, the main button fixes it ("Make the shelf bigger", "Add a … shelf"), with "Add it anyway" beside it.
- Results show the format, year, country, label, catalog number, and the shelf they'd go on; "Pick another" goes back to the same list.
- It warns about another edition of a record you own, with Show it.
- Undo after "Add it anyway" brings back the record it pushed off.
- Discogs data in the dialog leaves the screen six hours after it came, and a record is stored with the server's time for its data.

### Shelves & order

- Unsaved edits survive switching to the map, a back navigation, and a reload, per tab and per account, with a mustard dot on the tab, "Unsaved changes: generate the map to save them.", a question before discarding, and a warning before leaving the page.
- Number fields can be cleared and retyped on a phone. An emptied name comes back as the automatic one.
- "N records will change compartment" is true: reordering shelves of different formats moves nobody.
- A failed save keeps your edits. A new map can be undone from its notice, and a removed shelf can be undone where it was.
- A "Room on the shelves" card holds the free space, thickness by format, and the meters; with thickness on, records and places are counted apart.
- Shelf cards are readable on phones, the builder is laid out for phones, and focus stays where you are after Edit, Done, Generate, moving a shelf, and the discard question.
- The simulator names its methods "Push forward" and "Fewest moves (what the app uses)", runs in a Web Worker so the page keeps responding, and reads out its result.

### Sharing

- Guest pages check the six-hour rule while they stay open (every five minutes and on focus) and pick up the owner's changes.
- Help on a shared shelf runs a short guest tour in place, or explains shared shelves when there's nothing to show.
- The share card says the day and the time apart. Signed out, it offers "Sign up to share".
- "Update now" refreshes every record added by hand, so guests really get six more hours.
- A record that's out tells guests only where it goes back.

### Accessibility

- Keyboard focus never drops to the page after an action: one shared helper (`src/components/app/pass-focus.ts`) hands it to the next sensible place. Dialogs keep focus while you type and give it back without a jump.
- Screen readers hear each tour step, how a search went, each compartment's plate, range, and count, and a picked record once.
- 44 px tap targets on phones, darker field edges (3:1 on the wall), and no smooth scrolling under reduced motion.

### Performance

- The purchase simulator runs in a Web Worker. On a phone with 1,560 records it froze the page for 1,385 ms; now there's no long task.
- Records that surely don't fit are skipped without running the insertion (215 ms to 2 ms for 1,560 LPs with 136 that don't fit), and on a fresh signed-in visit records are placed only after the map shows.
- The shelf index looks up each record's compartment and key once. Number formatters, plurals, search folding, and rail letters are made once.

### Copy and languages

- 185 new strings and 61 changed ones in Spanish and Portuguese (47 changed in English), and 27 removed; all through the dictionaries, with plural forms where a count appears.
- Terminology slips fixed, dead keys removed, placeholders shortened, the app's name taken from its one constant, and translated page titles, including the "not found" page.

### Visual polish

- Every dialog opens with the same walnut header and an outlined Close.
- Fields and selects are paper pills with 16 px text, so iPhones don't zoom in.
- Headings follow one scale: 26 px for pages, 24 px for sections, 20 px for cards and dialogs.
- Search results fit the room left under the field, with a downward shadow.
- The grab handles that sheets couldn't be dragged by are gone.

### Reliability fixes

These came from the two reviews.

- **Saves.** A save whose answer is lost is checked and trusted when it landed; each step has its own 20-second limit; a save's answer shows only on the screen it was pressed on.
- **Syncs.** A background sync updates the collection the account has now, so a tab with an old collection can't undo a switch made elsewhere; one sync at a time, never over a save; after a failure the tab tries again on a growing wait (1 to 30 minutes).
- **Records added by hand** stay within six hours of Discogs: every sync refreshes them, and a release Discogs says is gone (asked twice) takes its record with it, with a notice.
- **The sync time** never looks older than a day, so the nightly purge can't take an active account.
- **Leaving the app.** Next keeps `/app` alive when you leave it; work started there waits while it's hidden and goes on when you come back.
- **The browser demo** never claims a change it couldn't save, and two demo tabs stay in step.

## Decisions to review

Each item says what was chosen, the alternative, and where to see it. "Lead's decision" marks choices the coordinating session made during the run, still for Ale to confirm.

### Start and import

1. A collection chosen before signing up is kept for 30 minutes with a random nonce, and only the sign-up that comes back to `/app?pending=<nonce>` imports it; any other sign-in drops it. The alternative was any sign-in within 30 minutes, which could import into the next person's account (landing page signed out: type a username, close the sign-up, sign in from the header).
2. The replace question is three sentences: what goes, what comes next, and "Nothing changes on Discogs" only when neither side started from scratch. "Replace my collection" is an outlined red pill and nothing is a filled primary, instead of one fixed paragraph with a filled button (Shelves & order, Collection card).
3. Signed in, choosing the demo always asks when the account has records or shelves, judged by what the account has at that moment rather than by what the tab shows. "Try the demo collection" keeps its label for signed-in users; "Replace it with the demo collection" was left for you.
4. A busy demo shows "A lot of people are trying the demo right now. Trying again in a few seconds…" and tries for about two minutes (5, 10, then 20 s in the browser; after a failed refill the server waits 5 s, doubling up to 2 minutes, and answers everyone at once meanwhile), then a calm "The demo isn't available right now" card. The alternative was "Something went wrong".
5. The browser demo starts at once when Clerk's cookie says the visitor is signed out. If Clerk hasn't loaded after 8 seconds, the demo stays in this browser with a notice and "Sign up to save" is hidden; Import and Start from scratch stay disabled with the reason. The alternative was waiting for Clerk on every visit.
6. Imports try again after 2, 4, 8, 16, and 32 s (at once when back online), wait while offline without using up tries, and refresh the Clerk session on a 401 twice at most (beyond the audit: it happened for real right after a sign-up). After that: "The connection dropped. Nothing is lost…" with Try again (import screen).
7. Progress counts pages ("Page 7 of 12"), on the import screen and in the sync banner, because Discogs' item count includes the formats the app ignores.
8. `import_jobs.last_error` holds codes (`user_not_found`, `private`, `discogs_busy`, `discogs_down`, `discogs_error`, `invalid`, `too_big`, `replaced`), translated in the browser; older free-text values show the generic message. The code is `user_not_found` rather than `not_found`, which already means a missing import job.
9. An import that reaches the 25,000-record quota stops with "This collection is too big for Record Organizer…" instead of retrying.
10. Lead's decision: an import left running is picked up again only within five hours of its start. An older one is retired quietly as "replaced" and a new one starts from page 1, on the next visit, on Update now, or when the connection comes back after a long time offline.
11. The sync time is when the sync job started, not when it ended (beyond the reviewer's fix), so a resumed sync never counts as fresher than its first page. A normal sync now reads a few minutes older than before, and Update now gives guests six hours from when the update started. The alternative, only the five-hour limit, still lets data up to about 11 hours old stay on screen.
12. The collection's sync time never goes more than 24 hours back, even when a record added by hand is older. Past six hours every age is equally stale; the exact oldest time made the nightly 90-day purge read an active account as abandoned.
13. From the landing page, "Try the demo collection", a signed-in Import or Start from scratch, and Help (from any page but the app and a shared shelf) do a full page load. That's about a second slower and Clerk loads again, but the app always starts fresh and answers what was asked; "My shelf" and the brand link stay client-side.
14. While Next keeps `/app` hidden (after the brand link or Back), nothing it started goes on: no import steps, no demo tries, no saves written. It goes on when you come back, after reading the account again. If Next drops the page for good, the next visit picks a running import up from the database.
15. The landing page shows the signed-in lines from Clerk's cookie before Clerk loads; with an expired session they show for about a second, then switch.
16. The start screen has two columns from 1024 px (768 px tablets get one column with the shelf after the buttons). Signed in, the lines drop the account sentence. After a failed import, phones hide the example shelf so the reason stays next to the field.
17. On phones (under 640 px) the Import button goes under the username field, rather than a shorter placeholder; the Collection card does the same.
18. On phones the list of public collections opens inside the page, pushing the content down, instead of floating over it.
19. Help on the landing page or the app's first screen, signed out with no demo in this browser, loads the demo and runs the tour on it. Signed in, Help never imports the demo or asks to replace a collection.
20. A failed replacement whose reason already names the user shows only the reason and "Your current collection didn't change.", instead of repeating the name after "Couldn't import “x”:".

### The map

1. CD cubes are one opening with the board across the middle; the top row's plate sits on the board and the bottom row's under the cube. Places read "row 2, column 1, bottom row of CDs" (Spanish "fila de CD de abajo"), and the builder asks for "Rows of cubes". Storage is unchanged (rows of CDs), and an old shelf saved with an odd number of CD rows shows its last row alone, called the top row.
2. Format groups follow the shelf order (the demo now reads LPs, CDs, singles, not LPs, singles, CDs). Suggested shelves put the biggest format first (ties: LPs, singles, CDs), and a new shelf from "Add a shelf" holds the biggest format.
3. Count badges turn mustard above capacity × (1 − free space), rounded up as the layout rounds, or when full. From 90%, the old rule, every other badge lit up on a fresh map.
4. Plates in compartments under 100 px wide lose their screws and most of their padding; ranges are written tight ("Ma–Mo") under 64 px for letters and under 80 px for years and genres. This changes the Nameplates entry of the decisions log (see below).
5. The found record gets a marker above it and a tick on the floor, the same size on the map, in the compartment view, the record card, and the Add preview. When the record sits under the count badge, the marker is drawn over the badge; moving the badge aside is the alternative (a reviewer flagged it, then it was refuted as a bug).
6. Letter plates: when both ends start with the same letter, the end shows at least as many letters as the start ("Sa – St", not "Sa – S"), equal ends collapse ("Jo"), and a name with a space or punctuation right after its first letter keeps one letter ("a-ha", "A Tribe Called Quest" and "M.I.A." give "A" and "M"), because the sort puts those names before every second letter.
7. The demo strip reads "Demo ready: 871 LPs, 13 singles, and 114 CDs. It lives only in this browser." with Sign up to save and ✕, and no longer repeats the sort order (Lead's decision).
8. Under a format heading a shelf's title is only its name (and its section); a shelf with one compartment shows no "N of M".
9. On the rail, a long run of narrow letters becomes several range buttons, each wide enough for its label; genre and decade rails show the first name, never a range. The parked marker stays brass until a record is picked, tapping it does nothing, and tapping the mustard marker opens its record again.
10. LPs without an LP shelf also get the map's banner ("871 LPs have no LP shelf yet." with "Add an LP shelf"), not only singles and CDs.
11. The spread hint for collections started from scratch appears when a compartment is full or at 20 records, once per account in this browser. Its button opens Shelves & order with Generate map focused and doesn't lay the shelf out by itself (Lead's decision: no algorithm change).
12. "Blocked" is hidden visually in compartments narrower than 40 px; screen readers still hear it.

### Search and the record card

1. Search shows at most 50 results, with "Showing 50 of N. Type more of the name or title to narrow it down."; equal matches go in shelf order, records off the map last.
2. Escape closes the results and keeps the text; a second Escape clears it. "Data provided by Discogs" and "Showing 50 of N" sit in a footer under the results instead of being an option of the list.
3. Lead's decision, replacing CLAUDE.md's "(index + 0.5) / total": the position is (index + 0.5) / max(records, capacity), with the raw capacity and, with thickness on, places. The old formula put record 6 of 6 in a cube for 80 at 92% while the drawing showed it near the left wall (any search result).
4. A record picked with the keyboard moves focus to the card's heading (mustard underline), which says the place, then the title and position, once. Escape in the side card goes back to the search; mouse and rail picks still use the page's live line.
5. Put it back keeps the phone sheet open and says "Back on the shelf: {place}." where the button was. From the list of records taken out, the row stays with that sentence until you leave the map tab, and the page doesn't scroll. The "Out of the shelf" line sits under the actions.
6. Tracklists are kept per release for the visit (at most 300, each until six hours after Discogs sent it, read on the server's clock) and asked for after the card stays 300 ms on a record. A 429 or a busy Discogs shows "Too many tracklists in a minute; this one loads in a few seconds." and tries once more, waiting up to 60 s.
7. "Try:" shows the three artists with the most records (in their most common spelling, leaving out "Various") and "Show me a random record", also on shared shelves and below 900 px, with "Data provided by Discogs". On phones it adds about 200 px above the map until a pick.
8. The five suggested places follow the language wherever they show, and old stored names ("Bolso de las fechas", "Bolsa dos shows") read as the suggestion; a place picked in two languages counts as one.
9. Portuguese says "Remover" for deleting from the collection; "Tirar" stays for taking a record out for a while.
10. Closing the record card on a phone (Close, Escape, or the backdrop) does what Show on the map does and moves focus to the record's compartment, so no keyboard opens over the shelf.
11. Covers are decorative (no alt text) only where their title sits next to them: search results, neighbors, and Add results.
12. The card's accessible name is the title, then the place, read without a comma.
13. A format whose shelves have every compartment blocked now reads "Off the map until you add a CD shelf", like the map's banner, instead of "it doesn't fit".

### Add a new record

1. After adding, the dialog stays open with an empty, focused search, and "Cancel" becomes "Done". The record card opens only from Show it; closing the dialog marks the last record on the map, and on larger screens its card fills the side column. Before, the card opened on top of everything right after adding.
2. A release cached on the server is reused only if it was fetched in the last 10 minutes; on Add, an older copy is fetched again. If that fails, a copy under six hours is added with its real time and an older one isn't ("Couldn't get this record's current data from Discogs, so it wasn't added. Try again in a minute."). In the normal flow Discogs is asked once per record.
3. When no server time is known, an account stores the database's time, never the device's.
4. Six hours after Discogs sent them, results, the chosen record, and the "added" line are cleared, with "What you found on Discogs was more than six hours old, so it was cleared. Search again." It doesn't search again on its own, so Discogs is never called without the user asking; a search that found nothing stays as it was.
5. A record waiting for its shelf in Shelves & order loses its title after six hours ("Your bigger shelf is open here. Adjust it if you need to, then generate the map."), and the dialog reopens with the note instead of the record.
6. "You already have…" also catches another edition: the same artist (ignoring case, accents, Discogs' "(2)", and a leading article), the same title, and the same format group, so an LP isn't a copy of the CD. It says "(maybe another edition)" and offers Show it; a second copy is still allowed.
7. Step 3's main button fixes what's wrong: "Make the shelf bigger", with "Add it anyway" beside it, or "Add a … shelf" (that button used to sit in step 2's warning).
8. Results carry a tag for the shelf they'd go on (LP, Single, CD; Portuguese "Compacto"). Country and catalog number are shown but never stored. The optional LP, 7″, and CD filter chips were skipped.
9. Step 2 names the neighbors as "Between “Tantas Veces” by Miki González and …", not "Artist, Title", which stays in move lists.
10. For collections started from scratch, "Find it on Discogs" and "Searching Discogs…" stay, because they say where the data comes from; only sentences about a Discogs collection were removed. You may want those two gone as well.
11. Pressing "Make the shelf bigger" or "Add a … shelf" again reopens the shelf already prepared when the unsaved edits already give the format enough room (its records plus about 20%), instead of adding or growing another.
12. Leaving Shelves & order without generating drops the waiting record and its note (the edits stay); only Generate map reopens Add a new record with it.

### Shelves & order

1. With a map and nothing changed, Generate map isn't removed: it becomes a quiet outlined button after Sort order, because a fresh layout is still useful after many records were added by hand.
2. The discard question sits in the sticky bar, with "Discard" dark and "Keep editing" focused, rather than in a dialog.
3. A number being typed counts as an edit, so the sticky bar shows at once; number fields are checked (rounded, kept in range) when you leave them or press Enter. Compartments a smaller size drops are remembered while the shelf is open, so growing it back restores them.
4. Unsaved edits are kept per tab and per account (`sessionStorage`) and come back after a reload once the leave warning is accepted. They're dropped without asking when the saved shelves change in any way (a sync, a demo Undo, another tab), when the collection is replaced, or when someone signs in, up, or out. A language switch keeps them and translates their automatic names once.
5. A removed shelf stays as "You removed “X”." with Undo until the edits are saved or discarded.
6. An emptied name comes back as the automatic name with the current size ("Cube shelf 4×5"), not the name it had before.
7. "Map updated" has an Undo for the session, kept in memory (not in the browser demo's saved copy). It places records a sync brought in the meantime and says so ("Undone: the map is back to how it was. 5 new records are on your shelf now, with 7 moves."). A new map or its Undo drops a waiting sync notice that lists moves, because those moves name a layout that's gone.
8. Relayout moves written to `layout_events` hold compartment identities (shelf key, row, column). For saved shelves those aren't compartment ids, so only which records moved, and how many, is reliable.
9. While the shelves save, the Recompute sheet can't be closed. Each step (load, save, load back, and one check after a lost answer) has 20 seconds, so "Saving…" can last up to about 80 seconds on a very bad connection.
10. If a save's answer is lost and the check after it fails too, the app says it couldn't save, though the save may have landed; trying again is safe and counts right.
11. "Room on the shelves" sits after Your shelves and before Sort order, with "Free space to leave" (hint: "Room kept free for the records you add later."), the thickness checkbox with its longer label, and the meters.
12. The shelf card line counts open compartments ("LPs (12″ and 10″), 14 compartments"), or cubes on CD cube shelves, plus ", Jazz section". Once a shelf is resized, its own template reads as the kind alone ("Tower").
13. With thickness by format on, the totals count places ("This shelf has 1,120 places") while the field is still "Records per compartment".
14. The builder is two cards; on phones they follow the order the lead chose, so "Fill order" comes below the drawing whose numbers it changes. Compartments in its drawing are at least 36 px wide, and wider shelves scroll sideways.
15. The sort hint adds "To keep every pressing of an album together, add Then by: Title." only when artist is the last level, title isn't a level, and a level is still free. The default sort is unchanged.
16. After Generate or Recompute, focus goes to the Map tab (not the map's first heading); adding a shelf focuses its heading.
17. An empty collection's first Generate says "No records yet: your shelf will be saved, ready for your first record."
18. Lead's decision: the simulator compares "Push forward" with "Fewest moves (what the app uses)" (Spanish "Empujar hacia adelante" and "Menos movimientos"), with four verdicts: fewer, more, the same, and every purchase straight in. The 98% default stays, because it's where the difference shows at the fair.
19. The simulator's worker starts on the first press. A browser without workers runs it on the page with no message; a run cut short by leaving the page is dropped silently; the result keeps the scenario picked when the button was pressed.
20. Buttons waiting for their own work (Replay 100 purchases, Recompute or Generate in the sheet, Remove it) stay focusable, marked `aria-disabled`, instead of disabled. Buttons waiting for someone else's save stay disabled.
21. Focus after each action: moving a shelf to the top or bottom gives focus to its other arrow; Import or "Start from scratch instead" in the Collection card, to the question's Cancel, and Cancel back to what opened it; Keep editing, to the bar's Cancel; Discard, to the Map tab. With fast key presses, only the latest hand-off decides.
22. The Spanish and Portuguese tap-mode labels are "Bloquear / Cambiar capacidad" and "Bloquear / Definir capacidade", short enough for one line on a phone.
23. On phones the Fill order choices are stacked 44 px rows, and radios are 16 px everywhere, like the checkboxes.

### Sharing

1. Guest pages reload every five minutes and on focus (at most every 30 s), and hide the shelf as soon as its data passes six hours.
2. Help on a shared shelf runs a 5-step guest tour. When there's no shelf to show (link off, data too old, an error) it opens "About shared shelves" instead (an addition, so Help never does nothing).
3. The share card says the day and the time apart. Past midnight it names the weekday ("until Saturday at 1:30 AM"), because Spanish "hasta el {day}" can't take "mañana"; in Spanish and Portuguese the hour picks the article ("hasta la 1:30", "hasta las 13:30").
4. Signed out, the share card says "Guests can only see a shelf saved to an account." with a "Sign up to share" button, instead of repeating the button in the sentence.
5. Update now refreshes every record added by hand; automatic syncs skip those refreshed within the last hour. That costs about one Discogs request per record added by hand per sync, at the import's pace (100 records take a couple of minutes in the background).
6. A record that's out tells guests "It goes back in {place}." instead of the owner's hint.
7. The rail's accessible name is neutral ("The LPs from A to Z"), so it suits guests.

### Accessibility

1. When the tour ends, focus goes back to what started it; if that's gone, to the search field with a mouse and to Help on touch screens, so the phone keyboard doesn't open over the shelf. Declining the tour offer does the same.
2. Lead's decision: dialog Close buttons are 44 px tall at every size (they could be phones only, if the tall pill looks heavy on desktop). Small pills keep their look and get an invisible 44 px tap area below 640 px.
3. `--color-input-line` is #6F7A72 (3.1:1 on the wall) rather than the suggested #7F8A80 (2.5:1), and a new `--color-divider` keeps lines that only divide the page as they were.
4. Compartment names read the plate as shown, the full range, the count, then "Open the compartment"; builder cells add "number 13 in the order" at the end, which keeps the signed-in specs' selectors matching.
5. After Undo on a notice, focus goes to that notice's ✕ (the notice already reads the result); after ✕, to the current view's tab; after Undo in Add a new record, to its search field; after removing a record next to the map, to the collection search.
6. The simulator reads out its whole result on every run, even one identical to the last.
7. A hidden "My shelf" heading names the map and Shelves & order, matching the page title.

### Performance

1. A record is skipped without running the insertion when its section has fewer free places than it takes and adding it renames no artist. The results are identical: checked against the old code on 400 random shelves, and on 12,000 once. In class: with no room anywhere it may go, every push forward ends with one record falling off the end, so there's no need to work out which one.
2. On a signed-in visit within six hours of the last sync, records off the map that fit go in just after the map first shows, so the notice can come a moment after the map.
3. No broad memoization sweep, no SVG restructure, no parallel record fetches (Lead's decision, for the deadline).

### Copy and languages

1. Clerk is translated in part from the dictionaries, without `@clerk/localizations`. English keeps Clerk's words except the sign-up subtitle, "Save your shelf and open it on any device."; Manage account, password reset, and the avatar's alt text stay in English.
2. Spanish says "Entrar" for the header button and the `/sign-in` page title; Clerk's own title stays "Inicia sesión en Record Organizer".
3. Below 400 px the language selector shows EN, ES, or PT; its options keep the full names.
4. Page titles join with an en dash: "Mi repisa – Record Organizer".
5. Pills stay on one line, except labels wider than a small phone (the Portuguese demo button, the add-shelf buttons) and place names the user typed, which wrap.
6. A notice with exactly one move shows it under its message; "See the moves" appears from two moves on.
7. Lead's decision: notices and banners that name a record carry a compact "Data provided by Discogs", linking to the release when one record is named and to discogs.com when several are.
8. Wording: "colección de demostración" and "coleção de demonstração", "Tipo de disco", "Orden de llenado", "nivel {n} desde arriba", "Mejor importa tu propia colección de Discogs"; Portuguese "alterações" for unsaved changes (since "mudança" means a record move there) and "intervalo" for a range (since "faixa" is a track).
9. The Add placeholder is "For example, Miles Davis Kind of Blue" in all three languages, and the username placeholder "Por ejemplo, coleccionista" in Spanish.

### Visual polish

1. Every dialog has the walnut header with a 20 px title and an outlined Close; banners keep their ✕, since they aren't dialogs.
2. All text fields and selects are paper pills with 16 px text. The header's language selector keeps its smaller size, so the header still fits a 320 px phone.
3. Clerk's screens get the title in Belleza, pill fields and buttons, and a flat ink Continue. Clerk's light grey field edges stay, because overriding them would also hide the red error ring.
4. Headings: page titles 26 px, section headings 24 px, card and dialog titles 20 px. The map's group headings grew from 20 to 24 px and several card titles shrank from 24 to 20 px; `--text-xl`, a twin of 20 px, is unset.
5. Each format group after the first starts 40 px lower on the map.
6. On a phone, when search results open with little room under the field, the field scrolls to the top once and the list fits the room left.
7. The grab handles are gone, and swiping still doesn't close a sheet (Lead's decision, for the deadline).
8. "Replay 100 purchases" is a full-size ink pill next to its select, like Import next to its field.
9. The search results list uses the cards' downward shadow.

### Reliability

1. Lead's decision: a record added by hand is deleted, with its place, when Discogs answers 404 for its release twice in the same sync step. The owner sees "A record you added is no longer on Discogs, so it left your shelf." (or the count, with no titles, because the release page that would attribute them is gone), as a second paragraph under the sync's own notice when there is one. The browser demo does the same. The alternative was to keep the record and leave it out of the sync time, so its data would show older than six hours.
2. A record Discogs can't serve right now (a 5xx) is passed over until the next sync; the collection then counts as old as that record, and the tab tries again on its growing wait. After five steps in a row without progress, the sync ends with the rest as they were, with no notice.
3. After a failed background update the tab waits 1, 2, 4, 8, 16, then 30 minutes; Update now, Try again, and coming back online never wait.
4. A tab whose collection was replaced elsewhere switches quietly, with no notice, the next time it comes back into view (at most one look a minute). A failed look says nothing, and Update now is ignored during that look, a fraction of a second.
5. If you save while a sync is finishing, the sync waits, reads again, and starts over, at most three times, then gives up quietly and the next sync places the new records. Update now does nothing while a save runs.
6. If another account or the browser demo takes over the tab while a save is on its way, its result never shows; the write may already have happened in the original account, which places it on its next visit.
7. After a sync, "N new records are on your shelf now" counts every record placed, including ones that were already off the map though they fit, so it matches the list of moves.
8. A browser demo that can't save (storage full or blocked) changes nothing when adding, taking out, putting back, or removing, and keeps "This browser couldn't save the demo. It will reset when you leave." on screen.
9. Cached tracklists and the cached demo keep working for a room on one IP after its strict limit is used up. At worst, about twice the strict limit reaches Discogs per visitor per minute.
10. No automatic retry when the database times out while saving the demo shelves to a new account: "Couldn't load your shelf" with Try again recovers. Retrying once on its own is your call (it could matter with many sign-ups at once at the fair).

## Decisions log entries this branch changes

These entries in CLAUDE.md's decisions log were left as written. What's different now:

- **Help (November 20, 2026).** Still one Help button for everyone. On a shared shelf it runs a 5-step guest tour in place, or opens "About shared shelves" when the shelf can't be shown; signed out with no demo in the browser, Help on the landing page or the app's first screen loads the demo and runs the tour there. The tour's seven steps are in a new order (search, record, rail, compartment, add, Shelves & order, done) and leave the user's open record as it was.
- **Brass rail (November 25, 2026).** Dragging and letting go still picks the record. Also: before a record is found, the marker waits in brass at the left end; the arrow keys preview and Enter picks; tapping the mustard marker opens its record again; letters too narrow to name merge into range buttons; from 900 px the rail stays at the top while its shelves scroll.
- **Nameplates (November 25, 2026).** "Held by two small screws" is no longer always true: in compartments under 100 px wide the plate drops its screws and most of its padding, and the narrowest ones write ranges tight ("Ma–Mo"). The plate is now part of its compartment's tap target and its text part of the compartment's name, still with no button styling.
- **CD shelves (November 20, 2026).** Still true underneath: each row of 30 CDs is a compartment. But the app now draws and describes CD cube shelves in cubes: one opening per cube with its board, places like "row 2, column 1, bottom row of CDs", and "Rows of cubes" in the builder.
- **Suggested shelves (November 26, 2026).** Still true, and the biggest format now comes first (ties: LPs, singles, CDs); the map follows the user's shelf order.
- **Missing shelf (November 26, 2026).** Still true; the button is now step 3's main button in "Add a new record", and the map offers the same "Add a … shelf" for every format without a shelf, LPs included.
- **Landing page (November 26, 2026).** Still true, and the landing page and the app's first screen are now one start screen, with a line under the buttons that says what starting from scratch is; on phones the example shelf comes right after the buttons.
- **Start from scratch (November 21, 2026).** On phones the list of public collections opens inside the page. A record added by hand whose release Discogs says twice is gone leaves the shelf, with a notice.
- **User issues (November 26, 2026):**
  - "Record added" Undo now also brings back a record pushed off a full shelf, and the dialog stays open after adding, with its own Undo.
  - "Add a new record" also warns about another edition (same artist, title, and format group), with Show it.
  - The record that waited for a bigger shelf is dropped if you leave Shelves & order without generating; pressing the button again reopens the shelf already prepared; after six hours the record's title is dropped and the dialog reopens with a note.
  - The share card says the day and the time apart, "Update now" refreshes every record added by hand, and signed out the card offers "Sign up to share".
  - Automatic shelf names also follow a language switch in unsaved edits. A name the user typed that equals an automatic name in another language ("Studio") gets translated, as saved names already did.

## Skipped and why

**Dropped when the audit was synthesized:**

- Pre-filling "Then by: Title" for imported collections: it would change the recorded default sort. Only the explanatory hint was kept.
- "As they are now" as the simulator's default scenario: the 98% default is what makes the two methods differ, and the fair shows that comparison. The option stays.
- `@clerk/localizations` for Clerk's screens: a new dependency. A partial localization from the dictionaries was built instead; you can still approve the package.
- Snapping rail taps to a wide segment: superseded by the range buttons, which leave no rail target under 24 px.

**Skipped while implementing:**

- A "no shelf" notice after Generate map: the map's banners already say it, with the fix.
- A reload check for `?start=demo` based on the navigation type: it would misfire after a client-side link; removing the parameter from the address already covers reloads.
- A notice on later visits about an import that failed: the user saw the reason when it failed, and repeating it later would be stale.
- "Replace it with the demo collection" as the signed-in label on the landing page: marked as your call.
- Merging two tabs' writes in the browser demo: deletions would need tombstones; the storage listener keeps each tab current before its next change.
- Moving the summary line and tightening the search row on phones: after the single demo strip, the first row of cubes was already on the first screen.
- A hover bubble on the drawing when hovering the compartment list: the bubble follows the pointer, so it has nowhere sensible to go.
- LP, 7″, and CD filter chips in the Discogs search: each would cost more searches on the shared token, and the format line and shelf tag already tell them apart.
- Keeping neighbor labels on one line: at 390 px they would spill into the next column; the columns share rows (CSS subgrid) instead, so the labels line up.
- A 44 px tap area for three controls: the header's language select can't hold the invisible layer, Clerk's avatar belongs to Clerk, and a layer on "Data provided by Discogs" under the search results would take taps meant for the last result.
- Reusing artist aliases in the insertion, a memoization sweep, one SVG element per record with the map kept mounted, and parallel record fetches: little gain for the risk, or left for after the fair.
- A plural form for the "Demo ready" line: it only ever shows the fixed demo collection.
- Swipe to close phone sheets: the handles were removed instead.
- Clerk's purple default avatar: it's set in the Clerk Dashboard, not in code (Customization, then Avatars: initials, background #22302A, text #FBFAF6). For you to do by hand.
- Clerk's field edges in the app's input-line color: Clerk draws them with the same rule as its focus and error states, so overriding them would hide the red error ring.

**Refuted by the reviews' second pass, kept as they are:**

- Spanish "disco sacado / discos sacados" (it avoids a clash with "fuera de la repisa") and the header's "Entrar" next to Clerk's "Inicia sesión".
- Portuguese "pausou" (correct Brazilian Portuguese) and "cubo" next to "nicho" (a CD cube holds two nichos, so "Linhas de nichos" would miscount).
- The locator drawn over the count badge: not a bug (an option is listed in the map's decisions).

**Not changed after the full end-to-end run:**

- One test hit a database statement timeout while saving the demo shelves to a new account. The database was slow at that moment (the RLS script ran at the same time); the app recovers with Try again, and an automatic retry is your call (see Reliability, item 10).

## Follow-ups

Still open, deduplicated.

**Data and sync**

- A migration that clamps `collections.last_synced_at` (at most a day back) and `records.synced_at` (never in the future) in the database, so a device clock that's badly off can't move them; or a purge that judges activity by import jobs. Today the floor is applied in code, and in the browser it uses the device's clock.
- When both a save's answer and the check after it are lost, the outcome stays unknown. An idempotency token on `save_setup` (a migration) would let the app ask.
- A first import (not a replacement) that stops halfway still leaves its rows.
- Imported records a sync didn't see because pages shifted keep their older data and don't lower the sync time.
- Two tabs of one account can step the same refresh and fetch the same releases twice.
- From before the branch: a sync resumed after the collection shrank below its next page fails as "user not found" (Discogs answers 404 for a page out of range); and a replacement left running for hours keeps background syncs refused in tabs on other devices until a visit restarts it.
- The "records you added left your shelf" count only covers sync steps the same tab ran; storing it on the job would let any tab, or the next visit, say it.
- Nothing tells the owner when a sync ended with some records added by hand left as they were because Discogs kept refusing.
- An import that resumes after the page was hidden for hours goes on with its old job (the server stamps it from its start, so the next check syncs again).
- Generate map's own steps run several database calls without checking the account between them; a sign-in in that second would mostly fail row-level security.
- On a device whose clock is more than 10 minutes off, "Add a new record" fetches the release again on every Add.
- Page notices that name a record have no six-hour limit.
- The demo's refill wait could use Discogs' own wait, now that the status crosses the cache.
- Check the cache-aware limits on Vercel: they rely on the in-memory "use cache" handler running in the same instance as the route. If production differs, the strict limits apply (no regression, less benefit).

**Interface**

- The tour's spotlight is measured again only on scroll and resize, so a banner appearing during the tour leaves it framing the old spot.
- Two ✕ buttons still drop focus when their banner goes: the demo strip's and the spread hint's.
- From before the branch: an Undo inside "Add a new record" that fails says so only in the page notice behind the dialog; and the notice's Undo for "Record added" closes the card before the removal is confirmed.
- The rail marker keeps focus after Enter picks a record (the one keyboard pick that doesn't move focus to the card).
- Closing the record sheet on a phone has no end-to-end test on a shared shelf (the owner's app has one).
- "Try:" adds about 200 px above the map on phones; it could show only on someone else's shelf, or list fewer artists.
- Rows put back from the list of records taken out stay until you leave the map tab; a dismiss button could help.
- The tracklist's "loads in a few seconds" can mean up to a minute when a visitor really used up the limit.
- The simulator always says "100 purchases", though a small collection replays fewer (the verdict gives the real number).
- From before the branch: labels with leading punctuation ("[PIAS] Recordings") sort before digits but show their first letter on the plate.
- When Clerk can't load, the landing page shows only the two reason lines, while the app also shows a banner.
- The signed-in share card's link field mixes two size classes; a small-field variant would make it deterministic.
- The header's language selector is 14 px, so tapping it on an iPhone may zoom the page.
- A shorter thickness label ("Count double albums by their number of discs") is a one-line change if you prefer it.
- If opening a compartment still feels slow on phones with big collections: stable props and `memo(MapView)`, then the SVG restructure.

**Other**

- The Portuguese needs a native speaker's review; Ale reviews the Spanish (the list is below).
- Clerk's Manage account window, password reset, and the avatar's alt text stay in English.
- Run `/security-review` on the final branch before the PR, as CLAUDE.md asks; the review in `docs/security-pass.md` covered the branch through commit `fcd775d`.
- Turbopack's persistent build cache once served stale CSS for `globals.css`. After a deploy, check that a focused sheet has no dark frame.
- In production the CSP reports `script-src eval` once per page, from zod v4's speed probe. It's harmless; `z.config({ jitless: true })` would silence it.
- `--text-xl` is unset in the tokens: use `text-lg` (20 px) or `text-2xl` (24 px).

## Strings to review

Every string below is new or changed in `src/i18n/es.json` on this branch. Ale reviews the Spanish. The same keys changed in `pt.json`, and all of the Portuguese needs a native speaker's review; the agents flagged "alterações", "intervalo", "on-line", "Compacto", and "até sábado à 1:30" in particular. To see both files side by side with `main`: `git diff main -- src/i18n/es.json src/i18n/pt.json`.

<details>
<summary>Page titles (`meta`): 1 string, 1 changed</summary>

- `meta.pitch` (changed): Arma tu repisa real, compartimiento por compartimiento. La app calcula dónde está cada disco, así que nunca los ubicas uno por uno.

</details>

<details>
<summary>Header (`header`): 1 string, 1 changed</summary>

- `header.signIn` (changed): Entrar

</details>

<details>
<summary>Landing page (`landing`): 2 strings, 2 changed</summary>

- `landing.heroCaption` (changed): Cada compartimiento muestra sus letras y qué tan lleno está. Busca un disco y la app te muestra el compartimiento, a qué distancia de la izquierda está y los discos de cada lado.
- `landing.aboutDiscogs` (changed): {discogs} es la base de datos de música más grande de internet, donde muchos coleccionistas registran sus discos. Si tu colección está ahí y es pública, impórtala con tu usuario de Discogs.

</details>

<details>
<summary>Start from scratch (`zero`): 3 strings</summary>

- `zero.note`: Empezar de cero: una repisa vacía donde agregas tus discos uno por uno. Primero vas a crear una cuenta gratis, así queda guardada.
- `zero.noteSignedIn`: Empezar de cero: una repisa vacía donde agregas tus discos uno por uno.
- `zero.unavailable`: Para empezar de cero necesitas una cuenta gratis, y en este momento no se pueden crear cuentas. Vuelve a intentarlo más tarde.

</details>

<details>
<summary>Discogs username field (`importForm`): 3 strings, 1 changed</summary>

- `importForm.placeholder` (changed): Por ejemplo, coleccionista
- `importForm.helpSignedIn`: Tu colección tiene que ser pública en Discogs.
- `importForm.unavailable`: Para importar necesitas una cuenta gratis, y en este momento no se pueden crear cuentas. Vuelve a intentarlo más tarde.

</details>

<details>
<summary>Import progress (`importing`): 3 strings</summary>

- `importing.page`: Página {page} de {pages}
- `importing.retrying`: Se perdió la conexión. Reintentando…
- `importing.lost`: Se cortó la conexión. No se perdió nada: esto sigue cuando vuelvas a estar en línea, o la próxima vez que abras {app}.

</details>

<details>
<summary>Collection card (`collection`): 10 strings, 3 changed</summary>

- `collection.importOwn` (changed): Mejor importa tu propia colección de Discogs
- `collection.confirmTitle` (changed): ¿Reemplazar tu colección por la colección de Discogs de “{username}”?
- `collection.confirmDemoTitle` (changed): ¿Reemplazar tu colección por la colección de demostración?
- `collection.confirmLoseShelves`: Se reemplazan tus repisas.
- `collection.confirmLoseAdded`
  - one: Se borran tu {count} disco agregado a mano y tus repisas, y esto no se puede deshacer.
  - other: Se borran tus {count} discos agregados a mano y tus repisas, y esto no se puede deshacer.
- `collection.confirmLoseAll`
  - one: Se reemplazan tu {count} disco y tus repisas, incluidos los discos que agregaste a mano.
  - other: Se reemplazan tus {count} discos y tus repisas, incluidos los discos que agregaste a mano.
- `collection.confirmNextDiscogs`: Vas a armar tus repisas de nuevo para la colección nueva.
- `collection.confirmNextDemo`: La demostración trae sus propias repisas.
- `collection.confirmNextZero`: Vas a empezar con una repisa vacía.
- `collection.confirmDiscogs`: Nada cambia en Discogs.

</details>

<details>
<summary>Errors (`errors`): 15 strings</summary>

- `errors.offline`: No hay conexión a internet. Revisa tu red y vuelve a intentarlo.
- `errors.offlineSave`: No hay conexión, así que no se guardó nada. Vuelve a intentarlo.
- `errors.signedOut`: Tu sesión terminó. Vuelve a iniciar sesión para seguir.
- `errors.tooMany`: Demasiadas solicitudes seguidas. Espera un momento y vuelve a intentarlo.
- `errors.discogsBusy`: Discogs está ocupado en este momento. Vuelve a intentarlo en un minuto.
- `errors.userNotFound`: No encontramos el usuario de Discogs “{username}”. Revisa cómo está escrito.
- `errors.private`: La colección de “{username}” no es pública. Hazla pública en la configuración de privacidad de Discogs y vuelve a intentarlo.
- `errors.invalidImport`: Esta importación no pudo seguir. Vuelve a empezarla.
- `errors.releaseNotFound`: Esa edición ya no está en Discogs.
- `errors.tooManySearches`: Demasiadas búsquedas seguidas. Espera unos segundos y vuelve a intentarlo.
- `errors.tooManySearchesRetrying`: Demasiadas búsquedas seguidas. Volvemos a intentarlo en unos segundos…
- `errors.demoBusy`: Mucha gente está probando la demostración en este momento. Volvemos a intentarlo en unos segundos…
- `errors.tooBig`: Esta colección es demasiado grande para {app}: una cuenta puede tener hasta 25.000 discos.
- `errors.collectionChanged`: Tu colección cambió en otra pestaña o en otro dispositivo. Vuelve a cargar la página para verla.
- `errors.importReplaced`: Empezó otra importación en otra pestaña o en otro dispositivo, así que esta se detuvo.

</details>

<details>
<summary>Clerk sign-up, sign-in and account menu (`clerk`): 42 strings</summary>

- `clerk.signUpTitle`: Crea tu cuenta
- `clerk.signUpSubtitle`: Guarda tu repisa y ábrela desde cualquier dispositivo.
- `clerk.haveAccount`: ¿Ya tienes una cuenta?
- `clerk.signInLink`: Inicia sesión
- `clerk.signInTitle`: Inicia sesión en {app}
- `clerk.signInSubtitle`: ¡Hola de nuevo! Inicia sesión para continuar.
- `clerk.noAccount`: ¿No tienes una cuenta?
- `clerk.signUpLink`: Crea una
- `clerk.passwordTitle`: Escribe tu contraseña
- `clerk.passwordSubtitle`: Escribe la contraseña de tu cuenta.
- `clerk.otherMethod`: Usar otro método
- `clerk.continueWith`: Continuar con {provider}
- `clerk.lastUsed`: Usado la última vez
- `clerk.or`: o
- `clerk.emailLabel`: Correo electrónico
- `clerk.emailPlaceholder`: Escribe tu correo electrónico
- `clerk.passwordLabel`: Contraseña
- `clerk.passwordPlaceholder`: Escribe tu contraseña
- `clerk.newPasswordPlaceholder`: Crea una contraseña
- `clerk.passwordRules.prefix`: Tu contraseña debe tener
- `clerk.passwordRules.minLength`: {length} caracteres o más
- `clerk.passwordRules.maxLength`: menos de {length} caracteres
- `clerk.passwordRules.number`: un número
- `clerk.passwordRules.lowercase`: una letra minúscula
- `clerk.passwordRules.uppercase`: una letra mayúscula
- `clerk.passwordRules.special`: un carácter especial
- `clerk.passwordRules.good`: Tu contraseña cumple con todos los requisitos.
- `clerk.passwordRules.tooShort`: Tu contraseña es demasiado corta.
- `clerk.showPassword`: Mostrar la contraseña
- `clerk.hidePassword`: Ocultar la contraseña
- `clerk.forgotPassword`: ¿Olvidaste tu contraseña?
- `clerk.continue`: Continuar
- `clerk.manageAccount`: Administrar cuenta
- `clerk.signOut`: Cerrar sesión
- `clerk.openMenu`: Abrir el menú de tu cuenta
- `clerk.closeMenu`: Cerrar el menú de tu cuenta
- `clerk.errors.notFound`: No encontramos tu cuenta.
- `clerk.errors.wrongPassword`: La contraseña no es correcta. Inténtalo de nuevo o usa otro método.
- `clerk.errors.emailTaken`: Ese correo electrónico ya tiene una cuenta. Prueba con otro.
- `clerk.errors.emailInvalid`: Escribe un correo electrónico válido.
- `clerk.errors.breachedPassword`: Esta contraseña apareció en una filtración de datos y no se puede usar. Prueba con otra.
- `clerk.errors.breachedPasswordSignIn`: Esta contraseña apareció en una filtración de datos y no se puede usar. Restablece tu contraseña.

</details>

<details>
<summary>Map (`map`): 6 strings, 3 changed</summary>

- `map.places` (changed)
  - one: {count} lugar
  - other: {count} lugares
- `map.openCompartment` (changed): {place}: {plate} ({range}), {holds}. Abrir el compartimiento
- `map.openCompartmentRange`: {place}: {range}, {holds}. Abrir el compartimiento
- `map.openEmpty` (changed): {place}, vacío, {holds}. Abrir el compartimiento
- `map.compartmentHolds`
  - one: {held} de {count} disco
  - other: {held} de {count} discos
- `map.shelfSection`: {name}, sección {section}

</details>

<details>
<summary>Places (`place`): 4 strings, 1 changed</summary>

- `place.fromTop` (changed): nivel {n} desde arriba
- `place.topRow`: fila de CD de arriba
- `place.bottomRow`: fila de CD de abajo
- `place.inCube`: {place}, {which}

</details>

<details>
<summary>Brass rail (`rail`): 3 strings, 2 changed</summary>

- `rail.label` (changed): Los {media} de {first} a {last}
- `rail.rangeGo`
  - one: De {first} a {last}: {count} disco. Ir a donde empieza
  - other: De {first} a {last}: {count} discos. Ir a donde empiezan
- `rail.marker` (changed): Disco en el riel: arrástralo y suéltalo, o usa las flechas y presiona Enter, para elegir otro

</details>

<details>
<summary>Compartment view (`compartment`): 1 string, 1 changed</summary>

- `compartment.places` (changed)
  - one: {held} de {count} lugar
  - other: {held} de {count} lugares

</details>

<details>
<summary>Collection search (`search`): 3 strings</summary>

- `search.count`
  - one: {count} resultado
  - other: {count} resultados
- `search.more`
  - one: Mostrando {shown} de {count}. Escribe más del nombre o del título para afinar la búsqueda.
  - other: Mostrando {shown} de {count}. Escribe más del nombre o del título para afinar la búsqueda.
- `search.outsideSections`: Fuera del mapa: no hay repisa para los discos fuera de {sections}

</details>

<details>
<summary>Record card (`record`): 10 strings, 1 changed</summary>

- `record.outsideSections.lp`: Ninguna repisa guarda LP fuera de {sections}. Pon la sección de una repisa de LP en “Todo lo demás”.
- `record.outsideSections.single`: Ninguna repisa guarda singles fuera de {sections}. Pon la sección de una repisa de singles en “Todo lo demás”.
- `record.outsideSections.cd`: Ninguna repisa guarda CD fuera de {sections}. Pon la sección de una repisa de CD en “Todo lo demás”.
- `record.announce`: {title}: {place}, disco {index} de {total}
- `record.announceOff`: {title}: {reason}
- `record.tracklistWaiting`: Demasiadas listas de canciones en un minuto; esta se carga en unos segundos.
- `record.emptyText` (changed): Busca un artista o un título para ver dónde está un disco, los discos de cada lado y su lista de canciones. Toca o haz clic en un compartimiento para ver qué hay adentro.
- `record.try`: Prueba:
- `record.random`: Muéstrame un disco al azar
- `record.removeConfirmScratch`: ¿Quitar “{title}” de tu colección? Su lugar en la repisa queda libre.

</details>

<details>
<summary>Temporary places (`temp`): 9 strings, 6 changed</summary>

- `temp.takenOut` (changed): Lo sacaste: {location}. Su lugar en la repisa queda reservado.
- `temp.backHere`: De vuelta en la repisa: {place}.
- `temp.outBanner` (changed): Fuera de la repisa: {location}.
- `temp.outHint` (changed): Su lugar queda reservado. Cuando vuelva, ponlo en {place}, entre los discos de cada lado.
- `temp.outHintGuest`: Se devuelve a {place}.
- `temp.suggestions.gigBag` (changed): Bolso de DJ
- `temp.panelTitle` (changed)
  - one: {count} disco sacado
  - other: {count} discos sacados
- `temp.allBack`: Todos los discos volvieron a la repisa
- `temp.searchOut` (changed): {location}. Su lugar: {place}

</details>

<details>
<summary>Add a new record (`add`): 21 strings, 1 changed</summary>

- `add.searchLabelScratch`: Busca un disco que tienes o que acabas de comprar, por artista y título.
- `add.searchPlaceholder` (changed): Por ejemplo, Miles Davis Kind of Blue
- `add.expired`: Lo que encontraste en Discogs tenía más de seis horas, así que se borró. Vuelve a buscar.
- `add.tag.lp`: LP
- `add.tag.single`: Single
- `add.tag.cd`: CD
- `add.between`: Entre {left} y {right}.
- `add.after`: Justo después de {left}.
- `add.before`: Justo antes de {right}.
- `add.neighbor`: “{title}” de {artist}
- `add.overflowNamed`
  - one: Si lo agregas, “{title}” queda fuera de tus repisas.
  - other: Si lo agregas, {count} discos quedan fuera de tus repisas.
- `add.addAnyway`: Agregarlo de todos modos
- `add.alreadyEdition`: Ya tienes “{title}” de {artist} (quizás otra edición), en {place}. Agrégalo solo si es otra copia.
- `add.alreadyEditionOff`: Ya tienes “{title}” de {artist} (quizás otra edición). Agrégalo solo si es otra copia.
- `add.showIt`: Mostrarlo
- `add.addedIn`: Agregaste “{title}” en {place}.
- `add.addedOff`: Agregaste “{title}”, pero no está en la repisa: no hay lugar.
- `add.addedFits`: Solo ponlo en su lugar: 1 movimiento.
- `add.addedMoves`
  - one: {count} movimiento por hacer.
  - other: {count} movimientos por hacer.
- `add.addedPushedOff`
  - one: “{title}” ya no cabe en tus repisas.
  - other: {count} discos ya no caben en tus repisas.
- `add.refreshFailed`: No se pudieron traer de Discogs los datos actuales de este disco, así que no se agregó. Vuelve a intentarlo en un minuto.

</details>

<details>
<summary>Shelves & order (`builder`): 50 strings, 14 changed</summary>

- `builder.room`: Espacio en las repisas
- `builder.namesNeeded`: Cada repisa necesita un nombre.
- `builder.unsaved`: Cambios sin guardar: genera el mapa para guardarlos.
- `builder.discardTitle`: ¿Descartar tus cambios en las repisas?
- `builder.discard`: Descartar
- `builder.keepEditing`: Seguir editando
- `builder.willChangeNone`: Ningún disco va a cambiar de compartimiento.
- `builder.moveThem`: Vas a tener que mover estos discos en tu repisa real.
- `builder.willPlaceNone`: Todavía no hay discos: tu repisa se va a guardar, lista para tu primer disco.
- `builder.noShelf.lp`
  - one: {count} LP no tiene repisa de LP, así que queda fuera del mapa.
  - other: {count} LP no tienen repisa de LP, así que quedan fuera del mapa.
- `builder.noShelf.single`
  - one: {count} single (7″) no tiene repisa de singles, así que queda fuera del mapa.
  - other: {count} singles (7″) no tienen repisa de singles, así que quedan fuera del mapa.
- `builder.noShelf.cd`
  - one: {count} CD no tiene repisa de CD, así que queda fuera del mapa.
  - other: {count} CD no tienen repisa de CD, así que quedan fuera del mapa.
- `builder.outsideSections.lp`
  - one: {count} LP fuera de {sections} no tiene repisa: pon la sección de una repisa de LP en “Todo lo demás”.
  - other: {count} LP fuera de {sections} no tienen repisa: pon la sección de una repisa de LP en “Todo lo demás”.
- `builder.outsideSections.single`
  - one: {count} single fuera de {sections} no tiene repisa: pon la sección de una repisa de singles en “Todo lo demás”.
  - other: {count} singles fuera de {sections} no tienen repisa: pon la sección de una repisa de singles en “Todo lo demás”.
- `builder.outsideSections.cd`
  - one: {count} CD fuera de {sections} no tiene repisa: pon la sección de una repisa de CD en “Todo lo demás”.
  - other: {count} CD fuera de {sections} no tienen repisa: pon la sección de una repisa de CD en “Todo lo demás”.
- `builder.saveFailed`: No se pudieron guardar tus repisas. Tus cambios siguen aquí: vuelve a intentarlo.
- `builder.cardLine` (changed)
  - one: {media}, {count} compartimiento
  - other: {media}, {count} compartimientos
- `builder.cardLineCubes`
  - one: {media}, {count} cubo
  - other: {media}, {count} cubos
- `builder.cardSection`: {line}, sección {section}
- `builder.removedShelf`: Quitaste “{name}”.
- `builder.nameMissing`: Ponle un nombre a esta repisa.
- `builder.holdsLabel` (changed): Tipo de disco
- `builder.cubeRows`: Filas de cubos
- `builder.freeSpace` (changed): Espacio libre
- `builder.freeSpaceHint`: Lugar que queda libre para los discos que agregues después.
- `builder.readIt` (changed): Orden de llenado
- `builder.thisHolds.lp`
  - one: En esta repisa cabe {count} LP
  - other: En esta repisa caben {count} LP
- `builder.thisHolds.single`
  - one: En esta repisa cabe {count} single
  - other: En esta repisa caben {count} singles
- `builder.thisHolds.cd`
  - one: En esta repisa cabe {count} CD
  - other: En esta repisa caben {count} CD
- `builder.thisHoldsPlaces`
  - one: Esta repisa tiene {count} lugar
  - other: Esta repisa tiene {count} lugares
- `builder.arithmetic` (changed)
  - one: {open} compartimiento × {capacity}
  - other: {open} compartimientos × {capacity}
- `builder.arithmeticMixed` (changed)
  - one: {open} compartimiento, {overrides}
  - other: {open} compartimientos, {overrides}
- `builder.ownCapacity`
  - one: {count} con su propia capacidad
  - other: {count} con su propia capacidad
- `builder.fill` (changed)
  - one: {media}: tu {count} disco llenaría el {pct}% de {places}
  - other: {media}: tus {count} discos llenarían el {pct}% de {places}
- `builder.fillTaken`
  - one: {media}: tu {count} disco ocupa {taken}, el {pct}% de {total}
  - other: {media}: tus {count} discos ocupan {taken}, el {pct}% de {total}
- `builder.fillEmpty`
  - one: {media}: {count} lugar, libre por ahora
  - other: {media}: {count} lugares, todos libres por ahora
- `builder.fillNoShelf` (changed)
  - one: {media}: tu {count} disco todavía no tiene repisa
  - other: {media}: tus {count} discos todavía no tienen repisa
- `builder.wontFit` (changed)
  - one: {count} disco no va a caber con {slack}% de espacio libre. Agrega compartimientos o sube la capacidad.
  - other: {count} discos no van a caber con {slack}% de espacio libre. Agrega compartimientos o sube la capacidad.
- `builder.wontFitPlaces`
  - one: Te falta {count} lugar para dejar {slack}% de espacio libre. Agrega compartimientos o sube la capacidad.
  - other: Te faltan {count} lugares para dejar {slack}% de espacio libre. Agrega compartimientos o sube la capacidad.
- `builder.tapBlock` (changed): Bloquear
- `builder.tapCapacity` (changed): Cambiar capacidad
- `builder.flowNumber`: número {n} en el orden
- `builder.tiesYear`: El año es el de tu edición en Discogs, así que una reedición de 2019 se ordena como 2019.
- `builder.tiesTitle`: Para mantener juntas todas las ediciones de un álbum, agrega {thenBy}: {title}.
- `builder.thickness` (changed): Contar los discos dobles y los box sets por su cantidad de discos (un LP doble ocupa dos lugares)
- `builder.sectionNoRest`: No queda ninguna repisa de este formato para todo lo demás.
- `builder.newShelfReady` (changed): Tu repisa nueva está abierta aquí. Ajústala si hace falta y genera el mapa: “{title}” se vuelve a abrir para que lo agregues.
- `builder.newShelfReadyNoRecord`: Tu repisa nueva está abierta aquí. Ajústala si hace falta y genera el mapa.
- `builder.grownShelfReady` (changed): Tu repisa más grande está abierta aquí. Ajústala si hace falta y genera el mapa: “{title}” se vuelve a abrir para que lo agregues.
- `builder.grownShelfReadyNoRecord`: Tu repisa más grande está abierta aquí. Ajústala si hace falta y genera el mapa.

</details>

<details>
<summary>Purchase simulator (`simulator`): 13 strings, 9 changed</summary>

- `simulator.text` (changed)
  - one: Repite {count} compra en tu colección de dos maneras: empujando discos hacia adelante para hacer lugar, o con menos movimientos, desplazando discos hacia el lugar libre más cercano, adelante o atrás. La app usa la de menos movimientos.
  - other: Repite {count} compras en tu colección de dos maneras: empujando discos hacia adelante para hacer lugar, o con menos movimientos, desplazando discos hacia el lugar libre más cercano, adelante o atrás. La app usa la de menos movimientos.
- `simulator.saved`: Usa tus repisas guardadas.
- `simulator.naive` (changed): Empujar hacia adelante
- `simulator.minimum` (changed): Menos movimientos
- `simulator.purchases`
  - one: {count} compra
  - other: {count} compras
- `simulator.fewer` (changed)
  - one: {scenario}, en {purchases} la app mueve {count} disco menos que empujando hacia adelante.
  - other: {scenario}, en {purchases} la app mueve {count} discos menos que empujando hacia adelante.
- `simulator.more`
  - one: {scenario}, en {purchases} la app mueve {count} disco más que empujando hacia adelante.
  - other: {scenario}, en {purchases} la app mueve {count} discos más que empujando hacia adelante.
- `simulator.same` (changed)
  - one: {scenario}, {count} compra mueve la misma cantidad de discos de las dos maneras.
  - other: {scenario}, {count} compras mueven la misma cantidad de discos de las dos maneras.
- `simulator.none`
  - one: {scenario}, {count} compra entra directo de las dos maneras: el espacio libre la absorbe.
  - other: {scenario}, {count} compras entran directo de las dos maneras: el espacio libre las absorbe.
- `simulator.details` (changed): Entraron directo, sin mover otro disco: {naiveDirect} empujando hacia adelante, {minimumDirect} con menos movimientos. Más movimientos en una sola compra: {naiveWorst} y {minimumWorst}.
- `simulator.howFull` (changed): Cuánto se llenan tus repisas
- `simulator.fullPct` (changed): Al {pct}% después de comprar
- `simulator.scenarioFull` (changed): Con repisas que terminan llenas al {pct}%

</details>

<details>
<summary>Share card (`share`): 6 strings, 2 changed</summary>

- `share.signUp` (changed): Los invitados solo pueden ver una repisa guardada en una cuenta.
- `share.signUpButton`: Crear cuenta para compartir
- `share.untilToday`
  - one: Los invitados pueden ver tu repisa hasta la {time}.
  - other: Los invitados pueden ver tu repisa hasta las {time}.
- `share.untilDay`
  - one: Los invitados pueden ver tu repisa hasta el {day} a la {time}.
  - other: Los invitados pueden ver tu repisa hasta el {day} a las {time}.
- `share.untilWhy`: Los datos de Discogs deben tener menos de seis horas, y actualizarla da seis horas más.
- `share.expired` (changed): Los invitados no pueden ver tu repisa ahora: los datos de Discogs tienen más de seis horas. Actualízala para que se vuelva a ver.

</details>

<details>
<summary>Shared shelf (`guest`): 4 strings, 1 changed</summary>

- `guest.stale` (changed): Esta repisa no se actualizó en las últimas seis horas, así que no se puede mostrar ahora. Vuelve a verse cuando su dueño abra {app}.
- `guest.searchPlaceholder`: Busca un artista o un título en esta repisa
- `guest.helpTitle`: Sobre las repisas compartidas
- `guest.helpText`: Alguien compartió su repisa de discos contigo, para que veas dónde está cada disco y dónde se devuelve, sin cuenta. El enlace funciona mientras su dueño no lo desactive y su colección esté al día.

</details>

<details>
<summary>Guided tour (`tour`): 5 strings, 2 changed</summary>

- `tour.steps.rail.text` (changed): Toda la colección de principio a fin. Toca o haz clic en {part} para ir ahí. Arrastra el marcador y suéltalo para abrir el disco que está en ese lugar, o usa las flechas y presiona Enter. Mientras no elijas un disco, el marcador es de latón y espera al principio del riel.
- `tour.steps.compartment.text` (changed): Cada compartimiento muestra su rango. Toca o haz clic en uno para ver los discos que tiene.
- `tour.railPart.letter`: una letra
- `tour.railPart.genre`: un género
- `tour.railPart.decade`: una década

</details>

<details>
<summary>App screens and banners (`app`): 16 strings, 5 changed</summary>

- `app.demoReadyHere`: {ready} Vive solo en este navegador.
- `app.buildText` (changed)
  - one: {count} disco importado. Elige tus muebles y tu orden, y la app calcula dónde va cada disco.
  - other: {count} discos importados. Elige tus muebles y tu orden, y la app calcula dónde va cada disco.
- `app.unsavedMark`: (cambios sin guardar)
- `app.lpsWithoutShelf`
  - one: {count} LP todavía no tiene repisa de LP.
  - other: {count} LP todavía no tienen repisa de LP.
- `app.seeMoves` (changed): Ver movimientos
- `app.hideMoves` (changed): Ocultar movimientos
- `app.moveIn`: {record}: va en {to}
- `app.moveOff`: {record}: sale de {from} y queda fuera de las repisas (no hay lugar)
- `app.singlesOff` (changed)
  - one: {count} single (7″) queda fuera del mapa: los singles van en una repisa propia.
  - other: {count} singles (7″) quedan fuera del mapa: los singles van en una repisa propia.
- `app.toolsText` (changed): El enlace para compartir y los cambios en tu colección se guardan al instante; no necesitan “Generar el mapa”.
- `app.spreadHint`: ¿Estás agregando discos que ya tienes? Cuando termines, “Generar el mapa” en Repisas y orden los reparte en tus repisas con el espacio libre que elegiste.
- `app.spreadHintGo`: Ir a Repisas y orden
- `app.updatingPage`: Actualizando desde Discogs: página {page} de {pages}
- `app.updatingRetrying`: Actualizando desde Discogs: se perdió la conexión, reintentando…
- `app.authUnavailable`: Iniciar sesión no está disponible en este momento, así que esta demostración se queda en este navegador. Vuelve a intentarlo más tarde para crear una cuenta o iniciar sesión.
- `app.demoUnavailable`: La demostración no está disponible en este momento

</details>

<details>
<summary>Notices (`notices`): 15 strings, 5 changed</summary>

- `notices.demoReady` (changed): Demostración lista: {lps} LP y {cds} CD.
- `notices.placeFailed` (changed): No se pudieron ubicar los discos nuevos. Genera el mapa de nuevo para incluirlos.
- `notices.replaceFailedNamed`: {message} Tu colección actual no cambió.
- `notices.mapUpdatedNone`: Mapa actualizado: ningún disco cambió de compartimiento.
- `notices.mapUndone`: Deshecho: el mapa quedó como estaba.
- `notices.mapUndoneWithNew`: Deshecho: el mapa quedó como estaba. {placed}
- `notices.mapUndoFailed`: No se pudo deshacer el cambio en el mapa. Vuelve a intentarlo.
- `notices.addedOffShelf`: Disco agregado, pero no está en la repisa: no hay lugar. Agranda una repisa en Repisas y orden para ubicarlo.
- `notices.addedPushedOff`
  - one: Disco agregado. “{title}” ya no cabe en tus repisas.
  - other: Disco agregado. {count} discos ya no caben en tus repisas.
- `notices.demoReadySingles` (changed): Demostración lista: {lps} LP, {singles} singles y {cds} CD.
- `notices.replacedDemo` (changed): La colección de demostración reemplazó a la anterior.
- `notices.replaceDemoFailed` (changed): No se pudo cargar la colección de demostración en este momento. Tu colección actual no cambió.
- `notices.removedScratch`: “{title}” salió de tu repisa. Ningún otro disco se movió.
- `notices.syncPaused`: Se cortó la conexión, así que la actualización desde Discogs se pausó. Sigue sola cuando vuelva la conexión.
- `notices.addedGone`
  - one: Un disco que agregaste ya no está en Discogs, así que salió de tu repisa.
  - other: {count} discos que agregaste ya no están en Discogs, así que salieron de tu repisa.

</details>

## How to test

### Commands

```bash
npm run test       # Vitest: 658 tests in 79 files
npm run build
npm run lint
npm run test:rls   # 47 checks against the real database (needs .env.local)
npx playwright test --project=desktop   # about 12 minutes, one worker
npx playwright test --project=mobile    # about 5 minutes (Pixel 7)
npm run test-users                      # counts Clerk test users; add -- --delete when e2e users pass about 40
```

Playwright reuses the dev server on port 3000 (or starts one). `core-task`, `flows`, `screens`, and `start-from-scratch` call the real Discogs API, and the specs that sign up Clerk test users are `core-task`, `flows`, `keep-alive`, `saving`, `start`, `start-from-scratch`, `switching`, and `v2`. The rest load the demo from the server's cache, seed it in the browser, or mock the Discogs routes. Don't run `npm run test:rls` or `npm run test-users -- --delete` while the end-to-end suite runs: the extra load on the free database made a save time out once.

New specs on this branch, by what they cover:

| Spec | What it checks |
| --- | --- |
| `access` | Dialogs, Escape, focus coming back, reduced motion, tap targets, contrast, accessible names |
| `add-record` | Add a new record: moves told truthfully, another edition, the dialog staying open, Undo, six-hour clearing, server time, focus |
| `builder` | Shelf cards, Room on the shelves, thickness, sort hint, focus, the phone layout, kept edits, the simulator, the discard question |
| `errors` | Errors in the user's language, the busy demo, offline |
| `freshness` | The six-hour rule in open tabs; the browser demo refreshing records added by hand |
| `keep-alive` | Leaving the app and coming back by the brand link and Back; Help twice; the landing page's links after visiting the app |
| `map` | CD cubes, the found record's locator, the shelf order on the map |
| `record-card` | The card's actions, Put it back, the tracklist cache and its busy retry, "Try:", the guest's out line, the locator |
| `saving` | Saves whose answer is lost, the locked Recompute sheet, a demo Undo after signing in |
| `search-rail` | Search in shelf order, the rail's ranges and marker, keyboard picks, off-map reasons |
| `shelves` | Shelves & order keeps and reports the user's work; "Add a CD shelf" twice |
| `start` | The start screen, the header at 320 px, the list of public collections, Clerk in each language, page titles |
| `switching` | Pending imports, Clerk not loading, two demo tabs |
| `visual` | One dialog header, no focus frames, no sideways scroll at 320 to 390 px in three languages, search room |

### By hand, signed out

Start with a phone-sized window (390×844), then repeat the main steps at desktop size.

1. Open `/`. Read the start screen and press "Try the demo collection". The map loads without an account, with one demo strip and the first row of cubes on screen.
2. Before searching, the record card (or the row under the search on a phone) offers "Try:" with three artists and a random record. On the rail, the marker waits in brass at the left end.
3. Search "fito". The results are in shelf order; Escape closes them and a second Escape clears the text. Search again and press Enter on a result: focus lands on the card's heading, the drawing's marker points at the record, and "about N% in from the left" matches where the drawing shows it.
4. Tab to the rail, move with the arrow keys (the bubble names records), and press Enter to pick. Drag the marker and let go.
5. Look at the CD shelf (Studio): places read like "shelf 1 from the top, bottom row of CDs".
6. On a card, Take it out… to "Gig bag", then Put it back: the answer appears right under the buttons, and on a phone the sheet stays open.
7. Add a new record: search an album you know, look at a result's format, country, and catalog number, pick it, and add it. The dialog stays open with Undo and Show it; press Undo.
8. Shelves & order: change a number, switch to Map and back (the edit is kept and the tab has a dot), then press Cancel and choose Discard (you land on the map). Back in Shelves & order, move the Singles box up and press Generate map: the confirmation says "No record will change compartment." Press Recompute, then Undo on "Map updated". Press "Replay 100 purchases" and keep scrolling while it runs.
9. Press Help in the header: the tour has seven steps and puts your open record back at the end.
10. Switch to Español and Português and look at the same screens.

### By hand, signed in

1. Sign up from the landing page (with the language set to Español, the sign-up is in Spanish).
2. Import a public collection from the list under the username field (for example `wooda`). Progress counts pages. Turn the network off for a few seconds: "Connection lost. Retrying…", then it goes on.
3. Build the suggested shelves (the biggest format comes first) and generate the map.
4. Add a record by hand. In Shelves & order, open the share card, press "Update now", and open the guest link in a private window at phone size; press Help there.
5. Open a second tab and replace the collection with the demo there. Back in the first tab, it switches to the new collection quietly.
6. Leave `/app` with the brand link and come back with Back: the map, and any import that was running, go on.
