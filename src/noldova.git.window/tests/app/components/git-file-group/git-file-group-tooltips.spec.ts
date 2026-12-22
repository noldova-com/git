/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { ConflictKind, FileState, LineCounts, LineKind, type StatusEntry } from "@noldova/git.protocol";
import { AppearanceFixture, TooltipFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished } from "vitest";

import { GitFileLayout } from "../../../../src/app/enums/git-file-layout.ts";
import { Resources } from "../../../../src/resources.ts";
import { GitFileRows } from "../../../fixtures/git-file-rows.fixture.ts";
import { FixtureLine, GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";
import type { HunkGaps } from "../../../fixtures/hunk-gaps.fixture.ts";

describe("GitFileGroupComponent's tooltips", () => {
  const entries = [
    GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Unmodified, null, ConflictKind.BothModified),
    GitFixtures.entry("src/b.ts", FileState.Modified, FileState.Unmodified, new LineCounts(12, 1)),
    GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified, new LineCounts(4, 1)),
    GitFixtures.entry("d.ts", FileState.Untracked, FileState.Untracked, new LineCounts(9, 0)),
    GitFixtures.entry("e.png", FileState.Untracked, FileState.Untracked, null)
  ];

  it("ends a hunk's header text before its action in a narrow panel, ellipsized with no tooltip, and keeps the header in view while the code scrolls",
    async () => {
    const header: string = "namespace Sample.Inventory.Orders.Shipping.Labels.Printing";
    const group: string = "nol-git-file-group:nth-of-type(3)";
    const tolerance: number = 1 / 64;
    const view: GitViewFixture = await GitViewFixture.renderAsync({
      ...GitFixtures.watching,
      "git.status": GitFixtures.status(entries).toJson(),
      "git.diff": GitFixtures.diffUnder("docs/c.md", header, new FixtureLine(LineKind.Context, "a"),
        new FixtureLine(LineKind.Added, "const label = new ShippingLabel(order.address, order.weight, order.carrier, order.service, order.reference);")).toJson()
    }, ".body", [TooltipFixture.atOnce]);
    onTestFinished(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    view.element.style.width = "16rem";
    view.find(`${group} li:has(.file) .expand`).click();
    await view.waitForAsync(`${group} .hunk-action`);
    const diff: HTMLElement = view.find(`${group} .diff`);
    const text: HTMLElement = view.find(`${group} .hunk-text`);

    const overflows: boolean = diff.scrollWidth > diff.clientWidth;
    const atStart: HunkGaps = view.hunkGapsOf(group);
    const start: number = text.getBoundingClientRect().left;
    AppearanceFixture.expectTruncates(text);
    const cut: readonly string[] = await view.tooltipsWhileHoveringAsync([text, view.find(`${group} li:has(.file) .expand`)], Resources.hideDiffLabel);
    const ellipsis: string = getComputedStyle(text).textOverflow;
    diff.scrollLeft = diff.scrollWidth;
    await view.untilAsync(() => diff.scrollLeft > 0);
    const scrolled: HunkGaps = view.hunkGapsOf(group);
    const moved: number = view.rem(Math.abs(text.getBoundingClientRect().left - start));
    await view.tooltipsWhileHoveringAsync([diff], "");
    view.element.style.width = "60rem";
    await view.untilAsync(() => text.scrollWidth <= text.clientWidth);
    const fitting: readonly string[] = await view.tooltipsWhileHoveringAsync([text, view.find(`${group} li:has(.file) .expand`)], Resources.hideDiffLabel);

    expect(overflows).toBe(true);
    expect([atStart, scrolled].flatMap(t => [t.gap >= 0.5 - tolerance, t.inset > 0, t.end >= 0])).toEqual([true, true, true, true, true, true]);
    expect(moved).toBeLessThan(0.125);
    expect([cut, ellipsis, fitting]).toEqual([[Resources.hideDiffLabel], "ellipsis", [Resources.hideDiffLabel]]);
  });

  it("shows no tooltip on a file row, cut or not, nor on a folder row, while the group's buttons keep theirs, and keeps the path in the row's accessible name, "
    + "in the tree and in the list",
    async () => {
    const long: string = "a-file-name-far-too-long-for-a-narrow-git-panel.md";
    const shown: readonly StatusEntry[] = [GitFixtures.entry("docs/c.md", FileState.Unmodified, FileState.Modified),
      GitFixtures.entry(`docs/${long}`, FileState.Unmodified, FileState.Modified)];
    const view: GitViewFixture = await GitViewFixture.renderAsync({ ...GitFixtures.watching, "git.status": GitFixtures.status(shown).toJson() }, ".body",
      [TooltipFixture.atOnce]);
    onTestFinished(async () => (await AppearanceFixture.parkPointerAsync()).remove());
    view.element.style.width = "16rem";
    const spokenOf = (button: HTMLElement): string => {
      const copy: HTMLElement = button.cloneNode(true) as HTMLElement;
      copy.querySelectorAll("[aria-hidden='true']").forEach(t => t.remove());
      return copy.textContent ?? "";
    };
    const seen: unknown[] = [];

    for (const layout of [GitFileLayout.Tree, GitFileLayout.List]) {
      view.state.fileLayout.set(layout);
      await view.fixture.whenStable();
      const fitting: HTMLButtonElement = view.fileName("docs/c.md");
      const cut: HTMLButtonElement = view.fileName(long);
      const moveAll: HTMLElement | null | undefined = fitting.closest("nol-git-file-group")?.querySelector<HTMLElement>(".move-all");
      AppearanceFixture.expectTruncates(GitFileRows.partOf(cut, ".path"));
      const folder: readonly HTMLElement[] = view.all(".folder-row .folder");
      const hovered: readonly string[] = await view.tooltipsWhileHoveringAsync([fitting, cut, ...folder, ...moveAll ? [moveAll] : []], Resources.stageAllLabel);
      seen.push([spokenOf(fitting).includes("docs/c.md"), spokenOf(cut).includes(`docs/${long}`), folder.length, hovered]);
    }

    expect(seen).toEqual([[true, true, 1, [Resources.stageAllLabel]], [true, true, 0, [Resources.stageAllLabel]]]);
  });
});
