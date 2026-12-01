# How the layout algorithm works

This is the core of Record Organizer: given a collection, a sort order, and the shelves, it **computes** which compartment each record is in. The user never places records one by one. The code is in `src/lib/layout/` (pure TypeScript, no framework imports) and every rule below has a Vitest test next to it.

## 1. The pieces

- **Record:** artist, title, year, label, genre, and format group (LP, single, CD, or other).
- **Shelf (furniture):** a grid of `rows × cols` compartments, a default capacity, a traversal (by rows or by columns), a media (LPs, singles, or CDs), and a position in the room (`sort_index`).
- **Compartment:** a cell of the grid. It can be **blocked** (a turntable, speakers, a door) and can override the shelf's capacity.
- **Placement:** record → compartment. This is the physical state of the shelf, and it's stored. Order inside a compartment is not stored; it comes from the sort key.

LPs (12″ and 10″), singles (7″), and CDs are separate groups: each flows only through shelves of its own media, so a 7″ never sits on an LP shelf. Everything below runs once per group. The group comes from the Discogs formats: an explicit size wins (7″ is a single; 10″ and 12″ are LPs); with no size, a vinyl described exactly as Single or EP is a single and any other vinyl is an LP; with several formats, the largest size wins. Records of other formats (cassettes, files) are imported, so a sync can compare its count with Discogs', but they're never placed, counted, or shown.

## 2. The sort key (`sort.ts`, `normalize.ts`)

The user picks up to three levels from genre, artist, year, label, and title, for example genre → artist. After those levels come fixed tiebreakers, **artist → year → title → id**, so two different records never compare as equal. That makes the order **total** (any two records can be compared) and **stable** (the same input always gives the same order, whatever order the records came in).

Before comparing, values are normalized:

- **Discogs suffixes:** Discogs writes "Nirvana (2)" to tell apart two artists with the same name. We strip " (2)" for sorting and display.
- **Leading articles (optional, off by default):** with the option on, "The Beatles" files under B. The list is configurable: The, A, An, El, La, Los, Las, Le, Les, L'. An article is only removed if something follows it, so "The The" stays "The". With the option off, "The Beatles" files under T.
- **One artist, one name:** names that differ only by a leading article ("The Beatles" and "Beatles"), by case, or by accents are the same artist. If the collection has both spellings, every record of that artist sorts under the spelling **with** the article, so they all sit together under T. With articles ignored they already sit together under B. This is computed from the records being laid out (`artistAliases` in `normalize.ts`), so it only kicks in when both spellings are actually there.
- **Leading punctuation** is ignored ('"Weird Al" Yankovic' files under W).
- **Several artists:** we keep the first one.
- **No genre:** treated as "No genre". **No year:** sorts after every known year.

Strings are compared with `Intl.Collator('en', { sensitivity: 'base', numeric: true })`: uppercase and lowercase are equal, accents are ignored ("Élan" = "Elan"), and numbers compare as numbers ("Vol 2" before "Vol 10").

## 3. Traversal (`traversal.ts`)

A sorted list is one-dimensional, but shelves are grids. Traversal is the reading order that turns the grid into a line of compartments:

- Shelves go in their `sort_index` order (living room, then studio).
- **By rows:** left to right, then the next row down, like reading. Natural for wide shelves.
- **By columns:** top to bottom, then the next column. Natural for towers.
- Blocked compartments are skipped.

The result is a numbered list of available compartments: 0, 1, 2… We call that number the compartment's **traversal index**.

## 4. The two invariants

1. **Contiguity:** walking the collection in sort order, the traversal index never goes down. In plain words, each compartment holds one continuous range ("A – Bea"), and you never have to jump back to a previous compartment.
2. **Capacity:** after the initial layout, no compartment holds more than its capacity. If the collection doesn't fit, the app says how many records are left over; it never drops them silently.

## 5. Initial layout (`initial.ts`)

