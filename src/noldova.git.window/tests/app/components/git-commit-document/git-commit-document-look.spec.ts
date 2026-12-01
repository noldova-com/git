/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type ComponentFixture, TestBed } from "@angular/core/testing";
import { GitCommit, GitCommitDetail, GitGraph, GitGraphCommit, GitRef, LineKind, RefKind } from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";

import { GitHistoryComponent } from "../../../../src/app/components/git-history/git-history.component.ts";
import { GitPart } from "../../../../src/app/enums/git-part.ts";
import { GitCommitView } from "../../../../src/app/models/git-commit-view.ts";
import { GitViewOptions } from "../../../../src/app/services/git-view-options.ts";
import { GitViewing } from "../../../../src/app/services/git-viewing.ts";
import { FixtureLine, GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitLayout } from "../../../fixtures/git-layout.fixture.ts";
import { GitViewFixture } from "../../../fixtures/git-view.fixture.ts";

describe("GitCommitDocumentComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";
  const rem = (pixels: number): number => Math.round(pixels / parseFloat(getComputedStyle(document.documentElement).fontSize) * 1000) / 1000;
  const box = (element: Element | null): DOMRect => element?.getBoundingClientRect() ?? new DOMRect();
  const commit: GitGraphCommit = new GitGraphCommit(new GitCommit("c".repeat(40), ["d".repeat(40)], "Sample Author", "2026-11-20T14:02:00Z", "Follow renames"),
    "author@example.com", []);
  const answers = {
    ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.diff": GitFixtures.diff("src/services/reader.ts", new FixtureLine(LineKind.Added, "one")).toJson(),
    "git.commitDetail": new GitCommitDetail("c".repeat(40), "", "Sample Author", "author@example.com", "2026-11-20T14:02:00Z", false).toJson()
  };

  const graph: GitGraph = new GitGraph([
    new GitGraphCommit(new GitCommit("a".repeat(40), ["c".repeat(40)], "Sample Author", "2026-11-21T09:10:00Z", "Keep each path"), "author@example.com",
      [new GitRef(RefKind.Head, "main"), new GitRef(RefKind.Branch, "main")]),
    commit
  ], false);

  const resolve = (color: string): string => {
    const probe: HTMLSpanElement = document.createElement("span");
    probe.style.color = color;
    document.body.append(probe);
    const resolved: string = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  };

  const fill = async (view: GitViewFixture): Promise<DOMRect> => {
    view.element.style.width = "50rem";
    view.element.style.height = "30rem";
    await view.fixture.whenStable();
    return box(view.element);
  };

  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      AppearanceFixture.reset();
    }
  });

  it.each(AppearanceFixture.modes)("lays the chosen commit out across a document's width with its text on one edge 0.75rem in, nothing cut, on the document's background with none of its own, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      onTestFinished(() => GitViewing.showChanges(GitFixtures.folder));
      GitViewing.show(new GitCommitView(GitFixtures.folder, commit));
      const view: GitViewFixture = await GitViewFixture.renderCommitDocumentAsync(answers, ".detail .files");
      const host: DOMRect = await fill(view);
      const starts: readonly number[] = [".id-row", ".subject", ".author", ".actions"].map(t => rem(box(view.find(t)).left - host.left));

      expect(starts).toEqual([0.75, 0.75, 0.75, 0.75]);
      expect([rem(box(view.find(".id-row")).top - host.top), rem(host.right - box(view.find(".id-row")).right)]).toEqual([0.75, 0.75]);
      expect([view.element.scrollWidth <= view.element.clientWidth, getComputedStyle(view.element).backgroundColor, GitLayout.problemsOf(view.element)])
        .toEqual([true, "rgba(0, 0, 0, 0)", []]);
      await page.screenshot({ element: view.element, path: `${screenshots}/git-commit-document-${mode}.png` });
    });

  it.each(AppearanceFixture.modes)("shows History beside the Commit document of the commit chosen in it, each with its text 0.75rem in and nothing cut, in %s mode",
    async mode => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      await page.viewport(1680, 800);
      onTestFinished(async () => await page.viewport(1280, 800));
      GitViewOptions.parts.set([GitPart.View, GitPart.History]);
      onTestFinished(() => GitViewOptions.parts.set(null));
      onTestFinished(() => GitViewing.showChanges(GitFixtures.folder));
      const view: GitViewFixture = await GitViewFixture.renderCommitDocumentAsync({ ...answers, "git.graph": graph.toJson() }, ".empty-view");
      const history: ComponentFixture<GitHistoryComponent> = TestBed.createComponent(GitHistoryComponent);
      history.componentRef.setInput("instance", GitFixtures.folder);
      history.autoDetectChanges();
      const row: HTMLElement = document.createElement("div");
      row.style.cssText = "display: flex; width: 100rem; height: 30rem;";
      const left: HTMLElement = history.nativeElement;
      left.style.flex = "0 0 60rem";
      left.style.height = "100%";
      view.element.style.flex = "0 0 40rem";
      view.element.style.height = "100%";
      row.append(left, view.element);
      document.body.append(row);
      onTestFinished(() => row.remove());
      await view.untilAsync(() => left.querySelectorAll("[role=option]").length === 2);
      left.querySelectorAll<HTMLElement>("[role=option]")[1]?.click();
      await view.waitForAsync(".detail .files");
      await view.fixture.whenStable();
      const area: DOMRect = box(view.element);

      expect([view.texts(".subject"), rem(box(view.find(".id-row")).left - area.left), view.element.scrollWidth <= view.element.clientWidth,
        area.right <= window.innerWidth, GitLayout.problemsOf(view.element), GitLayout.problemsOf(left)])
        .toEqual([["Follow renames"], 0.75, true, true, [], []]);
      await page.screenshot({ element: row, path: `${screenshots}/git-history-commit-document-${mode}.png` });
    });

  it.each(AppearanceFixture.modes)("says how to choose a commit, muted, 0.75rem in from the document's edges, on its background, while none is chosen, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const view: GitViewFixture = await GitViewFixture.renderCommitDocumentAsync(answers, ".empty-view");
    const host: DOMRect = await fill(view);
    const empty: HTMLElement = view.find(".empty-view");
    const text: DOMRect = box(empty);

    expect([view.texts(".empty-view"), rem(text.left - host.left), rem(text.top - host.top), rem(host.right - text.right)])
      .toEqual([["Choose a commit to see its details"], 0.75, 0.75, 0.75]);
    expect([getComputedStyle(empty).color, getComputedStyle(view.element).backgroundColor, view.element.scrollWidth <= view.element.clientWidth, GitLayout.problemsOf(view.element)])
      .toEqual([resolve("var(--nol-text-muted)"), "rgba(0, 0, 0, 0)", true, []]);
    await page.screenshot({ element: view.element, path: `${screenshots}/git-commit-document-empty-${mode}.png` });
  });
});
