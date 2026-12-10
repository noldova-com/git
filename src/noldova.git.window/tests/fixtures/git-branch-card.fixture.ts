/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { PointerFixture } from "@noldova/ui.components.angular/testing";
import { expect } from "vitest";

import { GitViewFixture } from "./git-view.fixture.ts";

export class GitBranchCardFixture {
  public static names(view: GitViewFixture, selector: string): readonly string[] {
    return view.all(selector).map(t => t.getAttribute("aria-label") ?? "");
  }

  public static description(element: HTMLElement): string {
    return (element.getAttribute("aria-describedby") ?? "").split(" ").map(t => document.getElementById(t)?.textContent ?? "").join(" ").trim();
  }

  public static activeTitles(view: GitViewFixture): readonly string[] {
    return view.texts(".menu .item.active .title");
  }

  public static async typeAsync(view: GitViewFixture, text: string): Promise<void> {
    const field: HTMLInputElement | null = view.element.querySelector<HTMLInputElement>(".filter");
    expect(field).not.toBeNull();
    if (!Object.isNull(field)) {
      field.value = text;
      field.dispatchEvent(new Event("input"));
    }
    await view.fixture.whenStable();
  }

  public static async pressAsync(view: GitViewFixture, key: string): Promise<void> {
    view.find(".filter").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    await view.fixture.whenStable();
  }

  public static async leaveAsync(view: GitViewFixture, from: Element, to: Element | null): Promise<void> {
    from.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: to }));
    await view.fixture.whenStable();
  }

  public static async escapeAsync(view: GitViewFixture, from: Element): Promise<boolean> {
    const event: KeyboardEvent = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    from.dispatchEvent(event);
    await view.fixture.whenStable();
    return event.defaultPrevented;
  }

  public static async tooltipAsync(view: GitViewFixture, target: HTMLElement, text: string): Promise<string> {
    await PointerFixture.hoverAsync(target);
    await view.untilAsync(() => GitViewFixture.shownTooltip() === text);
    return GitViewFixture.shownTooltip();
  }
}