The sorted collection is cut into consecutive runs, one per compartment in traversal order. Contiguity is automatic, because we hand out the sorted list in order. The question is how long each run should be.

The naive answer is to fill each compartment to the top before moving on. Then all the free space ends up at the end of the shelf, and the first purchase that belongs in "A" pushes every record after it. Instead we **spread the free space over the whole shelf**, the way a librarian leaves a little room at the end of each shelf. This is the idea behind *library sort* (gapped insertion sort): gaps left everywhere make later insertions cheap.

Concretely, every compartment gets an **effective capacity** = capacity × (1 − slack). With 80 records per cube and 10% slack, that's 72.

**Step 1: how many compartments.** We use the **fewest compartments, in traversal order, whose effective capacities add up to at least N**. The ones after them stay empty, at the end of the shelf. Spreading a small collection over every compartment would scatter it: two records by the same artist could end up several compartments apart, with empty compartments between them. Two records need one compartment; 100 records at 72 per cube need two.

**Step 2: how many in each.** The compartments in use receive records **in proportion to their effective capacity**, so the free space is spread evenly among them (100 records in two cubes: 50 and 50, not 72 and 28). To make the counts add up exactly, we round the cumulative boundaries, not each count:

> boundary_k = round(N × (e_1 + … + e_k) / (e_1 + … + e_u)), where u is the number of compartments in use, and compartment k gets boundary_k − boundary_(k−1) records.

When the collection fills the shelf at its effective capacity, u is every compartment and this is plain proportional spreading.

There are three cases:

| Collection size N | What happens |
| --- | --- |
| N ≤ total effective capacity | The fewest compartments that hold N, proportional to their effective capacity; the slack is kept in each of them. |
| effective total < N ≤ total capacity | Proportional to the real capacity: the collection fits, but with less slack than asked. The app says so. |
| N > total capacity | Every compartment full; the last N − capacity records in sort order are reported as not fitting. |

**Why capacity can't be exceeded.** In the first case, compartment k's exact share is N × e_k / E, where E is the effective capacity of the compartments in use (E ≥ N by step 1). That's at most e_k, which is at most its capacity. Cumulative rounding can give a compartment at most the ceiling of its exact share, and the ceiling of a number that is ≤ an integer is still ≤ that integer. The other two cases work the same way with the real capacity. The code also has a safety net that carries any excess forward; by the argument above it never has to act.

## 6. Inserting a new record (`insert.ts`), the v1 naive method

1. **Find its place in the global order:** binary search gives the record just before it (prev) and just after it (next).
2. **Pick the candidate compartment:** prev's compartment, or next's compartment if prev's is full and next's isn't. Either one keeps contiguity, because the new record goes at the end of prev's range or at the start of next's. Two edge cases: if empty compartments sit between prev's and next's (a calibration or a sync can empty one), the first of them with room is used; and if the new record sorts first of all, an empty compartment before next's can take it. Both keep contiguity, because those compartments hold nothing.
3. **If the candidate has room:** done, **1 move** (putting the new record on the shelf).
4. **If not, cascade:** put the record in, then push the *last* record of that compartment to the *start* of the next available compartment. If that one was full too, push its last record forward, and so on until a compartment with room absorbs one. Each push is one more move. If the push falls off the last compartment, that record no longer fits and is reported.

**Special case, aliases:** if the new record is "The X" and the shelf already has records by "X" (articles kept), those records now sort as "The X" and belong somewhere else. They are taken off, the new record goes in, and each of them is put back with the same steps 1–4; their moves are counted and listed like any other. If records leave instead (a re-sync deletes the only "The X"), the remaining "X" records keep their place until the next full layout. Neither case appears in the demo collection: Discogs always writes an artist the same way.

The result is a list of moves ("Fleetwood Mac: C2 → C3") and their count, saved as a `layout_event`. This is the **baseline** for v2: the minimum-moves method (6b) is measured against it on the same purchases.

