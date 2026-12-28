/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type {} from "@vitest/browser-playwright";
import { Component } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FileChangeKind, HostChanges, HostPullRequestConflicts, HostPullRequestFile, HostPullRequestFiles, HostReference } from "@noldova/git.hosting.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { GitPullRequestConflictsComponent } from "../../../../src/app/components/git-pull-request-conflicts/git-pull-request-conflicts.component.ts";
import { GitPullRequestFilesComponent } from "../../../../src/app/components/git-pull-request-files/git-pull-request-files.component.ts";
import { DeepRows } from "../../../fixtures/deep-rows.fixture.ts";
import { KitIcon } from "../../../fixtures/kit-icon.fixture.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";
import { TestPullRequestHost } from "../../../fixtures/test-pull-request-host.fixture.ts";

const reference: HostReference = new HostReference("git-example", "fabrikam", "3f2504e0-4f89-11d3-9a0c-0305e82c3301", 752);
const HEAD: string = "9fceb02d0ae598e95dc970b74767f19372d61af8";
const LONG: string = `src/${"markdown-note-exports/".repeat(8)}timeline.ts`;

@Component({
  selector: "nol-git-test-document",
  imports: [GitPullRequestConflictsComponent, GitPullRequestFilesComponent],
  template: "<div class=\"document\"><nol-git-pull-request-files [host]=\"host\" [reference]=\"reference\" url=\"https://example.com/fabrikam/site/pulls/752\" />"
    + "<nol-git-pull-request-conflicts [host]=\"host\" [reference]=\"reference\" url=\"https://example.com/fabrikam/site/pulls/752\" [changes]=\"changes\" /></div>",
  styles: [
    ".document { box-sizing: border-box; width: 30rem; color: var(--nol-text); font-family: var(--nol-font-sans); font-size: var(--nol-text-panel);"
    + " line-height: var(--nol-line-panel); }"
  ]
})
class DocumentComponent {
  protected readonly host: TestPullRequestHost = new TestPullRequestHost();
  protected readonly reference: HostReference = reference;
  protected readonly changes: HostChanges = HostChanges.uncounted("feature/export-notes", "main", HEAD);
}

async function openAsync(mode: ThemeMode, paths: readonly string[] = []): Promise<ComponentFixture<DocumentComponent>> {
  AppearanceFixture.apply(DefaultTheme.theme, mode);
  const context = new FakeWindowPartContext();
  const requests = new RequestAnswers(context);
  requests.answer(TestPullRequestHost.changesMethod, new HostPullRequestFiles(HEAD, null, [
    new HostPullRequestFile(LONG, FileChangeKind.Modified, null), new HostPullRequestFile("docs/guide.md", FileChangeKind.Renamed, "guide.md"),
    ...paths.map(t => new HostPullRequestFile(t, FileChangeKind.Modified, null)),
    ...Array.from({ length: 8 }, (_, i) => new HostPullRequestFile(`f${String(i)}.ts`, FileChangeKind.Added, null))], true).toJson());
  requests.answer(TestPullRequestHost.conflictsMethod, new HostPullRequestConflicts([LONG, "README.md"], false).toJson());
  TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
  const fixture = TestBed.createComponent(DocumentComponent);
  fixture.autoDetectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  return fixture;
}

function find(root: Element, selector: string): HTMLElement {
  const found = root.querySelector(selector);
  if (!(found instanceof HTMLElement))
    throw new Error(`Nothing matches ${selector}.`);
  return found;
}

function px(rem: number): number {
  return AppearanceFixture.toPixels(rem);
}

const screenshots: string = "../../../../../../_build/window/screenshots";

