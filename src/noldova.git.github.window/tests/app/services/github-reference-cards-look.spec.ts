/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type {} from "@vitest/browser-playwright";
import { Component, input, type InputSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { CheckState, HostActivityReference, HostBranch, HostCommit, HostPerson, HostPullRequestHead, HostReference, HostRun, ReferenceKind } from "@noldova/git.hosting.protocol";
import { DefaultTheme, type LinkReference, LinkReferenceCardComponent, LinkReferenceChipComponent, type ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { GitHubLooks } from "../../../src/app/services/github-looks.ts";
import { GitHubReferenceLooks } from "../../../src/app/services/github-reference-looks.ts";

@Component({
  selector: "nol-git-github-reference-cards",
  imports: [LinkReferenceCardComponent, LinkReferenceChipComponent],
  template: "<div class=\"column\"><p class=\"line\">See <a nol-link-reference-chip [reference]=\"reference()\" [href]=\"href()\"></a> for it.</p>"
    + "@if (isOpen() && reference().state; as state) {<nol-link-reference-card class=\"open\" [reference]=\"reference()\" [state]=\"state\""
    + " [isInMessage]=\"true\" />}</div>",
  styles: [
    ".column { box-sizing: border-box; width: 36rem; padding: 1rem 1rem 14rem; color: var(--nol-text); background: var(--nol-surface);"
    + " font-family: var(--nol-font-sans); font-size: var(--nol-text-panel); line-height: var(--nol-line-panel); }",
    ".open { display: block; margin-top: 0.5rem; }"
  ]
})
class CardsComponent {
  public readonly reference: InputSignal<LinkReference> = input.required<LinkReference>();
  public readonly href: InputSignal<string> = input.required<string>();
  public readonly isOpen: InputSignal<boolean> = input.required<boolean>();
}

const screenshots: string = "../../../../../_build/github-window/screenshots";
const sha: string = "1a23b654c9f0d17e2b8a4f6c3d5e7f9a0b1c2d3e";
const startedAt: number = Date.now() - 3_600_000;
const run: HostRun = new HostRun(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Run, "30433642"), "CI · macOS x64",
  CheckState.Failed, "https://github.com/octocat/hello-world/actions/runs/30433642", new HostPerson("monalisa", null, "https://github.com/monalisa"), "main",
  sha, startedAt, startedAt + 1_120_000, 1, 2186);
const commit: HostCommit = new HostCommit(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Commit, sha), sha,
  "Use the production sign-in limit in the key helper spec", `https://github.com/octocat/hello-world/commit/${sha}`,
  new HostPerson("monalisa", null, "https://github.com/monalisa"), startedAt, 3, 2, 1);
const branch: HostBranch = new HostBranch(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Branch, "feature/sign-in-limit"),
  "https://github.com/octocat/hello-world/tree/feature/sign-in-limit", sha, commit.title, commit.author, startedAt, new HostPullRequestHead(
    new HostReference("git-github", "octocat", "hello-world", 42), "Limit the sign-in to five tries a minute", "https://github.com/octocat/hello-world/pull/42",
    "feature/sign-in-limit", "main"));
const quietBranch: HostBranch = new HostBranch(new HostActivityReference("git-github", "octocat", "hello-world", ReferenceKind.Branch, "main"),
  "https://github.com/octocat/hello-world/tree/main", sha, commit.title, commit.author, startedAt, null);
const cards: readonly (readonly [string, LinkReference, string])[] = [
  ["run", GitHubReferenceLooks.ofRun(run, GitHubLooks.ofRun(run.state)), run.url],
  ["commit", GitHubReferenceLooks.ofCommit(commit, GitHubLooks.commit), commit.url],
  ["branch", GitHubReferenceLooks.ofBranch(branch, GitHubLooks.branch), branch.url],
  ["branch-without-pull-request", GitHubReferenceLooks.ofBranch(quietBranch, GitHubLooks.branch), quietBranch.url]
];

async function openAsync(mode: ThemeMode, reference: LinkReference, href: string, isOpen: boolean): Promise<ComponentFixture<CardsComponent>> {
  AppearanceFixture.apply(DefaultTheme.theme, mode);
  TestBed.configureTestingModule({});
  const fixture = TestBed.createComponent(CardsComponent);
  fixture.componentRef.setInput("reference", reference);
  fixture.componentRef.setInput("href", href);
  fixture.componentRef.setInput("isOpen", isOpen);
  fixture.autoDetectChanges();
  await fixture.whenStable();
  return fixture;
}

function find(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (Object.isNull(found))
    throw new Error(`Nothing matches ${selector}.`);
  return found;
}

describe("GitHub's CI run, commit and branch cards in the kit's look", () => {
  afterEach(async () => {
    try {
      (await AppearanceFixture.parkPointerAsync()).remove();
    }
    finally {
      AppearanceFixture.reset();
    }
  });

  it.each(AppearanceFixture.modes.flatMap(mode => cards.map(([name, reference, href]) => [mode, name, reference, href] as const)))(
    "draws the %s mode's %s card open under a message, with its state, title and place", async (mode, name, reference, href) => {
      const fixture = await openAsync(mode, reference, href, true);
      const root: HTMLElement = fixture.nativeElement;
      const card = find(root, ".open");

      expect(card.textContent).toContain(reference.state?.label);
      expect(card.textContent).toContain(reference.title);
      expect(card.textContent).toContain(reference.location?.split(" · ")[0]);
      await page.screenshot({ element: find(root, ".column"), path: `${screenshots}/${name}-card-open-${mode}.png` });
    });

  it.each(AppearanceFixture.modes.flatMap(mode => cards.map(([name, reference, href]) => [mode, name, reference, href] as const)))(
    "opens the %s mode's %s card from its chip on hover", async (mode, name, reference, href) => {
      const fixture = await openAsync(mode, reference, href, false);
      const root: HTMLElement = fixture.nativeElement;

      await PointerFixture.hoverAsync(find(root, "a[nol-link-reference-chip]"));

      await vi.waitFor(() => expect([...document.querySelectorAll("nol-link-reference-card")].map(t => String(t.textContent)).join(" "))
        .toContain(String(reference.title)), { timeout: 5_000 });
      await page.screenshot({ path: `${screenshots}/${name}-card-hover-${mode}.png` });
    });
});