**Undoing an addition (December 1, 2026).** "Record added" has an Undo that removes the record and reverses the insertion's moves: every record it pushed goes back where it was, including one pushed off the end of the shelves, as long as it's still where the insertion left it (or still off the shelves) and still in the collection (`undoAddMoves` in `src/lib/shelf/undo-add.ts`). The layout code itself didn't change.

## 6b. Minimum-move insertion (v2, `insert.ts` with `strategy: "minimum"`)

The naive method only ever pushes forward. When the compartment is full and the nearest room is *behind* it, it still cascades all the way forward. v2 looks both ways.

1. **Where the record may go.** As in v1, the new record sorts between prev and next. Any compartment from prev's to next's keeps the range continuous (the ones strictly between them are empty). If one of them has room: **1 move**, done.
2. **If they're all full, find the nearest room on each side:** the first compartment with room after next's (distance f) and the last one with room before prev's (distance b), counted in boundaries.
3. **Shift toward the nearer one.** Forward (f ≤ b): the record goes into next's compartment and each full compartment passes its *last* record to the start of the next one, as in v1. Backward (b < f): the record goes into prev's compartment and each full compartment passes its *first* record to the end of the one before. Cost = 1 + min(f, b).

**Why that's the minimum.** Every compartment between the record and the nearest room is full, so it can't keep one more record. Records keep their order (contiguity), so the extra record has to leave that run of full compartments through one of its two ends, and it can't jump: a record can only change compartment by crossing the boundary next to it, and every full compartment in the way is non-empty. So each boundary between the insertion point and the compartment that absorbs the record is crossed by at least one existing record, and different boundaries need different records. The cheapest plan therefore crosses min(f, b) boundaries, which is exactly what step 3 does. The tests check this against a brute-force search over every contiguous layout of small shelves (`minmove.test.ts`).

It's optimal for **one** insertion. For a sequence of purchases it's greedy: each purchase takes its cheapest plan, which isn't always the cheapest plan for all of them together.

The app uses minimum moves for "Add a new record" and for new records found by a re-sync. The naive method stays as the baseline.

**Placing records after a sync (December 1, 2026).** After a sync, every record off the map that fits goes in through minimum moves, one at a time in sort order (`placeNewRecords` in `src/lib/shelf/place-new.ts`); one whose insertion would push another record off the shelves stays off the map instead. A record is now skipped without running the insertion when its section (or its format group, with no sections) has fewer free places than the record takes and adding it renames no artist (the "The X" and "X" case above). The reason: then no compartment has room for it, so the insertion can only push records forward, and a push that ended with every compartment within its capacity would need the places that are missing. One record always falls off the end, so there's no need to work out which one. The answer is the same as running the insertion (an equivalence test compares it with the old code on 400 random shelves with sections, thickness, articles, suffixes, and overfull compartments). On 1,560 LPs with 136 that don't fit, it takes 2 ms instead of 215 ms, and a signed-in visit no longer pays that before the map shows.

### The purchase simulator (`simulate.ts`)

Take a real collection, hold out 100 records at random as purchases, lay out the rest with the initial layout, and replay the purchases in a random order with each method on its own copy of the shelf. "Records moved" counts existing records that changed compartment; "moves" also counts putting each purchase on the shelf (what `layout_events` logs).

Ale's collection (`aorihuelar`, 1,755 records: 1,272 LPs, 150 singles, 327 CDs) on the shelves the app suggests (room for the collection plus about 20%: a 5×4 cube shelf for LPs, a two-compartment record box for singles, a 4×2 cube shelf for CDs), averaged over 10 seeds of 100 purchases (`scripts/simulate.ts`, November 26, 2026):

| Sort order | Shelves | Naive: records moved | Minimum: records moved |
| --- | --- | --- | --- |
| artist | as suggested, 10% free space | 0.6 | 0.6 |
| artist | 95% full after the purchases | 2.9 | 2.6 |
| artist | 98% full after the purchases | 14.9 | 11.9 |
| artist | 100% full after the purchases | 38.1 | 31.2 |
| genre → artist | as suggested, 10% free space | 0.9 | 0.9 |
| genre → artist | 98% full after the purchases | 18.0 | 16.8 |
| genre → artist | 100% full after the purchases | 43.6 | 42.5 |

