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
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostAccount, HostAccountEntry, HostAccountList, HostSignIn } from "@noldova/git.hosting.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { GitHubAccountsComponent } from "../../../../src/app/components/github-accounts/github-accounts.component.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";

@Component({
  selector: "nol-git-github-live-updates-body",
  imports: [GitHubAccountsComponent],
  template: "<div class=\"body\"><nol-git-github-accounts /></div>",
  styles: [
    ".body { box-sizing: border-box; width: 32rem; padding: 1rem 1.5rem; background: var(--nol-panel); color: var(--nol-text);"
    + " font-family: var(--nol-font-sans); font-size: var(--nol-text-panel); line-height: var(--nol-line-panel); }"
  ]
})
class DialogBodyComponent {
}

const kim: HostSignIn = HostSignIn.signedIn(new HostAccount("kim", null, null, ["repo"]));
const screenshots: string = "../../../../../../_build/github-window/screenshots";

async function openAsync(mode: ThemeMode, events: HostSignIn | null): Promise<ComponentFixture<DialogBodyComponent>> {
  AppearanceFixture.apply(DefaultTheme.theme, mode);
  const context = new FakeWindowPartContext();
  const requests = new RequestAnswers(context);
  requests.answer(GitHubNames.readAccountsMethod, new HostAccountList([new HostAccountEntry(1, kim)]).toJson());
  requests.answer(GitHubNames.readSignInMethod, kim.toJson());
  requests.always(GitHubNames.readEventsSignInMethod, Object.isNull(events) ? null : events.toJson());
  requests.always(GitHubNames.readEventsStateMethod, null);
  TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
  const fixture = TestBed.createComponent(DialogBodyComponent);
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

function all(root: HTMLElement, selector: string): HTMLElement[] {
  return [...root.querySelectorAll(selector)].filter(t => t instanceof HTMLElement);
}

describe("GitHubLiveUpdatesComponent in the kit's look", () => {
  afterEach(() => {
    AppearanceFixture.reset();
  });

  it.each(AppearanceFixture.modes)("adds the Live updates row under the accounts on their start edge, off and then on, in %s mode", async mode => {
    const states: Map<string, HostSignIn> = new Map<string, HostSignIn>([["off", HostSignIn.signedOut()],
      ["on", HostSignIn.signedIn(new HostAccount("kim", null, null, []))]]);
    for (const [name, events] of states) {
      const fixture = await openAsync(mode, events);
      const root: HTMLElement = fixture.nativeElement;
      const sections = all(root, ".nol-git-github-setting");
      const last: HTMLElement | undefined = sections.at(-1);
      const start: number = all(root, ".nol-git-github-account")[0]?.getBoundingClientRect().left ?? Number.NaN;

      expect(last?.querySelector("h3")?.textContent?.trim()).toBe("Live updates");
      AppearanceFixture.expectPixels(last?.querySelector("h3")?.getBoundingClientRect().left ?? Number.NaN, start);
      AppearanceFixture.expectPixels(last?.querySelector("button")?.getBoundingClientRect().left ?? Number.NaN, start);
      AppearanceFixture.expectPixels(last?.getBoundingClientRect().top ?? Number.NaN, sections.at(-2)?.getBoundingClientRect().bottom ?? Number.NaN);
      await page.screenshot({ path: `${screenshots}/live-updates-${name}-${mode}.png`, element: root.querySelector(".body") ?? root });
      TestBed.resetTestingModule();
    }
  });

  it.each(AppearanceFixture.modes)("adds nothing to the accounts while live updates are off for this version, in %s mode", async mode => {
    const fixture = await openAsync(mode, null);

    expect(all(fixture.nativeElement, "h3").map(t => t.textContent?.trim())).not.toContain("Live updates");
  });
});
