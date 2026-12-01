# What changed since v1, and why

Record Organizer · v2, December 1, 2026. Live: https://final-project-vinyl-organizer.vercel.app

v1 (November 17) did the core task end to end: open the demo without an account or import a public Discogs collection, build shelves from templates, pick a sort order, see the map, and search a record to get its shelf, row, column, position in the compartment, and neighbors.

For v2 we showed v1 to the four collectors interviewed for the proposal and gave each of them the core task without help ([what we saw](v2-plan.md#what-we-saw-when-people-used-v1)). Most of the changes below come from where they got stuck. The rest come from our own runs as new users, a design review at 390 and 1440 px, and a final audit of the whole app.

## 1. Where people got stuck in v1, and what v2 does about it

| What happened in v1 | What changed in v2 | Why this fix |
| --- | --- | --- |
| A 10″ slipped behind the 12″ records and got lost (collector, ~850 records). v1 treated all vinyl the same, so a 7″ could land between two LPs. | **Format groups.** Records are grouped by size from their Discogs formats: LPs (12″ and 10″), singles (7″), and CDs. Each group gets its own shelves and its own brass rail, and a 7″ never sits on an LP shelf. Cassettes and other formats are ignored. | Small records get lost next to big ones. Laying out each group separately is the same algorithm run three times, so every rule and test still holds. |
| The map was one or two compartments off by the end of the shelf. 80 records per cube is a guess, and double albums take more room (same collector). | **Live capacity** in the shelf builder: how many records fit updates as you edit, and the builder says that records per compartment is an estimate and where to change it. Optional **thickness by format**, where a double LP takes two places. | Seeing the numbers while you build, and counting a double album as two, keeps the map matched to the real shelf without an extra step. |
| A DJ (3,000+ records) loses the records they take out: the gig bag, the "discards" box. | **Temporary locations** (next to the turntable, gig bag…) and **Put it back**, which shows the record's exact spot and its neighbors. Search shows where a record is out. | Three of four testers lose records outside the sorted shelf. Returning a record matters more to them than placing a new one. |
| A guest put a record back in the wrong place during a party (casual collector). | **Guest mode:** a read-only link to the map and search, with no account. The owner can turn it off at any time. | A guest can find a record and see where it goes. It works because the shelf lives on the server, not on one phone. |
| Three of four testers don't keep the whole collection in one order ("jazz lives in the studio tower"). | **Sections:** a shelf can be pinned to a genre, and the algorithm sorts inside each section. | It covers what testers asked for most, without inventing sort fields Discogs doesn't have. |
| On phones, the compartment view was only text strips, and range labels ("5 Seconds Of Summer · 5 – Almendra") were cut off. | **Nogal mid-century redesign:** walnut furniture, brass nameplates with short letter ranges ("# – Al", "Rock A – Fe"), and every compartment drawn with its records leaning into the free space, the same drawing on the map, in the compartment view, and in the record card. | People use the app standing in front of their shelf. A map that looks like the real cabinet is easier to match with what's in front of you. |
| A new person didn't always know what to do next. | A **guided tour**, which **Help** in the header shows again at any time. **English, Español, Português.** | The core task has to work with no one helping. The languages open it to collectors who don't read English. |

## 2. The Systems core: fewer records moved when you buy one

**Minimum-move insertion.** When a new record lands in a full compartment, v1 pushed the last record forward into the next compartment, cascading until there was room. v2 finds the plan that moves the fewest records, shifting toward the nearest free place, forward or back. The naive method stays in the code as the baseline.

*Why:* every record the app moves is one you have to shift by hand. Replaying 100 purchases on a real collection of 1,755 records at 98% full, the new method moves about 20% fewer records sorted by artist. With the default 10% free space, both methods move less than one record per 100 purchases. The comparison is in [`algorithm.md`](algorithm.md#6b-minimum-move-insertion-v2-insertts-with-strategy-minimum), and `scripts/simulate.ts` reruns it.

**Initial layout over the fewest compartments** (November 26). v1 spread the collection over every compartment. v2 uses the fewest compartments that hold it with its free space, spread evenly, and leaves the rest empty.

*Why:* spreading a small collection over a big shelf scattered it. Two records by one artist ended up several compartments apart after adding an empty shelf.

## 3. Other additions

- **"Add a new record"** (renamed from "Where does this record go?"). Search Discogs, see where the record goes and what has to move, and add it. The dialog stays open for the next record, warns when you already own it or another edition, offers to build the shelf a new format needs or to make a full shelf bigger, and has Undo.
- **Start from scratch** for people without a Discogs collection: add records one by one. Every username field also lists five public collections to try, with their live size.
- **Tracklists** from Discogs in the record card, fetched when you open it and never stored in the database.
- **CDs at their real size:** a cube holds two rows of CDs with a board between them, so each row is its own compartment, drawn low and wide.
- **Shelves up to 20×20**, with names that follow their size ("Tower 1×5" becomes "Tower 3×5") and no brand names.

## 4. Reliability and freshness (Systems)

- **Imports ride out a dropped connection** (retries after 2, 4, 8, 16, and 32 s) and resume if you come back within five hours. An older job starts over, so its first pages aren't counted as fresh.
- **Discogs data is never more than six hours old on screen**, also in a tab left open: the app checks on focus, when the tab comes back into view, and every five minutes, and re-syncs.
- **A tab can't undo a collection switch made elsewhere.** The server refuses a background sync whose collection changed in the meantime (409), and the tab switches quietly.
- **Records added by hand** are refreshed from Discogs on every sync and use the server's clock, never the device's.

## 5. The final audit (November 27 to December 1)

A user-experience audit of the whole app: nine walk-throughs as real users, on a phone and a laptop, from a first visit to a 1,500-record collection. Its 148 findings were fixed in 13 packages, then two review rounds checked the fixes. In short: Shelves & order keeps unsaved edits until you generate or discard, keyboard focus never drops after an action, tap targets are 44 px on phones, and every notice that names a record says "Data provided by Discogs". Details, and every decision taken, are in [`next-level-review.md`](next-level-review.md).

## 6. What we built and then took out, and why

| Removed | When | Why |
| --- | --- | --- |
| **Calibration** ("This is the first record in this compartment", "Count the records here") | November 25 | After review, matching the map moved to the shelf builder: you set records per compartment there, and it says it's an estimate. The algorithm and its tests stay in `src/lib/layout`. |
| **Tags per artist** as a sort level and as sections | November 20 | Taken out after Ale's review of v2. Sections by genre stay, and a migration dropped the two tag tables. |
| **Purchase simulator** card in Shelves & order | December 1 | Removed to simplify Shelves & order. The simulation, its tests, and `scripts/simulate.ts` stay, so the comparison in section 2 can still be rerun. |

## 7. Security

What we checked, found, and fixed is in [`security-pass.md`](security-pass.md).