What it shows:

- **The free space is the big win.** With 10% free space kept in every compartment in use (the library-sort idea), 100 purchases go in with either method moving less than one existing record in total.
- **Minimum moves matter when the shelf is nearly full.** At 98% full, v2 moves about 20% fewer records sorted by artist, and about 7% fewer sorted by genre, then artist.
- **Greedy has a cost on single purchases.** In one 100%-full run, v2's worst single purchase moved more records than v1's worst, because earlier cheap choices left the room in worse places. The totals were still lower.

**In the app (December 1, 2026).** Shelves & order runs the simulator in a Web Worker (`src/components/app/simulate.worker.ts`, started on the first press of "Replay 100 purchases"), so the page keeps responding: with 1,560 records on a phone with its CPU slowed four times, the run used to freeze the page for 1,385 ms in one go; in the worker there's no long task. A browser that can't start the worker runs it on the page, as before. The card names the two methods by what they do: "Push forward" (the naive method) and "Fewest moves (what the app uses)".

## 7. Calibration (`calibrate.ts`): "This is the first record in this compartment"

The computed map can drift from the real shelf (double albums, box sets, a 10" hiding behind the 12"s). Instead of recounting, the user looks at a compartment C and says "X is the first record here". That **moves only the boundary between C and the previous available compartment P**:

- If X is currently in P: X and everything after it in P move to the front of C.
- If X is already in C: everything before X in C moves to the end of P.
- Anything else (X two compartments away) is refused, because it would move other boundaries too.

**Reality beats capacity:** if C or P ends up with more records than its capacity, it's flagged on the map, not blocked. The shelf in front of the user is the truth.

### 7b. Calibration by count (v2, `calibrateCount`)

"There are 74 records in compartment C right now." Like the first-record calibration, it moves **only one boundary**, this time the one between C and the next available compartment Q: if C holds more than 74 on the map, its last records move to the front of Q; if it holds fewer, Q's first records move to the end of C. Reality beats capacity: going over is flagged, not blocked. It's refused when it would need another boundary (C is the last compartment, or Q doesn't have enough records to give).

### 7c. Thickness by format (v2, optional)

A setting counts double albums and box sets by their number of discs (`format_qty` from Discogs, 1 to 12), so a compartment's capacity is measured in **places**: an 80-place cube holds 80 single LPs or 40 doubles. With it on:

- **Initial layout** (`distributeWeighted`): the fewest compartments whose effective capacity holds the collection's places are used, and each one's share of the places is proportional to its effective capacity, as before. Records are walked in sort order; a record stays in the current compartment while its midpoint stays inside that compartment's cumulative share and it fits. Contiguity holds by construction, and no compartment goes over its capacity in places (a record thicker than a whole compartment goes alone in an empty one, flagged).
- **Insertion** checks room in places, and a cascade moves as many records as it takes to make room. The minimum-move proof (6b) is for one place per record; with weights it's the same nearest-room rule, used as a heuristic.
- **Calibration** flags over capacity in places.
- **Drawings** make each record as wide as its places.

Off, everything counts one place per record, exactly as in v1 (the v1 tests run unchanged).

### 7e. CD shelves: two rows per cube (v2)

A CD is about 12.5 cm tall, so a 33 cm Kallax cube with a CD insert holds two rows of CDs with a board between them. On CD shelves each row of CDs is its own compartment (30 CDs, so 60 per cube as in v1): a Kallax 4×4 for CDs has 8 rows of compartments. The algorithm doesn't change, because each row of CDs is a continuous range like any compartment, read in the shelf's traversal order. Switching a shelf to CDs splits each row in two (a blocked cube blocks both of its rows), and switching back joins them (`changeMedia` in `src/lib/shelf/model.ts`).

### 7d. Sections (v2)

- **Sections** pin a genre to a shelf ("genre:Jazz"). Within a format group, each section is laid out on its own shelves (sorted inside it, with its own proportional free space), and records that match no section flow through the shelves without one. A record belongs to the first section it matches, in shelf order. Insertion and calibration run inside the record's (or the compartment's) section, so contiguity and capacity hold per section (`sections.ts`, tested in `sections.test.ts`).

