/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { DialogRef } from "@angular/cdk/dialog";
import { ApplicationRef, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { HostAccount, HostRepository, HostRepositoryList } from "@noldova/git.hosting.protocol";
import { DefaultTheme, DialogService } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import type {} from "@vitest/browser-playwright";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";

import { GitCloneDialogComponent } from "../../../../src/app/components/git-clone-dialog/git-clone-dialog.component.ts";
import { GitHostCardState } from "../../../../src/app/enums/git-host-card-state.ts";
import { GitHostFeature } from "../../../../src/app/enums/git-host-feature.ts";
import { GitHostCard } from "../../../../src/app/models/git-host-card.ts";
import { GitCloneFolders } from "../../../../src/app/services/git-clone-folders.ts";
import { GitHostAccounts } from "../../../../src/app/services/git-host-accounts.ts";
import { GitLayout } from "../../../fixtures/git-layout.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";

describe("GitCloneDialogComponent in the kit's look", () => {
  const screenshots: string = "../../../../../../_build/window/screenshots";
  const rem = (pixels: number): number => Math.round(pixels / parseFloat(getComputedStyle(document.documentElement).fontSize) * 1000) / 1000;
  const box = (element: Element | null): DOMRect => element?.getBoundingClientRect() ?? new DOMRect();
  const opened: DialogRef<unknown, GitCloneDialogComponent>[] = [];

  const resolve = (color: string): string => {
    const probe: HTMLSpanElement = document.createElement("span");
    probe.style.color = color;
    document.body.append(probe);
    const resolved: string = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  };

  const tick = (): void => {
    TestBed.inject(ApplicationRef).tick();
  };

  const untilAsync = async (done: () => boolean): Promise<void> => {
    for (;;) {
      tick();
      if (done())
        return;
      await new Promise(resolve => {
        setTimeout(resolve);
      });
    }
  };

  afterEach(async () => {
    for (const dialog of opened.splice(0))
      dialog.close();
    localStorage.removeItem("git.cloneParent");
    GitCloneFolders.restore();
    await page.viewport(1280, 800);
  });

  async function openAsync(clone: Promise<JsonValue>): Promise<HTMLElement> {
    GitCloneFolders.remember("/home/example-user/projects");
    const host: FakeWindowPartContext = new FakeWindowPartContext();
    host.answer("requestAsync", async () => new HostRepositoryList([
      new HostRepository("example-user/site", "https://github.com/example-user/site.git", false, null, "example-user", false),
      new HostRepository("example-org/a-repository-with-a-long-name-that-the-row-cuts-with-an-ellipsis", "https://github.com/example-org/long.git", true, null, "example-org", false),
      new HostRepository("example-org/notes", "https://github.com/example-org/notes.git", true, null, "example-org", true)
    ], false).toJson());
    onTestFinished(GitHostAccounts.provide(host, { id: "git-github.account", host: "GitHub", column: "GitHub", mark: "GH", markColor: "#24292f", signIn: Object,
      cards: signal([new GitHostCard("example-user", "Signed in", GitHostCardState.SignedIn, "Signed in", "7", new HostAccount("example-user", null, null, []))]),
      features: [GitHostFeature.CloneList] }));
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    context.answer("requestAsync", async () => clone);
    const dialog = TestBed.inject(DialogService).open(GitCloneDialogComponent, ".url");
    dialog.componentRef?.setInput("context", context);
    opened.push(dialog);
    const element: unknown = dialog.componentRef?.location.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The dialog didn't open.");
    tick();
    element.querySelector<HTMLElement>("[data-nol-value='git-github.account 7']")?.click();
    await untilAsync(() => element.querySelectorAll(".repository").length === 3);
    element.querySelectorAll<HTMLElement>(".repository")[2]?.click();
    tick();
    return element;
  }

  it.each(AppearanceFixture.modes)("lines the tabs, the filter and Refresh, the list and the one-path destination up on the dialog's content edges, with each owner, row name, Fork and Private inset 0.5rem, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    const element: HTMLElement = await openAsync(new Promise(() => undefined));
    const surface: HTMLElement = element.querySelector<HTMLElement>("nol-dialog") ?? element;
    const [pills = new DOMRect(), filter = new DOMRect(), refresh = new DOMRect(), list = new DOMRect(), label = new DOMRect(), path = new DOMRect(),
      choose = new DOMRect()] = [".sources", ".filter", ".refresh", ".repositories", ".destination .label", ".path", ".choose"].map(t => box(element.querySelector(t)));
    const rows: readonly HTMLElement[] = [...element.querySelectorAll<HTMLElement>(".repository")];
    const row: DOMRect = box(rows[1] ?? null);
    const rowName: DOMRect = box(rows[1]?.querySelector(".name") ?? null);
    const privateText: DOMRect = box(rows[1]?.querySelector(".private") ?? null);
    const [forkRow = new DOMRect(), forkName = new DOMRect(), fork = new DOMRect(), forkPrivate = new DOMRect()] = [rows[2] ?? null, rows[2]?.querySelector(".name"),
      rows[2]?.querySelector(".fork"), rows[2]?.querySelector(".private")].map(t => box(t ?? null));
    const owners: readonly HTMLElement[] = [...element.querySelectorAll<HTMLElement>(".owner")];
    const ownerText = (owner: HTMLElement | undefined): DOMRect => {
      const range: Range = document.createRange();
      range.selectNodeContents(owner ?? element);
      return range.getBoundingClientRect();
    };
    const firstRow: DOMRect = box(rows[0] ?? null);

    expect([filter, list, label].map(t => rem(t.left - pills.left))).toEqual([0, 0, 0]);
    expect([rem(refresh.right - list.right), rem(refresh.left - filter.right), rem(choose.right - list.right), rem(choose.left - path.right),
      rem(path.left - label.right), rem(path.top + path.height / 2 - (label.top + label.height / 2)), rem(choose.top + choose.height / 2 - (path.top + path.height / 2))])
      .toEqual([0, 0.5, 0, 0.5, 0.5, 0, 0]);
    expect([rem(list.top - filter.bottom), rem(list.height), rem(row.height), rem(rowName.left - row.left), rem(row.right - privateText.right),
      rem(rowName.right - privateText.left) <= -0.5]).toEqual([0.5, 13.5, 1.5, 0.5, 0.5, true]);
    expect([RowLook.of(rows.slice(1, 3)), RowLook.lostClicksOf(rows.slice(1, 3))]).toEqual([RowLook.kit, 0]);
    expect([owners.map(t => (t.textContent ?? "").trim()), owners.map(t => rem(ownerText(t).left - box(t).left)),
      rem(box(owners[0] ?? null).height), rem(firstRow.top - box(owners[0] ?? null).bottom), getComputedStyle(owners[0] ?? element).fontWeight])
      .toEqual([["example-user", "example-org"], [0.5, 0.5], 1.5, 0.125, "600"]);
    expect([rem(fork.left - forkName.right) >= 0.5, rem(forkPrivate.left - fork.right), rem(forkRow.right - forkPrivate.right)]).toEqual([true, 0.5, 0.5]);
    expect([getComputedStyle(rows[2] ?? element).backgroundColor, rows[2]?.getAttribute("aria-selected"), getComputedStyle(rows[1]?.querySelector(".name") ?? element).textOverflow])
      .toEqual([resolve("var(--nol-selected)"), "true", "ellipsis"]);
    expect(GitLayout.problemsOf(surface)).toEqual([]);

    await page.screenshot({ element: surface, path: `${screenshots}/git-clone-dialog-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("fits the app's narrowest window, 640 by 480, with nothing clipped, scrolled out of view, outside it or overlapping, and shows the clone's progress across the content, in %s mode", async mode => {
    AppearanceFixture.apply(DefaultTheme.theme, mode);
    await page.viewport(640, 480);
    const element: HTMLElement = await openAsync(new Promise(() => undefined));
    const surface: HTMLElement = element.querySelector<HTMLElement>("nol-dialog") ?? element;
    const fits: readonly string[] = GitLayout.problemsOf(surface);
    element.querySelector<HTMLElement>(".clone")?.click();
    await untilAsync(() => !Object.isNull(element.querySelector(".progress-text")));
    const [list = new DOMRect(), bar = new DOMRect(), text = new DOMRect()] = [".repositories", ".progress", ".progress-text"].map(t => box(element.querySelector(t)));

    const scrolled: readonly string[] = [surface, ...surface.querySelectorAll<HTMLElement>("*")].filter(t => !t.classList.contains("repositories") && ["auto", "scroll"].includes(getComputedStyle(t).overflowY)
      && t.scrollHeight > t.clientHeight + 1)
      .map(t => `${t.tagName.toLowerCase()}.${t.className} ${rem(t.scrollHeight - t.clientHeight)}`);
    expect([fits, scrolled, rem(box(surface).right - box(document.body).right) <= 0]).toEqual([[], [], true]);
    expect([rem(bar.left - list.left), rem(bar.width - list.width), rem(text.top - bar.bottom),
      rem(text.left - list.left)]).toEqual([0, 0, 0.25, 0]);
    expect(GitLayout.problemsOf(surface)).toEqual([]);

    await page.screenshot({ element: surface, path: `${screenshots}/git-clone-dialog-narrowest-${mode}.png` });
  });
});
