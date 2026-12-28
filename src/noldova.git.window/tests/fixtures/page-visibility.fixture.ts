/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { onTestFinished, vi } from "vitest";

// Hides and shows the page as a minimized window does, until the test ends.
export class PageVisibility {
  private readonly hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);

  public constructor() {
    onTestFinished(() => this.hidden.mockRestore());
  }

  public set(isVisible: boolean): void {
    this.hidden.mockReturnValue(!isVisible);
    document.dispatchEvent(new Event("visibilitychange"));
  }
}
