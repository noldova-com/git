/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, Injector, signal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitRemote, RemoteTransport } from "@noldova/git.protocol";
import { DefaultTheme } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";

import { GitWorkspacesComponent } from "../../../../src/app/components/git-workspaces/git-workspaces.component.ts";
import { GitWorkspaceView } from "../../../../src/app/enums/git-workspace-view.ts";
import type { GitWorkspace } from "../../../../src/app/models/git-workspace.ts";
import { GitRepositorySummary } from "../../../../src/app/models/git-repository-summary.ts";
import { GitWorkspaceHost } from "../../../../src/app/models/git-workspace-host.ts";
import { GitWorkspaceRow } from "../../../../src/app/models/git-workspace-row.ts";
import { GitWorkspaceSide } from "../../../../src/app/models/git-workspace-side.ts";
import { GitWorkspaceViewCount } from "../../../../src/app/models/git-workspace-view-count.ts";
import { GitRecentRepositories } from "../../../../src/app/services/git-recent-repositories.ts";
import { GitWorkspaceSides } from "../../../../src/app/services/git-workspace-sides.ts";
import { GitWorkspaces } from "../../../../src/app/services/git-workspaces.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";

describe("GitWorkspacesComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";

  afterEach(() => {
    AppearanceFixture.reset();
  });

  it.each(AppearanceFixture.modes)("ends the header's add glyph, shown at rest, the counts, a view's badge and a host's detail the content padding"
    + " inside the panel, and starts each 1.5rem section header's label where a row's icon starts, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    localStorage.clear();
    GitWorkspaces.restore();
    GitRecentRepositories.restore();
    onTestFinished(() => {
      localStorage.clear();
      GitWorkspaces.restore();
      GitRecentRepositories.restore();
    });
    const workspace: GitWorkspace = GitWorkspaces.create("Notes");
    GitWorkspaces.create("Site");
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.allow("openDocument");
    GitFixtures.setUp(context);
    const remote = new GitRemote("origin", "nas.home", "notes", RemoteTransport.Ssh);
    const row = new GitWorkspaceRow("/work/notes", signal(new GitRepositorySummary("/work/notes", GitFixtures.status([], null, { remote }), false, null)), signal(undefined), signal(false));
    const side = new GitWorkspaceSide(workspace.id, signal(GitWorkspaceView.Changed), computed(() => Object.values(GitWorkspaceView).map(t => new GitWorkspaceViewCount(t, 12))),
      signal(GitWorkspaceHost.listOf([row], () => null)), () => undefined);
    GitWorkspaceSides.of(context).follow(signal(side), signal(true), TestBed.inject(Injector));
    const fixture: ComponentFixture<GitWorkspacesComponent> = TestBed.createComponent(GitWorkspacesComponent);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    element.style.width = "16rem";
    await fixture.whenStable();
    await page.screenshot({ element, path: `${screenshots}/git-workspaces-${mode}.png` });
    const ends: readonly string[] = [".new", ".open-repositories .count", ".workspace .count", ".view .badge", ".host .small"];
    const rem: number = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const icon: number = element.querySelector(".workspace .material-symbols-rounded")?.getBoundingClientRect().left ?? 0;
    const textLeft = (header: Element): number => {
      const range: Range = document.createRange();
      range.selectNodeContents(header.querySelector("[role=heading]") ?? header);
      return Math.min(...[...range.getClientRects()].map(t => t.left));
    };
    const headers: Element[] = [...element.querySelectorAll("nol-section-header")];

    expect(RightEdge.missesOf(element, RightEdge.insideOf(element, RightEdge.contentInset()), ends)).toEqual([]);
    expect(getComputedStyle(element.querySelector(".nol-section-header-actions") ?? element).opacity).toBe("1");
    expect(headers.map(t => [(t.querySelector("[role=heading]") ?? t).textContent?.trim(), Math.round(t.getBoundingClientRect().height / rem * 1000) / 1000, Math.round((textLeft(t) - icon) / rem * 1000) / 1000]))
      .toEqual([["Workspaces", 1.5, 0], ["Views", 1.5, 0], ["Hosts", 1.5, 0]]);
    expect([RowLook.of(element.querySelectorAll(".row.view")), RowLook.underHeadersOf(element)]).toEqual([RowLook.kit, [0.125]]);
    expect([".row.workspace", ".row.view"].map(t => RowLook.lostClicksOf(element.querySelectorAll(t)))).toEqual([0, 0]);
  });
});
