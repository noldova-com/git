/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type {} from "@vitest/browser-playwright";
import "@noldova/context.core";
import { cdp } from "vitest/browser";

// A mouse whose presses go to whatever takes input at a place, as a person's do.
export class RealMouse {
  private x: number = 0;
  private y: number = 0;

  public async clickAsync(element: Element): Promise<void> {
    await this.pressAsync(element);
    await this.releaseAsync();
  }

  public async pressAsync(element: Element): Promise<void> {
    element.scrollIntoView({ block: "nearest" });
    const place: DOMRect = element.getBoundingClientRect();
    const outer: DOMRect = window.frameElement?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    const scale: number = outer.width / window.innerWidth;
    this.x = outer.left + (place.left + place.width / 2) * scale;
    this.y = outer.top + (place.top + place.height / 2) * scale;
    await this.sendAsync("mouseMoved", 0);
    await this.sendAsync("mousePressed", 1);
  }

  public async releaseAsync(): Promise<void> {
    await this.sendAsync("mouseReleased", 0);
  }

  private async sendAsync(type: "mouseMoved" | "mousePressed" | "mouseReleased", buttons: number): Promise<void> {
    const isButton: boolean = type !== "mouseMoved";
    await cdp().send("Input.dispatchMouseEvent", { type, x: this.x, y: this.y, button: isButton ? "left" : "none", buttons, clickCount: isButton ? 1 : 0 });
  }
}