## 8. Finding a record (`query.ts`)

- **Position inside the compartment:** the record's place on the scale the compartment drawing uses. If the record is the i-th (counting from 0) of the n records in a compartment of capacity c, it sits at (i + 0.5) / max(n, c) from the left. Each record is drawn one place of the capacity wide, packed from the left wall, so in a compartment for 5 the 1st of 5 is at 10% and the 3rd at 50%, while record 6 of 6 in a cube for 80 is at about 7%. A compartment holding more than its capacity is drawn squeezed, and the scale is n. The capacity is the real one, not the effective one with slack. With thickness by format, i and n count places, and a record counts at the middle of its places (after two single LPs, a double album spans places 2 and 3, so it counts as 2.5). Shown as "about 40% in from the left". *Changed on December 1, 2026:* it was (i + 0.5) / n, which said 92% for that sixth record while the drawing showed it near the left wall.
- **Neighbors:** the two records before and the two after in global order, each with its compartment. Even if the percentage is off, "between Blue Train and Bitches Brew" is what the user actually looks for.
- **Ranges for the map** (`ranges.ts`): each end of a compartment's range is cut to the shortest prefix that tells it apart from the neighboring compartment: "A – Bj", then "Bl – F". If a whole compartment is inside one first-level group (one genre), the label shows it: "Jazz · M – N".
  - *Note (December 1, 2026):* since v2 the map shows brass letter plates instead (`src/lib/visual/plates.ts`; the rules are in `docs/v2-design-plan.md`, Part 3). The next-level branch added two rules so a plate always reads in shelf order: when both ends of a range start with the same letter, the end shows at least as many letters as the start ("Sa – St", not "Sa – S"), and a name with a space or punctuation right after its first letter keeps one letter ("a-ha" and "A Tribe Called Quest" give "A"), because the sort puts those names before every second letter.

## 9. Changing the sort order or the shelves

Changing the sort order or the furniture recomputes the whole initial layout. Before saving, the app compares the new placement with the stored one and tells the user how many records would change compartment. The user confirms first.

The comparison goes compartment by compartment: a record changes compartment when its shelf, row, or column differs, with shelves matched by their key (`relayoutMoves` in `src/lib/shelf/model.ts`). So moving the Singles box above the CD tower moves nobody, while swapping two LP shelves moves every record on them. *Changed on December 1, 2026:* it compared positions in the shelf order, so reordering shelves of different formats counted every record, and swapping two LP shelves counted none. The same comparison gives the moves saved in `layout_events`. During the session, the "Map updated" notice can undo the change; records a sync placed in the meantime go back in through insertion.

## 10. Worked example: 10 records

One shelf with 3 compartments (C1, C2, C3), capacity 5 each, slack 20%, sorted by artist, ignoring articles. This is the real output of the code.

**Sorted collection** (articles ignored, suffix stripped): ABBA, The Beatles, Björk, Blondie, The Cure, Daft Punk, Fleetwood Mac, Nirvana (2), Radiohead, Talking Heads.

**Effective capacity:** 5 × (1 − 0.2) = 4 per compartment, total 12. N = 10 ≤ 12, so case 1. Two compartments hold only 8, so all three are in use.

**Boundaries:** round(10 × 4/12) = round(3.33) = 3; round(10 × 8/12) = round(6.67) = 7; then 10. **Counts: 3, 4, 3.** The free space is spread out (2, 1, 2 free), not piled at the end.

