/**
 * Discogs saying a release is gone takes a record added by hand away with it
 * (its data can't be kept within six hours), and that record exists only in
 * this app: a search no longer finds its release to add it again. So the
 * answer is asked for once more before it's believed, and one passing glitch
 * can't cost a record. Shared by the server's sync and the browser demo.
 */
export async function unlessGoneTwice<T>(ask: () => Promise<T>, isGone: (err: unknown) => boolean): Promise<T> {
  try {
    return await ask();
  } catch (err) {
    if (!isGone(err)) throw err;
    return ask();
  }
}