describe("The pull request's Files and Conflicts tabs in the kit's look", () => {
  afterEach(() => {
    AppearanceFixture.reset();
  });

  it.each(AppearanceFixture.modes)("starts a folder row's icon at its inset with the hint and the cap, steps its files in with their badge and letter, and cuts a long"
    + " folder at the row's end, with the layout button at the header's end, in %s mode", async mode => {
    const root: HTMLElement = (await openAsync(mode)).nativeElement;
    const tab = find(root, "nol-git-pull-request-files");
    const folder = find(tab, ".row.folder");
    const box = folder.getBoundingClientRect();
    const icon = find(folder, ".ms").getBoundingClientRect();
    const file = find(tab, ".row:not(.folder)");
    const badge = find(file, "nol-file-badge").getBoundingClientRect();
    const letter = find(file, ".letter").getBoundingClientRect();
    const long = find(tab, ".row.folder[title^='src/'] .path");
    const header = find(tab, "nol-section-header");
    const layout = find(header, "button.layout");
    const label: Range = document.createRange();
    label.selectNodeContents(find(header, "[role=heading]"));
    const hint = find(tab, ".hint-text").getBoundingClientRect();
    const cap = find(tab, ".cap").getBoundingClientRect();

    AppearanceFixture.expectPixels(box.width, tab.getBoundingClientRect().width);
    AppearanceFixture.expectPixels(icon.left - box.left, px(0.25));
    AppearanceFixture.expectPixels(badge.left - file.getBoundingClientRect().left, px(1.75));
    AppearanceFixture.expectPixels(find(file, ".path").getBoundingClientRect().left - badge.right, px(0.5));
    AppearanceFixture.expectPixels(file.getBoundingClientRect().right - letter.right, px(0.25));
    AppearanceFixture.expectPixels(box.right - long.getBoundingClientRect().right, px(0.25));
    expect(long.scrollWidth).toBeGreaterThan(long.clientWidth);
    AppearanceFixture.expectPixels(header.getBoundingClientRect().height, px(1.5));
    AppearanceFixture.expectPixels(label.getBoundingClientRect().left, icon.left);
    expect(RightEdge.missesOf(file, RightEdge.endOf(layout), [".letter"])).toEqual([]);
    AppearanceFixture.expectPixels(hint.left, icon.left);
    AppearanceFixture.expectPixels(cap.left + px(0.25), icon.left);
    expect([RowLook.of(tab.querySelectorAll(".row")), RowLook.lostClicksOf([...tab.querySelectorAll(".row")].slice(0, 3))]).toEqual([RowLook.kit, 0]);
    expect(RowLook.underHeadersOf(tab)).toEqual([0.125]);
    await page.screenshot({ element: tab, path: `${screenshots}/git-pull-request-files-${mode}.png` });
    await KitIcon.expectNeutralAsync(tab, ".row.folder .ms");
  });

  it("keeps a deep file's letter in its row at the narrowest dock, and indents it by its whole depth in a wide page", async () => {
    const root: HTMLElement = (await openAsync(ThemeMode.Light, DeepRows.paths)).nativeElement;
    const column = find(root, ".document");
    const rows = DeepRows.paths.map(t => find(root, `.row[title="${t}"]`));
    const wide = DeepRows.startsOf(rows).map(t => t / px(1));
    const cut = rows.flatMap(t => DeepRows.cutOf(t, ".letter"));
    column.style.width = "var(--nol-dock-min-size)";

    expect([wide, cut]).toEqual([[1.75, 3.25, 4.75, 6.25, 7.75], []]);
    expect([rows.flatMap(t => DeepRows.cutOf(t, ".letter")), rows.every(t => find(t, ".path").clientWidth > 0)]).toEqual([[], true]);
  });

  it.each(AppearanceFixture.modes)("lays a conflict row out as a file row: its icon at the inset and a long path cut at the row's end, in %s mode", async mode => {
    const root: HTMLElement = (await openAsync(mode)).nativeElement;
    const file = find(find(root, "nol-git-pull-request-files"), ".row").getBoundingClientRect();
    const tab = find(root, "nol-git-pull-request-conflicts");
    const row = find(tab, ".row");
    const box = row.getBoundingClientRect();
    const icon = find(row, ".icon").getBoundingClientRect();
    const path = find(row, ".path");

    AppearanceFixture.expectPixels(box.height, file.height);
    AppearanceFixture.expectPixels(box.width, tab.getBoundingClientRect().width);
    AppearanceFixture.expectPixels(icon.left - box.left, px(0.25));
    AppearanceFixture.expectPixels(path.getBoundingClientRect().left - icon.right, px(0.5));
    AppearanceFixture.expectPixels(box.right - path.getBoundingClientRect().right, px(0.25));
    expect(path.scrollWidth).toBeGreaterThan(path.clientWidth);
    expect([RowLook.of(tab.querySelectorAll(".row")), RowLook.lostClicksOf([...tab.querySelectorAll(".row")].slice(0, 3))]).toEqual([RowLook.kit, 0]);
  });
});