| Compartment | Range | Records |
| --- | --- | --- |
| C1 (3/5) | A – Bj | ABBA, The Beatles, Björk |
| C2 (4/5) | Bl – F | Blondie, The Cure, Daft Punk, Fleetwood Mac |
| C3 (3/5) | N – T | Nirvana (2), Radiohead, Talking Heads |

"Bj" is as short as possible and still different from the next compartment's first record, "Bl"ondie.

**Purchase 1, Beck.** It goes between The Beatles and Björk. Prev (The Beatles) is in C1, which has room (3/5). **1 move:** Beck → C1.

**Purchase 2, Bob Dylan.** Between Blondie and The Cure. Prev (Blondie) is in C2, with room (4/5). **1 move:** Bob Dylan → C2, which is now full (5/5).

**Purchase 3, Bon Iver.** Between Bob Dylan and The Cure, both in C2, which is full. The candidate is C2. Bon Iver goes in, and C2's last record, Fleetwood Mac, is pushed to the start of C3. C3 had room (3/5), so the cascade stops. **2 moves:** Bon Iver → C2, Fleetwood Mac C2 → C3. C2's range becomes "Bl – D" and C3's "F – T".

**Calibration.** At the real shelf, the user sees that Björk is actually the first record of C2, and says so. Björk is in C1, the compartment right before C2, so the C1/C2 boundary moves back by one record. **1 move:** Björk C1 → C2. C2 now holds 6 records with capacity 5: it's **flagged as over capacity, not blocked**. Ranges: C1 "A – Be", C2 "Bj – D".

**Search, Daft Punk.** C2, 6th of 6, at (5 + 0.5) / max(6, 5) ≈ **92% from the left**: C2 holds more records than its capacity after the calibration, so the drawing squeezes six records into the width of five and the scale is 6. Before it: Bon Iver, The Cure. After it: Fleetwood Mac and Nirvana (2), both in C3.

## 11. Cost

Sorting n records is O(n log n), and the comparisons use normalized keys computed once per record. The layout itself is one pass over the compartments. The tests check that **3,000 records in 40 compartments are laid out in under 100 ms**. One insertion is a binary search plus at most one push per compartment after the candidate.

The index that the map, search, and every insertion build (`buildIndex` in `query.ts`) sorts the placed records by compartment, then by sort key. Since December 1, 2026 it looks up each record's compartment and key once before sorting, instead of through three maps at every comparison: in Node, building the map's views went from 2.6 to 1.4 ms, and the simulator, which runs hundreds of insertions, from 423 to 270 ms. An equivalence test compares every field with the old version on 300 random seeds.

## 12. Tests

`src/lib/layout/*.test.ts` covers:

- **Sort key:** articles (The Beatles with and without, and "Beatles" next to "The Beatles"), suffixes (Nirvana (2)), two artists, no genre, accents and numbers, ties, unknown years, three levels.
- **Traversal:** a Kallax 4×4 with two blocked compartments, by rows and by columns; several shelves; capacity override.
- **Initial layout:** the fewest compartments and proportional counts (a small collection stays together), both invariants for every size from 0 to 60 records, slack reduced, a collection that doesn't fit, vinyl vs CD vs other, an empty shelf, and the 3,000-record timing test.
- **Insertion:** fits (1 move), next compartment, an empty compartment in between, a new first record with an empty compartment before it, a cascade across three compartments, the new record itself pushed forward, overflow at the end, an empty shelf, 200 random insertions that keep both invariants, and collapsing repeated moves.
- **Calibration:** boundary moved back (with the over-capacity flag), moved forward, only one boundary touched, no-op, and refusals.
- **Position, neighbors, ranges, and spine colors.** The position is tested on the drawing's scale: a full compartment, a mostly empty one, one over capacity, and thickness by format.
- **Equivalence (December 1, 2026):** the faster index (`query-equivalence.test.ts`) and the re-sync shortcut (`src/lib/shelf/place-new-equivalence.test.ts`) give the same answers as copies of the old code on random shelves.
