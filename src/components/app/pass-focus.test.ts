import { describe, expect, it } from "vitest";
import { FOCUS_FRAMES, passFocusIn, type FocusEnv } from "./pass-focus";

/** A stand-in page: elements that can be disabled, taken off the page, or put in one another; frames run when asked. */
class Page {
  activeEl: El | null = null;
  readonly body = new El(this, "body");
  frames: Array<() => void> = [];
  readonly env: FocusEnv<El> = {
    active: () => this.activeEl,
    body: this.body,
    within: (outer, inner) => {
      for (let el: El | null = inner; el; el = el.parent) if (el === outer) return true;
      return false;
    },
    nextFrame: (run) => void this.frames.push(run),
  };
  /** Runs the frames asked for so far. */
  frame() {
    const now = this.frames;
    this.frames = [];
    for (const run of now) run();
  }
}

class El {
  isConnected = true;
  disabled = false;
  constructor(
    readonly page: Page,
    readonly name: string,
    readonly parent: El | null = null,
  ) {}
  matches(selector: string) {
    return selector === ":disabled" && this.disabled;
  }
  focus() {
    if (this.isConnected && !this.disabled) this.page.activeEl = this;
  }
}

describe("passFocusIn", () => {
  it("moves focus from the control that's going away to the first target that can take it, right away", () => {
    const page = new Page();
    const undo = new El(page, "undo");
    const dismiss = new El(page, "dismiss");
    page.activeEl = undo;
    passFocusIn(page.env, undo, [() => dismiss]);
    expect(page.activeEl).toBe(dismiss);
  });

  it("skips targets that aren't there, are disabled, or left the page", () => {
    const page = new Page();
    const button = new El(page, "button");
    const disabled = Object.assign(new El(page, "disabled"), { disabled: true });
    const gone = Object.assign(new El(page, "gone"), { isConnected: false });
    const field = new El(page, "field");
    page.activeEl = button;
    passFocusIn(page.env, button, [() => null, () => disabled, () => gone, () => field]);
    expect(page.activeEl).toBe(field);
  });

  it("waits for a target that only shows up once the page is drawn again, while focus is lost", () => {
    const page = new Page();
    const importButton = new El(page, "import");
    let cancel: El | null = null;
    page.activeEl = importButton;
    passFocusIn(page.env, importButton, [() => cancel]);
    // Nothing to go to yet: focus stays where it is.
    expect(page.activeEl).toBe(importButton);
    // Drawn: the form (and its button) gave way to the confirmation.
    importButton.isConnected = false;
    cancel = new El(page, "cancel");
    page.frame();
    expect(page.activeEl).toBe(cancel);
  });

  it("takes focus that fell to the page, or onto a control that's now disabled", () => {
    const page = new Page();
    const arrow = new El(page, "down");
    const other = Object.assign(new El(page, "up"), { disabled: true });
    page.activeEl = arrow;
    passFocusIn(page.env, arrow, [() => other]);
    expect(page.activeEl).toBe(arrow);
    // The move is drawn: the arrow pressed is now disabled (and still says it has focus), the other one isn't.
    arrow.disabled = true;
    other.disabled = false;
    page.frame();
    expect(page.activeEl).toBe(other);

    const lost = new Page();
    const target = new El(lost, "target");
    lost.activeEl = lost.body;
    passFocusIn(lost.env, null, [() => target]);
    expect(lost.activeEl).toBe(target);
  });

  it("counts focus inside the control as on it", () => {
    const page = new Page();
    const confirmation = new El(page, "confirmation");
    const inside = new El(page, "replace", confirmation);
    const field = new El(page, "field");
    page.activeEl = inside;
    passFocusIn(page.env, confirmation, [() => field]);
    expect(page.activeEl).toBe(field);
  });

  it("leaves focus alone when it's somewhere else", () => {
    const page = new Page();
    const undo = new El(page, "undo");
    const elsewhere = new El(page, "search");
    const dismiss = new El(page, "dismiss");
    // A click in Safari doesn't focus the button: focus is still on the search.
    page.activeEl = elsewhere;
    passFocusIn(page.env, undo, [() => dismiss]);
    expect(page.activeEl).toBe(elsewhere);
    expect(page.frames).toHaveLength(0);

    // The user moved on before the target showed up: nothing is taken from there.
    const later = new Page();
    const button = new El(later, "button");
    const moved = new El(later, "moved");
    let target: El | null = null;
    later.activeEl = button;
    passFocusIn(later.env, button, [() => target]);
    later.activeEl = moved;
    target = new El(later, "target");
    later.frame();
    expect(later.activeEl).toBe(moved);
    expect(later.frames).toHaveLength(0);
  });

  it("lets the latest hand-off decide: one still watching from before doesn't take focus to its own target", () => {
    // The collection card, answered quickly with the keyboard: Cancel gave focus back to Import, then "Start from
    // scratch instead" opened the question again and its Cancel was pressed, all within a few frames.
    const page = new Page();
    const firstCancel = new El(page, "cancel");
    let importButton: El | null = null;
    let zeroButton: El | null = null;
    page.activeEl = firstCancel;
    // Cancel: back to Import, once the form is drawn again.
    passFocusIn(page.env, firstCancel, [() => importButton]);
    firstCancel.isConnected = false;
    page.activeEl = page.body;
    importButton = new El(page, "import");
    zeroButton = new El(page, "zero");
    page.frame();
    expect(page.activeEl).toBe(importButton);
    // "Start from scratch instead", then the question's Cancel, before that hand-off stopped watching: the form is
    // drawn again with new buttons, and focus fell to the page.
    const secondCancel = new El(page, "cancel");
    page.activeEl = secondCancel;
    passFocusIn(page.env, secondCancel, [() => zeroButton]);
    secondCancel.isConnected = false;
    importButton.isConnected = false;
    zeroButton.isConnected = false;
    page.activeEl = page.body;
    importButton = new El(page, "import");
    zeroButton = new El(page, "zero");
    page.frame();
    expect(page.activeEl).toBe(zeroButton);
    // And it stays there while the older one would still have been watching.
    while (page.frames.length > 0) page.frame();
    expect(page.activeEl).toBe(zeroButton);
  });

  it("goes on to the next target when the one it went to goes away too, and stops watching after a few frames", () => {
    const page = new Page();
    const undo = new El(page, "undo");
    const dismiss = new El(page, "dismiss");
    const tab = new El(page, "tab");
    page.activeEl = undo;
    passFocusIn(page.env, undo, [() => dismiss, () => tab]);
    expect(page.activeEl).toBe(dismiss);
    // The notice itself went away: focus fell to the page.
    dismiss.isConnected = false;
    page.activeEl = page.body;
    page.frame();
    expect(page.activeEl).toBe(tab);

    let frames = 1;
    while (page.frames.length > 0) {
      page.frame();
      frames++;
    }
    expect(frames).toBe(FOCUS_FRAMES);
    // Long after, it's no longer watching.
    tab.isConnected = false;
    page.activeEl = page.body;
    page.frame();
    expect(page.activeEl).toBe(page.body);
  });
});
