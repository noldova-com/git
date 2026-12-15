/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FileState, type StatusEntry } from "@noldova/git.protocol";
import type { MockInstance } from "vitest";

import { ButtonPlace } from "./button-place.fixture.ts";
import { GitFixtures } from "./git-fixtures.fixture.ts";
import { MissingPartException } from "./missing-part.exception.ts";
import type { GitViewFixture } from "./git-view.fixture.ts";

export class GitFileRows {
  private static readonly DIALOG: string = "nol-git-discard-dialog";
  private static readonly KINDS: readonly string[] = ["meta-line", "removed-line", "added-line"];
  private static readonly TOKENS: readonly string[] = ["token-keyword", "token-comment"];

  private readonly view: GitViewFixture;

  public constructor(view: GitViewFixture) {
    this.view = view;
  }

  public static changed(path: string): StatusEntry {
    return GitFixtures.entry(path, FileState.Unmodified, FileState.Modified);
  }

  public static staged(path: string): StatusEntry {
    return GitFixtures.entry(path, FileState.Modified, FileState.Unmodified);
  }

  public static kindOf(element: Element): string {
    return GitFileRows.KINDS.find(t => element.classList.contains(t)) ?? "";
  }

  public static coloredOf(line: Element): string {
    return [...line.querySelectorAll("span")].filter(t => GitFileRows.TOKENS.includes(t.className)).map(t => `${t.className}:${t.textContent}`).join(" ");
  }

  public static async settleAsync(writes: readonly MockInstance[]): Promise<void> {
    await Promise.all(writes.flatMap(t => t.mock.results.map(u => u.value)));
  }

  public static actionsShownOf(row: HTMLElement): boolean {
    const actions: HTMLElement | null = row.querySelector<HTMLElement>(".actions");

    return !Object.isNull(actions) && getComputedStyle(actions).display !== "none";
  }

  // Whether each of the row's counts, kind and status letter can be seen, at its whole width.
  public static detailsShownOf(row: HTMLElement): readonly boolean[] {
    return [...row.querySelectorAll<HTMLElement>(".counts, .kind, .state")].map(t => getComputedStyle(t).clipPath === "none" && t.scrollWidth <= t.offsetWidth);
  }

  public static partOf<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T {
    const found: T | null = root.querySelector<T>(selector);
    if (Object.isNull(found))
      throw new MissingPartException(selector);

    return found;
  }

  public static hunkActionOf(row: HTMLElement): HTMLButtonElement {
    return GitFileRows.partOf<HTMLButtonElement>(row, ".hunk-action");
  }

  public static pressedOf(row: HTMLElement): readonly (string | null)[] {
    return [...row.querySelectorAll("button.line")].map(t => t.getAttribute("aria-pressed"));
  }

  public static codeLinesOf(row: HTMLElement): readonly HTMLElement[] {
    return [...row.querySelectorAll<HTMLElement>(".diff > .line:not(.hunk)")];
  }

  public static diffTextOf(row: HTMLElement): string | undefined {
    return row.querySelector(".diff")?.textContent;
  }

  public static diffLinesOf(row: HTMLElement): readonly string[] {
    return [...row.querySelectorAll(".diff > *")].map(t => t.textContent ?? "");
  }

  public listed(): readonly string[] {
    return this.view.all(".files > li > .folder-row > .folder, .files > li > .file .path")
      .map(t => t.classList.contains("folder") ? [...t.children].map(u => u.textContent).join(" ") : t.textContent ?? "");
  }

  public paths(): readonly string[] {
    return this.view.all(".file .path").map(t => t.textContent ?? "");
  }

  public layoutIcons(): readonly string[] {
    return this.view.texts(".layout button");
  }

  public insetOf(selector: string, inner: string): number {
    const outer: HTMLElement = this.view.find(selector);

    return this.view.rem(GitFileRows.partOf(outer, inner).getBoundingClientRect().left - outer.getBoundingClientRect().left);
  }

  public placeOf(row: HTMLElement, selector: string): ButtonPlace {
    const outer: DOMRect = row.getBoundingClientRect();
    const inner: DOMRect = GitFileRows.partOf(row, selector).getBoundingClientRect();

    return new ButtonPlace(this.view.rem(outer.right - inner.right), this.view.rem((inner.top + inner.bottom - outer.top - outer.bottom) / 2));
  }

  public rowOf(path: string): HTMLElement | undefined {
    return this.view.all(".file").find(t => t.querySelector(".path")?.textContent === path);
  }

  public async clickInGroupAsync(group: number, selector: string, writes: readonly MockInstance[]): Promise<void> {
    await this.writeAsync(this.view.find(`nol-git-file-group:nth-of-type(${group}) ${selector}`), writes);
  }

  public async writeAsync(button: HTMLElement | null, writes: readonly MockInstance[]): Promise<void> {
    button?.click();
    await GitFileRows.settleAsync(writes);
    await this.view.fixture.whenStable();
  }

  public async pressAsync(control: HTMLElement | null | undefined, done: () => boolean): Promise<void> {
    if (Object.isNullOrUndefined(control))
      throw new MissingPartException("control to press");
    await this.view.untilAsync(() => !control.matches(":disabled"));
    control.closest<HTMLElement>(".file")?.querySelector<HTMLElement>(".name")?.focus();
    control.focus();
    control.click();
    await this.view.untilAsync(done);
    await this.view.fixture.whenStable();
  }

  public async pointAsync(control: HTMLElement | null | undefined, done: () => boolean): Promise<void> {
    if (Object.isNullOrUndefined(control))
      throw new MissingPartException("control to press");
    await this.view.untilAsync(() => !control.matches(":disabled"));
    control.focus();
    control.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await this.view.untilAsync(done);
    await this.view.fixture.whenStable();
  }

  public discardDialog(): HTMLElement | null {
    return document.querySelector(GitFileRows.DIALOG);
  }

  public async askDiscardAsync(path: string): Promise<string> {
    this.view.find(`nol-git-file-group:nth-of-type(3) .discard[aria-label="Discard changes to ${path}"]`).click();
    await this.view.untilAsync(() => (this.discardDialog()?.querySelector(".text")?.textContent ?? "") !== "");

    return [this.discardDialog()?.querySelector(".nol-dialog-title")?.textContent, this.discardDialog()?.querySelector(".text")?.textContent].join("|");
  }

  public async answerDiscardAsync(selector: string, writes: readonly MockInstance[]): Promise<void> {
    GitFileRows.partOf(document, `${GitFileRows.DIALOG} ${selector}`).click();
    await this.view.untilAsync(() => Object.isNull(this.discardDialog()));
    await GitFileRows.settleAsync(writes);
    await this.view.fixture.whenStable();
  }

  public async discardTextAsync(): Promise<string | null> {
    this.view.find("nol-git-file-group:nth-of-type(3) .file .discard").click();
    await this.view.untilAsync(() => (this.discardDialog()?.querySelector(".text")?.textContent ?? "") !== "");
    const text: string | null = GitFileRows.partOf(document, `${GitFileRows.DIALOG} .text`).textContent;
    GitFileRows.partOf(document, `${GitFileRows.DIALOG} .cancel`).click();
    await this.view.untilAsync(() => Object.isNull(this.discardDialog()));

    return text;
  }
}
