/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class PullReachCase {
  public readonly name: "the pointer" | "focus";

  public constructor(name: "the pointer" | "focus") {
    this.name = name;
  }

  public reach(pull: HTMLButtonElement): void {
    if (this.name === "focus")
      pull.focus();
    else
      pull.dispatchEvent(new PointerEvent("pointerenter"));
  }
}
