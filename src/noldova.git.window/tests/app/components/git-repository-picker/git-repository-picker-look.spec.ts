/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileState, GitRepositoryScan, type GitStatus, ScanEnd } from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitPickerFixture } from "../../../fixtures/git-picker.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";

describe("GitRepositoryPickerComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";
  const long: string = "/work/group/a-repository-with-a-name-far-too-long-for-the-panel";
  const statuses: ReadonlyMap<string, GitStatus> = new Map([
    ["/work/group/api", GitFixtures.status([], null, { branch: "feature/login-with-a-long-branch-name" })],
    [long, GitFixtures.status()]
  ]);

  afterEach(() => {
    AppearanceFixture.reset();
  });

  it.each(AppearanceFixture.modes)("starts the icon and ends the chevron the content padding inside the panel,"
    + " centers the text on the row, keeps a short name whole"
    + " beside a long branch, truncates a long name and branch, and shows the open row in the hover color, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], statuses);
    picker.element.style.width = "16rem";
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", long]));
    await page.screenshot({ element: picker.element, path: `${screenshots}/git-repository-picker-${mode}.png` });
    const rem: number = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const host: DOMRect = picker.element.getBoundingClientRect();
    const button: HTMLButtonElement | null = picker.button();
    const row: DOMRect = button?.getBoundingClientRect() ?? host;
    const middles: readonly number[] = [".icon", ".name", ".branch", ".chevron"].map(t => {
      const bounds: DOMRect | undefined = picker.element.querySelector(t)?.getBoundingClientRect();
      return Object.isUndefined(bounds) ? Number.NaN : Math.round((bounds.top + bounds.height / 2 - row.top - row.height / 2) / rem * 100) / 100;
    });
    const branch: Element | null = picker.element.querySelector(".branch");

    const iconLeft: number = (picker.element.querySelector(".icon")?.getBoundingClientRect().left ?? 0) - host.left;
    expect(Math.round(iconLeft / rem * 1000) / 1000).toBe(Math.round(RightEdge.contentInset() * 1000) / 1000);
    const chevronRight: number = picker.element.querySelector(".chevron")?.getBoundingClientRect().right ?? 0;
    expect((RightEdge.insideOf(picker.element, RightEdge.contentInset()) - chevronRight) / rem).toBeCloseTo(0, 2);
    expect(middles).toEqual([0, 0, 0, 0]);
    const short: Element | null = picker.element.querySelector(".name");
    expect([row.right <= host.right, (branch?.scrollWidth ?? 0) > (branch?.clientWidth ?? 0), (short?.scrollWidth ?? 1) <= (short?.clientWidth ?? 0)]).toEqual([true, true, true]);

    picker.chosen.set(long);
    await picker.settleAsync();
    const name: Element | null = picker.element.querySelector(".name");
    await picker.openAsync();
    const pane: HTMLElement | null = document.querySelector<HTMLElement>(".cdk-overlay-pane");
    if (!Object.isNull(pane))
      await page.screenshot({ element: pane, path: `${screenshots}/git-repository-picker-open-${mode}.png` });
    const probe: HTMLElement = document.createElement("div");
    probe.style.backgroundColor = "var(--nol-hover)";
    picker.element.append(probe);

    expect([(name?.scrollWidth ?? 0) > (name?.clientWidth ?? 0), (button?.getBoundingClientRect().right ?? Infinity) <= host.right]).toEqual([true, true]);
    expect([getComputedStyle(button ?? probe).backgroundColor, picker.items().length]).toEqual([getComputedStyle(probe).backgroundColor, 2]);
    expect([".icon", ".chevron"].map(t => getComputedStyle(picker.element.querySelector(t) ?? probe).color))
      .toEqual([".icon", ".chevron"].map(() => AppearanceFixture.readColor(DefaultTheme.theme, mode, "text")));
  });

  it.each(AppearanceFixture.modes)("shows a same-named clone's hint after its branch, centered on the row in the branch's muted color, keeps the name and a short branch whole and truncates a long hint, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const parent: string = "/work/a-parent-folder-with-a-name-far-too-long-for-the-panel";
    const twins: ReadonlyMap<string, GitStatus> = new Map([[`${parent}/api`, GitFixtures.status()], ["/work/group/api", GitFixtures.status()]]);
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work"], twins);
    picker.element.style.width = "16rem";
    await picker.answerAsync("/work", new GitRepositoryScan(ScanEnd.Complete, [`${parent}/api`, "/work/group/api"]));
    await page.screenshot({ element: picker.element, path: `${screenshots}/git-repository-picker-hint-${mode}.png` });
    const rem: number = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const host: DOMRect = picker.element.getBoundingClientRect();
    const row: DOMRect = picker.button()?.getBoundingClientRect() ?? host;
    const rectOf = (selector: string): DOMRect => picker.element.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect(Number.NaN);
    const name: DOMRect = rectOf(".name");
    const hint: DOMRect = rectOf(".hint");
    const branch: DOMRect = rectOf(".branch");
    const whole: Element | null = picker.element.querySelector(".name");
    const shown: Element | null = picker.element.querySelector(".hint");
    const kept: Element | null = picker.element.querySelector(".branch");

    expect([name, hint, branch].map(t => Math.round((t.top + t.height / 2 - row.top - row.height / 2) / rem * 100) / 100)).toEqual([0, 0, 0]);
    expect([Math.round((branch.left - name.right) / rem * 100) / 100, Math.round((hint.left - branch.right) / rem * 100) / 100]).toEqual([0.25, 0.25]);
    expect([(whole?.scrollWidth ?? 1) <= (whole?.clientWidth ?? 0), (kept?.scrollWidth ?? 1) <= (kept?.clientWidth ?? 0), (shown?.scrollWidth ?? 0) > (shown?.clientWidth ?? 0), row.right <= host.right, getComputedStyle(shown ?? picker.element).color])
      .toEqual([true, true, true, true, getComputedStyle(picker.element.querySelector(".branch") ?? picker.element).color]);
    await KitIcon.expectNeutralAsync(picker.element, ".icon", ".chevron");
  });

  it.each(AppearanceFixture.modes)("lists each repository on three lines, the name, then its branch, then its full path, muted in the small monospace size and truncated at the row's end, with the count and check on the name's line, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const deep: string = `${long}/${"a-nested-folder-".repeat(24)}clone`;
    const changed: ReadonlyMap<string, GitStatus> = new Map([
      ["/work/group/api", GitFixtures.status([GitFixtures.entry("a.ts", FileState.Unmodified, FileState.Modified)])],
      [deep, GitFixtures.status()]
    ]);
    const picker: GitPickerFixture = await GitPickerFixture.renderAsync(["/work/group"], changed);
    picker.element.style.width = "16rem";
    await picker.answerAsync("/work/group", new GitRepositoryScan(ScanEnd.Complete, ["/work/group/api", deep]));
    await picker.openAsync();
    const pane: HTMLElement | null = document.querySelector<HTMLElement>(".cdk-overlay-pane");
    if (!Object.isNull(pane))
      await page.screenshot({ element: pane, path: `${screenshots}/git-repository-picker-paths-${mode}.png` });
    const rem: number = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const [first, second] = picker.items();
    const partOf = (item: HTMLElement | undefined, part: string): HTMLElement => item?.querySelector<HTMLElement>(`.nol-menu-item-${part}`) ?? document.body;
    const middleOf = (bounds: DOMRect): number => bounds.top + bounds.height / 2;
    const inRem = (pixels: number): number => Math.round(pixels / rem * 100) / 100;
    const lines = (item: HTMLElement | undefined): readonly number[] => {
      const [label, branch, path] = ["label", "description", "detail"].map(t => partOf(item, t).getBoundingClientRect());
      return [inRem((branch?.top ?? 0) - (label?.bottom ?? 0)) >= 0 ? 1 : 0, inRem((path?.top ?? 0) - (branch?.bottom ?? 0)) >= 0 ? 1 : 0,
        inRem((branch?.left ?? 0) - (label?.left ?? 0)), inRem((path?.left ?? 0) - (label?.left ?? 0))];
    };
    const label: DOMRect = partOf(first, "label").getBoundingClientRect();
    const probe: HTMLElement = document.createElement("div");
    probe.style.font = "var(--nol-text-small) var(--nol-font-mono)";
    probe.style.color = "var(--nol-text-muted)";
    pane?.append(probe);
    const path: HTMLElement = partOf(second, "detail");
    const style: CSSStyleDeclaration = getComputedStyle(path);

    expect([lines(first), lines(second)]).toEqual([[1, 1, 0, 0], [1, 1, 0, 0]]);
    expect([partOf(first, "detail").textContent?.trim(), path.textContent?.trim()]).toEqual(["/work/group/api", deep]);
    expect([inRem(middleOf(partOf(first, "value").getBoundingClientRect()) - middleOf(label)), inRem(middleOf(partOf(first, "check").getBoundingClientRect()) - middleOf(label))]).toEqual([0, 0]);
    expect([path.scrollWidth > path.clientWidth, path.getBoundingClientRect().right <= (second?.getBoundingClientRect().right ?? 0)]).toEqual([true, true]);
    expect([style.fontFamily, style.fontSize, style.color]).toEqual([getComputedStyle(probe).fontFamily, getComputedStyle(probe).fontSize, getComputedStyle(partOf(second, "description")).color]);
    probe.remove();
  });
});
