/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it, onTestFinished } from "vitest";

import { RealMouse } from "./fixtures/real-mouse.fixture.ts";
import { Wait } from "./fixtures/wait.fixture.ts";

describe("ended test setup", () => {
  let polls: number = 0;
  const heard: (readonly [string, boolean])[] = [];
  const listening: AbortController = new AbortController();

  it("fails a wait that runs out before the test does, naming what it waited for", async () => {
    Wait.beginTest(20);

    await expect(Wait.until(() => expect("shown").toBe("asked"))).rejects.toThrow(/^The test's time ran out waiting for \(\) => /u);
  });

  it("leaves a wait going when it ends", async () => {
    void Wait.until(() => expect(++polls).toBeLessThan(0));
    let later: number = 0;
    await Wait.until(() => expect(++later).toBeGreaterThan(5));
    expect(polls).toBeGreaterThan(1);
  });

  it("starts with no wait of the test before it still polling", async () => {
    const before: number = polls;
    let later: number = 0;
    await Wait.until(() => expect(++later).toBeGreaterThan(5));
    expect(polls).toBe(before);
  });

  it("leaves a press held when it ends", async () => {
    const button: HTMLButtonElement = document.createElement("button");
    button.textContent = "Press";
    button.addEventListener("click", () => heard.push(["click", true]));
    for (const type of ["mousedown", "mouseup"])
      document.addEventListener(type, event => heard.push([type, event.target === button]), { signal: listening.signal });
    document.body.append(button);
    onTestFinished(() => button.remove());
    const mouse: RealMouse = new RealMouse();
    await mouse.moveAsync(button, 5, 5);
    await mouse.pressAsync();
    expect(button.matches(":active:hover")).toBe(true);
    expect(heard).toEqual([["mousedown", true]]);
  });

  it("starts with no button held and the mouse away from the controls, whatever the test before it left", () => {
    listening.abort();
    expect(heard).toEqual([["mousedown", true], ["mouseup", false]]);
    expect(document.querySelector("button:hover, button:active")).toBeNull();
  });
});
