/**
 * Where the demo without an account is kept in this browser (see
 * lib/store/local). Here on its own so small parts of the page, like Help in
 * the header, can ask whether there is one without loading the shelf code.
 */
export const LOCAL_DEMO_KEY = "ro:local-v1";

/** Whether this browser holds a demo (without reading it). */
export function hasLocalDemo(): boolean {
  try {
    return localStorage.getItem(LOCAL_DEMO_KEY) !== null;
  } catch {
    return false;
  }
}
