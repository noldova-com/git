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
  private static used: RealMouse | null = null;

  private x: number = 0;
  private y: number = 0;
  private isHeld: boolean = false;

  // Moves the mouse a test used to a corner, away from what the next one draws, and lets go of a button it left held.
  public static async leaveAsync(): Promise<void> {
    const mouse: RealMouse | null = RealMouse.used;
    if (Object.isNull(mouse))
      return;
    mouse.goTo(window.innerWidth - 1, window.innerHeight - 1);
    await mouse.sendAsync("mouseMoved", mouse.isHeld ? 1 : 0);
    if (mouse.isHeld)
      await mouse.releaseAsync();
    RealMouse.used = null;
  }

  public async clickAsync(element: Element): Promise<void> {
    await this.pressAsync(element);
    await this.releaseAsync();
  }

  public async pressAsync(element: Element): Promise<void> {
    element.scrollIntoView({ block: "nearest" });
    const place: DOMRect = element.getBoundingClientRect();
    this.goTo(place.left + place.width / 2, place.top + place.height / 2);
    await this.sendAsync("mouseMoved", 0);
    this.isHeld = true;
    await this.sendAsync("mousePressed", 1);
  }

  public async releaseAsync(): Promise<void> {
    this.isHeld = false;
    await this.sendAsync("mouseReleased", 0);
  }

  private goTo(left: number, top: number): void {
    const outer: DOMRect = window.frameElement?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    const scale: number = outer.width / window.innerWidth;
    this.x = outer.left + left * scale;
    this.y = outer.top + top * scale;
  }

  private async sendAsync(type: "mouseMoved" | "mousePressed" | "mouseReleased", buttons: number): Promise<void> {
    RealMouse.used = this;
    const isButton: boolean = type !== "mouseMoved";
    await cdp().send("Input.dispatchMouseEvent", { type, x: this.x, y: this.y, button: isButton ? "left" : "none", buttons, clickCount: isButton ? 1 : 0 });
  }
}
