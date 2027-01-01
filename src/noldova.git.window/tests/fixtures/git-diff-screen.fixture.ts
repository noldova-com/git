/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type DebugElement, signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { TextEdit, TextRange } from "@noldova/code.editor";
import { DiffEditorComponent } from "@noldova/code.editor.diff.angular";
import { List } from "@noldova/context.collections";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FileState, type JsonValue } from "@noldova/git.protocol";
import { TooltipFixture } from "@noldova/ui.components.angular/testing";

import { GitDiffDocumentComponent } from "../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitDiffTarget } from "../../src/app/models/git-diff-target.ts";
import { GitViewStateService } from "../../src/app/services/git-view-state.service.ts";
import { GitFixtures } from "./git-fixtures.fixture.ts";
import { GitHeldRequests } from "./git-held-requests.fixture.ts";
import { Wait } from "./wait.fixture.ts";

export class GitDiffScreen {
  public readonly context: FakeWindowPartContext;
  public readonly fixture: ComponentFixture<GitDiffDocumentComponent>;
  public readonly held: GitHeldRequests;

  public constructor(context: FakeWindowPartContext, fixture: ComponentFixture<GitDiffDocumentComponent>, held: GitHeldRequests) {
    this.context = context;
    this.fixture = fixture;
    this.held = held;
  }

  public get state(): GitViewStateService {
    return this.fixture.debugElement.injector.get(GitViewStateService);
  }

  public get element(): HTMLElement {
    return this.fixture.nativeElement;
  }

  public static render(answers: Readonly<Record<string, JsonValue | Error | ((params: unknown) => JsonValue | Error)>>, staged: boolean = false, held: readonly string[] = [],
    active: WritableSignal<boolean> = signal(true), folder: string = GitFixtures.folder): GitDiffScreen {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const requests: GitHeldRequests = new GitHeldRequests(context, held, {
      ...GitFixtures.watching, "git.status": GitFixtures.status([GitFixtures.entry("src/a.ts", FileState.Unmodified, FileState.Modified)]).toJson(), ...answers
    });
    GitFixtures.setUp(context, [{ provide: WindowPartTokens.activeDocument, useValue: active }, TooltipFixture.atOnce]);
    return GitDiffScreen.open(context, requests, folder, staged);
  }

  private static open(context: FakeWindowPartContext, requests: GitHeldRequests, folder: string, staged: boolean): GitDiffScreen {
    const fixture: ComponentFixture<GitDiffDocumentComponent> = TestBed.createComponent(GitDiffDocumentComponent);
    fixture.componentRef.setInput("instance", new GitDiffTarget(folder, "src/a.ts", staged).toInstance());
    fixture.autoDetectChanges();
    document.body.append(fixture.nativeElement);
    return new GitDiffScreen(context, fixture, requests);
  }

  // Another diff document in the same window.
  public openNext(staged: boolean): GitDiffScreen {
    return GitDiffScreen.open(this.context, this.held, GitFixtures.folder, staged);
  }

  public texts(selector: string): readonly string[] {
    return [...this.element.querySelectorAll(selector)].map(t => (t.textContent ?? "").replace(/\s+/gu, " ").trim());
  }

  public find<T extends HTMLElement = HTMLElement>(selector: string): T {
    const found: T | null = this.element.querySelector<T>(selector);
    if (Object.isNull(found))
      throw new Error(`Nothing matches ${selector}.`);
    return found;
  }

  public editor(): DiffEditorComponent | null {
    const found: DebugElement | null = this.fixture.debugElement.query(By.directive(DiffEditorComponent));
    return Object.isNull(found) ? null : found.injector.get(DiffEditorComponent);
  }

  public sides(): readonly unknown[] {
    const editor: DiffEditorComponent | null = this.editor();
    return Object.isNull(editor) ? [] : [editor.diff().original.text(), editor.diff().modified.text(), editor.originalLabel(), editor.modifiedLabel(), editor.readOnly(),
      editor.layout()];
  }

  public type(text: string): void {
    const editor: DiffEditorComponent | null = this.editor();
    editor?.diff().modified.apply(new List([new TextEdit(TextRange.of(0, 0, 0, 0), text)]));
  }

  public async typeAndCompareAsync(text: string): Promise<void> {
    this.type(text);
    await this.editor()?.diff().settledAsync();
    await this.fixture.whenStable();
  }

  public requested(method: string): readonly unknown[] {
    return this.context.callsOf("requestAsync").filter(t => t[0] === method).map(t => t[1]);
  }

  public async untilEditorAsync(): Promise<void> {
    await Wait.until(() => !Object.isNull(this.editor()));
  }

  public actions(): readonly string[] {
    return [...this.element.querySelectorAll(".nol-code-editor-strip-action")].map(t => t.getAttribute("aria-label") ?? "");
  }

  public async pressAsync(label: string): Promise<void> {
    await Wait.until(() => this.actions().includes(label));
    this.press(label);
  }

  public press(label: string): void {
    [...this.element.querySelectorAll<HTMLElement>(".nol-code-editor-strip-action")].find(t => t.getAttribute("aria-label") === label)?.click();
  }
}
