/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FileState, type StatusEntry } from "@noldova/git.protocol";
import { AppearanceFixture, TooltipFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished } from "vitest";
import { userEvent } from "vitest/browser";

import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitFileGroupComponent under the pointer", () => {
  it("opens the file a pointer clicks in the row over a cut file name it hovered, where that name's tooltip used to open", async () => {
    const long: string = "z-file-name-far-too-long-for-a-narrow-git-panel.md";
    const shown: readonly StatusEntry[] = [GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified),
      GitFixtures.entry(`docs/${long}`, FileState.Unmodified, FileState.Modified)];
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status(shown).toJson() }, ".body",
      [TooltipFixture.atOnce]);
    onTestFinished(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    view.context.allow("openDocument");
    view.element.style.width = "16rem";
    await view.fixture.whenStable();
    const cut: HTMLButtonElement = view.fileName(long);
    const above: HTMLButtonElement = view.fileName("docs/c.md");
    AppearanceFixture.expectTruncates(GitFileRows.partOf(cut, ".path"));
    await userEvent.hover(cut);
    await view.fixture.whenStable();
    const box: DOMRect = above.getBoundingClientRect();
    const hit: Element | null = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    await userEvent.click(above);

    expect([GitViewFixture.shownTooltip(), above.contains(hit), view.context.callsOf("openDocument").map(t => String(t[1]).includes("docs/c.md"))])
      .toEqual(["", true, [true]]);
  });
});
