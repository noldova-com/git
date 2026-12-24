/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { onTestFinished, vi } from "vitest";

import { Wait } from "./wait.fixture.ts";

export class SystemFixture {
  private static readonly agents: Readonly<Record<string, string>> = {
    Linux: "Mozilla/5.0 (X11; Linux x86_64)",
    macOS: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    Windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
  };

  public static readonly names: readonly string[] = Object.keys(SystemFixture.agents);

  public static show(name: string): void {
    const agent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue(SystemFixture.agents[name] ?? "");
    onTestFinished(() => agent.mockRestore());
  }

  public static async revealAsync(root: HTMLElement, selector: string): Promise<boolean> {
    const wait: HTMLElement = SystemFixture.find(root, selector);
    const spinner: HTMLElement = SystemFixture.find(root, `${selector} nol-spinner`);
    await Wait.until(() => {
      if (getComputedStyle(spinner).visibility !== "visible")
        throw new Error("The wait isn't shown yet.");
    });
    const shown: string = getComputedStyle(wait).visibility;
    spinner.classList.add("nol-reveal-pending");
    const pending: string = getComputedStyle(wait).visibility;
    spinner.classList.remove("nol-reveal-pending");
    return shown === "visible" && pending === "hidden";
  }

  private static find(root: HTMLElement, selector: string): HTMLElement {
    const found: HTMLElement | null = root.querySelector<HTMLElement>(selector);
    if (Object.isNull(found))
      throw new Error(`Nothing matches ${selector}.`);
    return found;
  }
}
