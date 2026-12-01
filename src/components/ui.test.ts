import { describe, expect, it, vi } from "vitest";
import type { MouseEvent } from "react";
import { waitingButton } from "./ui";

const press = {} as MouseEvent<HTMLButtonElement>;

describe("waitingButton", () => {
  it("does nothing when pressed while it waits, and says so without being disabled", () => {
    const onPress = vi.fn();
    const props = waitingButton(true, onPress);
    props.onClick(press);
    expect(onPress).not.toHaveBeenCalled();
    expect(props["aria-disabled"]).toBe(true);
    expect(props).not.toHaveProperty("disabled");
  });

  it("runs when pressed otherwise, with nothing marked", () => {
    const onPress = vi.fn();
    const props = waitingButton(false, onPress);
    props.onClick(press);
    expect(onPress).toHaveBeenCalledWith(press);
    expect(props["aria-disabled"]).toBeUndefined();
  });
});
