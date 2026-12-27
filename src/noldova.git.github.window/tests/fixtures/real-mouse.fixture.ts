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

export class RealMouse {
  private static used: RealMouse | null = null;

  private x: number = 0;
  private y: number = 0;
  private buttons: number = 0;
  private modifiers: number = 0;

  // Moves the mouse a test used to a corner, away from what the next one draws, and lets go of a button it left held.
  public static async leaveAsync(): Promise<void> {
    const mouse: RealMouse | null = RealMouse.used;
    if (Object.isNull(mouse))
      return;
    mouse.modifiers = 0;
    await mouse.goToAsync(window.innerWidth - 1, window.innerHeight - 1);
    if (mouse.buttons === 1)
      await mouse.releaseAsync();
    RealMouse.used = null;
  }

  public async moveAsync(element: Element, right: number, down: number): Promise<void> {
    const place: DOMRect = element.getBoundingClientRect();
    await this.goToAsync(place.left + right, place.top + down);
  }

  public async clickAsync(element: Element, right: number, down: number, isWithShift: boolean = false): Promise<void> {
    this.modifiers = isWithShift ? 8 : 0;
    await this.moveAsync(element, right, down);
    await this.pressAsync();
    await this.releaseAsync();
    this.modifiers = 0;
  }

  public async pressAsync(): Promise<void> {
    this.buttons = 1;
    await this.sendAsync("mousePressed");
  }

  public async releaseAsync(): Promise<void> {
    this.buttons = 0;
    await this.sendAsync("mouseReleased");
  }

  public async wheelAsync(deltaY: number): Promise<void> {
    await cdp().send("Input.dispatchMouseEvent", { type: "mouseWheel", x: this.x, y: this.y, deltaX: 0, deltaY, buttons: this.buttons });
  }

  private async goToAsync(left: number, top: number): Promise<void> {
    const outer: DOMRect = window.frameElement?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    const scale: number = outer.width / window.innerWidth;
    this.x = outer.left + left * scale;
    this.y = outer.top + top * scale;
    await this.sendAsync("mouseMoved");
  }

  private async sendAsync(type: "mouseMoved" | "mousePressed" | "mouseReleased"): Promise<void> {
    RealMouse.used = this;
    const isButton: boolean = type !== "mouseMoved" || this.buttons === 1;
    await cdp().send("Input.dispatchMouseEvent", { type, x: this.x, y: this.y, button: isButton ? "left" : "none", buttons: this.buttons,
      modifiers: this.modifiers, clickCount: type === "mouseMoved" ? 0 : 1 });
  }
}
