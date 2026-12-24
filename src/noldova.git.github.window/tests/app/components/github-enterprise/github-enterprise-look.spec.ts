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
import { GitHostAccounts } from "@noldova/git.window";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { GitHubEnterpriseComponent } from "../../../../src/app/components/github-enterprise/github-enterprise.component.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";
import { SystemFixture } from "../../../fixtures/system.fixture.ts";

@Component({
  selector: "nol-git-github-enterprise-body",
  imports: [GitHubEnterpriseComponent],
  template: "<div class=\"body\"><nol-git-github-enterprise /></div>",
  styles: [
    ".body { box-sizing: border-box; width: 32rem; padding: 1rem 1.5rem; background: var(--nol-panel); color: var(--nol-text);"
    + " font-family: var(--nol-font-sans); font-size: var(--nol-text-panel); line-height: var(--nol-line-panel); }"
  ]
})
class DialogBodyComponent {
}

const mona: HostAccountEntry = new HostAccountEntry(2, HostSignIn.signedIn(new HostAccount("monalisa", "Mona", null, ["repo"])), "ghe.example.com");
const screenshots: string = "../../../../../../_build/github-window/screenshots";

async function openAsync(mode: ThemeMode, chosen: string | null, hint: string | null = null, entry: HostAccountEntry = mona): Promise<ComponentFixture<DialogBodyComponent>> {
  AppearanceFixture.apply(DefaultTheme.theme, mode);
  const context = new FakeWindowPartContext();
  new RequestAnswers(context).answer(GitHubNames.readAccountsMethod, new HostAccountList([entry], undefined, hint).toJson());
  TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }, { provide: GitHostAccounts.chosenAccount, useValue: chosen }] });
  const fixture = TestBed.createComponent(DialogBodyComponent);
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  return fixture;
}

function one(root: HTMLElement, selector: string): DOMRect {
  const found = root.querySelector(selector);
  if (!(found instanceof HTMLElement))
    throw new Error(`Nothing matches ${selector}.`);
  return found.getBoundingClientRect();
}

function all(root: HTMLElement, selector: string): DOMRect[] {
  return [...root.querySelectorAll(selector)].filter(t => t instanceof HTMLElement).map(t => t.getBoundingClientRect());
}

const waits = AppearanceFixture.modes.flatMap(mode => SystemFixture.names.map(system => [mode, system] as const));

describe("GitHubEnterpriseComponent in the kit's look", () => {
  afterEach(() => {
    AppearanceFixture.reset();
  });

  it.each(AppearanceFixture.modes)("lines the title, the notes and both fields up on one start edge, each field growing to its button at the row's end, in %s mode",
    async mode => {
      const fixture = await openAsync(mode, null);
      const root: HTMLElement = fixture.nativeElement;
      const section = one(root, ".nol-git-github-setting");
      const start: number = one(root, ".nol-git-github-setting-title").left;
      const rows = [...root.querySelectorAll(".nol-git-github-field-row")].filter(t => t instanceof HTMLElement);

      expect(rows).toHaveLength(2);
      AppearanceFixture.expectPixels(start - section.left, AppearanceFixture.toPixels(0.875));
      for (const box of [...all(root, ".nol-git-github-field"), ...all(root, ".nol-git-github-setting-note")])
        AppearanceFixture.expectPixels(box.left, start);
      for (const row of rows) {
        const field = one(row, ".nol-git-github-field");
        const button = one(row, "button");
        const box = row.getBoundingClientRect();
        AppearanceFixture.expectPixels(button.right, box.right);
        AppearanceFixture.expectPixels(button.left - field.right, Number.parseFloat(getComputedStyle(row).columnGap));
        AppearanceFixture.expectPixels(field.height, button.height);
        AppearanceFixture.expectPixels(field.top, button.top);
        expect(field.width).toBeGreaterThan(button.width);
      }
      await page.screenshot({ path: `${screenshots}/enterprise-${mode}.png`, element: root.querySelector(".body") ?? root });
    });

  it.each(waits)("sets the sign-in's wait on the title's start edge, under its note where the system may ask, once it lasts, in %s mode on %s", async (mode, system) => {
    SystemFixture.show(system);
    const fixture = await openAsync(mode, null, null, new HostAccountEntry(1, HostSignIn.restoring()));
    const root: HTMLElement = fixture.nativeElement;
    const start: number = one(root, ".nol-git-github-setting-title").left;

    expect(await SystemFixture.revealAsync(root, ".nol-git-github-wait")).toBe(true);
    AppearanceFixture.expectPixels(one(root, "nol-spinner").left, start);
    const notes: readonly DOMRect[] = [...root.querySelectorAll(".nol-git-github-setting-note")].map(t => t.getBoundingClientRect());
    expect(notes.map(t => [Math.round(t.left - start), t.bottom < one(root, "[role=status]").top])).toEqual(system === "Windows" ? [] : [[0, true]]);
    await page.screenshot({ path: `${screenshots}/enterprise-wait-${system}-${mode}.png`, element: root.querySelector(".body") ?? root });
  });

  it.each(AppearanceFixture.modes)("shows a connected account with its server under its name, and both actions on the name's start edge, in %s mode", async mode => {
    const fixture = await openAsync(mode, "2");
    const root: HTMLElement = fixture.nativeElement;
    const name = one(root, ".nol-git-github-account-text");
    const actions = all(root, "button");

    expect([...root.querySelectorAll(".nol-git-github-account-text > *")].map(t => t.textContent?.trim())).toEqual(["Mona", "monalisa · ghe.example.com"]);
    AppearanceFixture.expectPixels(actions[0]?.left ?? Number.NaN, one(root, ".nol-git-github-account").left);
    expect(actions.map(t => t.top - (actions[0]?.top ?? 0))).toEqual([0, 0]);
    expect(name.left).toBeGreaterThan(one(root, ".nol-git-github-account").left);
    await page.screenshot({ path: `${screenshots}/enterprise-account-${mode}.png`, element: root.querySelector(".body") ?? root });
  });

  it.each(AppearanceFixture.modes)("says that the accounts aren't kept in the banner a failed connect has, under the account and on its start edge, in %s mode", async mode => {
    const fixture = await openAsync(mode, "2", "Unlock the system's keyring, then restart the app.");
    const root: HTMLElement = fixture.nativeElement;
    const banner = one(root, ".nol-git-github-banner");

    expect([...root.querySelectorAll(".nol-git-github-banner-text > span")].map(t => t.textContent?.trim())).toEqual(["The app can't save changes to your accounts. They last only until it closes.",
      "Unlock the system's keyring, then restart the app."]);
    AppearanceFixture.expectPixels(banner.left, one(root, ".nol-git-github-account").left);
    expect(banner.top).toBeGreaterThan(all(root, "button").at(-1)?.bottom ?? Number.NaN);
    await page.screenshot({ path: `${screenshots}/enterprise-not-kept-${mode}.png`, element: root.querySelector(".body") ?? root });
  });
});
