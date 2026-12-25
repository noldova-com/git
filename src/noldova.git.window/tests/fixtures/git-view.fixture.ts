/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { computed, type EnvironmentProviders, Injector, type Provider, type Signal, signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { AppearanceFixture, PointerFixture } from "@noldova/ui.components.angular/testing";
import { GitCommitDetailViewComponent } from "../../src/app/components/git-commit-detail-view/git-commit-detail-view.component.ts";
import { GitCommitDocumentComponent } from "../../src/app/components/git-commit-document/git-commit-document.component.ts";
import { GitDiffDocumentComponent } from "../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitViewComponent } from "../../src/app/components/git-view/git-view.component.ts";
import { GitCommitDetails } from "../../src/app/services/git-commit-details.ts";
import { GitViewStateService } from "../../src/app/services/git-view-state.service.ts";
import { GitViewing } from "../../src/app/services/git-viewing.ts";
import { GitFileRows } from "./git-file-rows.fixture.ts";
import { GitFixtures } from "./git-fixtures.fixture.ts";
import { HoverReport } from "./hover-report.fixture.ts";
import { HunkGaps } from "./hunk-gaps.fixture.ts";
import { MissingPartException } from "./missing-part.exception.ts";

export class GitViewFixture {
  public readonly context: FakeWindowPartContext;
  public readonly fixture: ComponentFixture<object>;
  public readonly folder: WritableSignal<string | null>;
  public readonly hovers: HoverReport;
  public readonly panel: HTMLElement;

  private constructor(context: FakeWindowPartContext, fixture: ComponentFixture<object>, folder: WritableSignal<string | null>, panel: HTMLElement) {
    this.context = context;
    this.fixture = fixture;
    this.folder = folder;
    this.panel = panel;
    this.hovers = new HoverReport(fixture.debugElement);
    fixture.componentRef.onDestroy(() => this.hovers.stop());
  }

  public get element(): HTMLElement {
    return this.fixture.nativeElement;
  }

  public get state(): GitViewStateService {
    return this.fixture.debugElement.injector.get(GitViewStateService);
  }

  public static async renderAsync(answers: Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>>, selector: string = ".body",
    providers: readonly (Provider | EnvironmentProviders)[] = [], inFront?: Signal<boolean>): Promise<GitViewFixture> {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, answers);
    const folder: WritableSignal<string | null> = Object.isUndefined(inFront) ? GitFixtures.setUp(context, providers) : GitFixtures.setUp(context, providers, inFront);
    const fixture: ComponentFixture<GitViewComponent> = TestBed.createComponent(GitViewComponent);
    fixture.autoDetectChanges();
    const view: GitViewFixture = new GitViewFixture(context, fixture, folder, fixture.nativeElement);
    await view.waitForAsync(selector);

    return view;
  }

  public async openAgainAsync(): Promise<GitViewFixture> {
    const fixture: ComponentFixture<GitViewComponent> = TestBed.createComponent(GitViewComponent);
    fixture.autoDetectChanges();
    const view: GitViewFixture = new GitViewFixture(this.context, fixture, this.folder, fixture.nativeElement);
    await view.waitForAsync(".body");

    return view;
  }

  public static async renderCommitAsync(answers: Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>>, selector: string = ".detail",
    providers: readonly (Provider | EnvironmentProviders)[] = [], active: Signal<boolean> = signal(true)): Promise<GitViewFixture> {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, answers);
    const folder: WritableSignal<string | null> = GitFixtures.setUp(context, providers);
    GitCommitDetails.of(context).follow(computed(() => GitViewing.commitOf(folder())), active, TestBed.inject(Injector));
    const panel: ComponentFixture<GitViewComponent> = TestBed.createComponent(GitViewComponent);
    panel.autoDetectChanges();
    const fixture: ComponentFixture<GitCommitDetailViewComponent> = TestBed.createComponent(GitCommitDetailViewComponent);
    fixture.autoDetectChanges();
    document.body.append(panel.nativeElement);
    const view: GitViewFixture = new GitViewFixture(context, fixture, folder, panel.nativeElement);
    await view.waitForAsync(selector);

    return view;
  }

  public static async renderCommitDocumentAsync(answers: Readonly<Record<string, JsonValue | Error | (() => JsonValue | Error)>>,
    selector: string = ".detail"): Promise<GitViewFixture> {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, answers);
    const folder: WritableSignal<string | null> = GitFixtures.setUp(context);
    const panel: ComponentFixture<GitViewComponent> = TestBed.createComponent(GitViewComponent);
    panel.autoDetectChanges();
    const fixture: ComponentFixture<GitCommitDocumentComponent> = TestBed.createComponent(GitCommitDocumentComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    document.body.append(panel.nativeElement);
    const view: GitViewFixture = new GitViewFixture(context, fixture, folder, panel.nativeElement);
    await view.waitForAsync(selector);

    return view;
  }

  public static shownTooltip(): string {
    return document.querySelector("nol-tooltip")?.textContent?.trim() ?? "";
  }

  public find<T extends HTMLElement = HTMLElement>(selector: string): T {
    return GitFileRows.partOf<T>(this.element, selector);
  }

  public folderRow(name: string): HTMLButtonElement {
    return this.containing<HTMLButtonElement>(".folder", name);
  }

  public folderRowOf(name: string): HTMLElement {
    return this.folderRow(name).closest<HTMLElement>(".folder-row") ?? GitViewFixture.missing(`row of the folder ${name}`);
  }

  public fileName(path: string): HTMLButtonElement {
    return this.containing<HTMLButtonElement>(".file .name", path);
  }

  public async leaveForDiffAsync(path: string, inFront: WritableSignal<boolean>, meanwhile: string | null = null): Promise<boolean> {
    this.fileName(path).focus();
    this.fileName(path).click();
    inFront.set(false);
    this.folder.set(meanwhile);
    await this.fixture.whenStable();

    return document.activeElement === this.fileName(path);
  }

  public async openDiffAsync(): Promise<ComponentFixture<GitDiffDocumentComponent>> {
    const reads: number = this.requested("git.fileTexts").length;
    const opened: ComponentFixture<GitDiffDocumentComponent> = TestBed.createComponent(GitDiffDocumentComponent);
    document.body.append(this.element);
    opened.componentRef.setInput("instance", String(this.context.callsOf("openDocument").at(-1)?.[1] ?? GitViewFixture.missing("opened document")));
    opened.autoDetectChanges();
    await this.untilAsync(() => this.requested("git.fileTexts").length > reads);

    return opened;
  }

  public containing<T extends HTMLElement = HTMLElement>(selector: string, text: string): T {
    const found: T | undefined = [...this.element.querySelectorAll<T>(selector)].find(t => t.textContent?.includes(text) === true);

    return found ?? GitViewFixture.missing(`${selector} that reads ${text}`);
  }

  public all(selector: string): readonly HTMLElement[] {
    return [...this.element.querySelectorAll<HTMLElement>(selector)];
  }

  public texts(selector: string): readonly string[] {
    return this.all(selector).map(t => (t.textContent ?? "").replace(/\s+/gu, " ").trim());
  }

  public waitForAsync(selector: string): Promise<void> {
    return this.untilAsync(() => !Object.isNull(this.element.querySelector(selector)));
  }

  public untilAsync(done: () => boolean): Promise<void> {
    if (done())
      return Promise.resolve();

    return new Promise(resolve => {
      const observer: MutationObserver = new MutationObserver(() => {
        if (!done())
          return;
        observer.disconnect();
        resolve();
      });
      observer.observe(document.body, { attributes: true, characterData: true, childList: true, subtree: true });
    });
  }

  public async clickAsync(selector: string): Promise<void> {
    this.find(selector).click();
    await this.fixture.whenStable();
  }

  public async chooseAsync(trigger: string, label: string): Promise<void> {
    await this.clickAsync(trigger);
    await this.untilAsync(() => GitViewFixture.menuRows().length > 0);
    const row: HTMLElement | undefined = GitViewFixture.menuRows().find(t => t.textContent?.includes(label) === true);
    if (Object.isUndefined(row))
      throw new MissingPartException(`menu row that reads ${label}`);
    row.click();
    await this.untilAsync(() => GitViewFixture.menuRows().length === 0);
    await this.fixture.whenStable();
  }

  public rem(pixels: number): number {
    return pixels / parseFloat(getComputedStyle(document.documentElement).fontSize);
  }

  public hunkGapsOf(group: string): HunkGaps {
    const diff: DOMRect = this.find(`${group} .diff`).getBoundingClientRect();
    const text: DOMRect = this.find(`${group} .hunk-text`).getBoundingClientRect();
    const action: DOMRect = this.find(`${group} .hunk-action`).getBoundingClientRect();

    return new HunkGaps(this.rem(action.left - text.right), this.rem(text.left - diff.left), this.rem(diff.right - action.right));
  }

  // Moves the pointer off the page and waits until no tooltip shows, so a tooltip an earlier hover opened can't cover the next row hovered.
  public async leavePointerAsync(): Promise<void> {
    (await AppearanceFixture.parkPointerAsync()).remove();
    await this.untilAsync(() => GitViewFixture.shownTooltip() === "");
  }

  public async tooltipsWhileHoveringAsync(targets: readonly HTMLElement[], last: string): Promise<readonly string[]> {
    const seen: string[] = [];
    await this.leavePointerAsync();
    const observer: MutationObserver = new MutationObserver(() => {
      const shown: string = GitViewFixture.shownTooltip();
      if (shown !== "" && seen.at(-1) !== shown)
        seen.push(shown);
    });
    observer.observe(document.body, { attributes: true, characterData: true, childList: true, subtree: true });
    for (const target of targets)
      await PointerFixture.hoverAsync(target);
    await this.untilAsync(() => GitViewFixture.shownTooltip() === last);
    observer.disconnect();

    return seen;
  }

  public requested(method: string): readonly unknown[] {
    return this.context.callsOf("requestAsync").filter(t => t[0] === method).map(t => t[1]);
  }

  // The status reads without line counts: one for each refresh, while each counted read after it may give way to a later one.
  public uncountedReads(): number {
    return this.requested("git.status").filter(t => Object.isObject(t) && "counted" in t && t.counted === false).length;
  }

  private static missing(what: string): never {
    throw new MissingPartException(what);
  }

  private static menuRows(): readonly HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>("button[nol-menu-item]")];
  }
}
