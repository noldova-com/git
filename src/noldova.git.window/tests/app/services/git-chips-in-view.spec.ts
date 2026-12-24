/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { afterEach, describe, expect, it } from "vitest";

import { GitChipsInView } from "../../../src/app/services/git-chips-in-view.ts";

describe("GitChipsInView", () => {
  const draw = (html: string): HTMLElement => {
    const place: HTMLElement = document.createElement("div");
    place.innerHTML = html;
    document.body.append(place);
    drawn.push(place);
    return place;
  };
  const chip = (address: string): string => `<a nol-link-reference-chip href="${address}">chip</a>`;
  const drawn: HTMLElement[] = [];

  afterEach(() => {
    for (const place of drawn.splice(0))
      place.remove();
  });

  it("answers the addresses of the chips in view, each once, and none scrolled away, hidden, without an address or that isn't a chip", async () => {
    const box: HTMLElement = draw(`<div class="box" style="height: 5rem; overflow: auto">${chip("https://example.com/1")} ${chip("https://example.com/2")}
      ${chip("https://example.com/1")} <a nol-link-reference-chip>none</a> <a href="https://example.com/plain">plain</a>
      <div style="height: 30rem"></div>${chip("https://example.com/3")}</div>
      <div style="display: none">${chip("https://example.com/4")}</div>`);

    const first: readonly string[] = await GitChipsInView.readAsync();
    const list: Element | null = box.querySelector(".box");
    list?.scrollTo(0, list.scrollHeight);
    const scrolled: readonly string[] = await GitChipsInView.readAsync();

    expect([first, scrolled]).toEqual([["https://example.com/1", "https://example.com/2"], ["https://example.com/3"]]);
  });

  it("answers none for a window without chips", async () => {
    expect(await GitChipsInView.readAsync()).toEqual([]);
  });
});
