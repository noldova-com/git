/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import type { IBackgroundRunner } from "@noldova/code.editor";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FailureCode, FileState, GitFileTexts, GitFileTextsParams, type GitStatus, type JsonValue } from "@noldova/git.protocol";
import { TooltipFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { GitDiffDocumentComponent } from "../../../../src/app/components/git-diff-document/git-diff-document.component.ts";
import { GitDiffTarget } from "../../../../src/app/models/git-diff-target.ts";
import { GitDiffDocuments } from "../../../../src/app/services/git-diff-documents.ts";
import { GitFolder } from "../../../../src/app/services/git-folder.ts";
import { Geometry } from "../../../fixtures/geometry.fixture.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitFailingRunner } from "../../../fixtures/git-failing-runner.fixture.ts";
import { GitHeldRunner } from "../../../fixtures/git-held-runner.fixture.ts";
import { RealMouse } from "../../../fixtures/real-mouse.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitDiffDocumentComponent, from one file to the next", () => {
  class Window {
    private readonly context: FakeWindowPartContext = new FakeWindowPartContext();
    private readonly answers: Map<string, JsonValue | Error> = new Map();
    private readonly asked: Map<string, (() => void)[]> = new Map();
    private readonly active: WritableSignal<boolean> = signal(true);
    private shown: ComponentFixture<GitDiffDocumentComponent> | null = null;

    public constructor(runner: IBackgroundRunner | null = null) {
      vi.useFakeTimers({ toFake: ["performance"] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const status: GitStatus = GitFixtures.status(["a", "b", "c"].map(t => GitFixtures.entry(`${t}.txt`, FileState.Unmodified, FileState.Modified)));
      this.context.answer("requestAsync", async (method, params) => method === "git.fileTexts"
        ? await this.answerOfAsync(GitFileTextsParams.fromJson(params).path)
        : GitFixtures.answerFor({ ...GitFixtures.watching, "git.status": status.toJson(), "git.stage": null, "git.saveFile": null, "git.stageChange": null }, method));
      this.context.answer("documentGroupOf", () => signal(null));
      this.context.answer("openDocument", (...[, instance]) => this.show(String(instance)));
      GitFixtures.setUp(this.context, [{ provide: WindowPartTokens.activeDocument, useValue: this.active }, TooltipFixture.atOnce,
        ...Object.isNull(runner) ? [] : [{ provide: GitDiffDocumentComponent.diffRunner, useValue: runner }]]);
      onTestFinished(() => GitFolder.expectNoDocument());
    }

    public get element(): HTMLElement {
      const shown: ComponentFixture<GitDiffDocumentComponent> | null = this.shown;
      if (Object.isNull(shown))
        throw new Error("No diff is open.");
      return shown.nativeElement;
    }

    public get picture(): HTMLElement | null {
      return this.element.querySelector<HTMLElement>(".picture");
    }

    public open(name: string): void {
      GitDiffDocuments.open(this.context, new GitDiffTarget(GitFixtures.folder, `${name}.txt`, false));
    }

    public answer(name: string): void {
      const linesOf = (side: string): string => Array.from({ length: 200 }, (_, i) => `${name} ${side} ${i}\n`).join("");
      this.answerWith(name, new GitFileTexts(`${name}.txt`, linesOf("old"), linesOf("new"), false, false));
    }

    public answerWith(name: string, answer: GitFileTexts | Error): void {
      const path: string = `${name}.txt`;
      this.answers.set(path, answer instanceof Error ? answer : answer.toJson());
      this.asked.get(path)?.forEach(t => t());
    }

    public async openDrawnAsync(name: string): Promise<void> {
      this.open(name);
      this.answer(name);
      await Wait.until(() => this.seen().startsWith(`${name} old`) && Object.isNull(this.picture));
    }

    public seen(): string {
      const lines: readonly Element[] = [".picture", ".stage > .diff"].flatMap(t => [...this.element.querySelectorAll(`${t} .nol-code-editor-line`)]);
      return lines.find(t => t.checkVisibility({ opacityProperty: true }))?.textContent ?? "";
    }

    // What a person sees of the bar: the file, the count and the buttons that aren't grey.
    public bar(): string {
      const head: Element | undefined = [...this.element.querySelectorAll(".head")].find(t => t.checkVisibility({ opacityProperty: true }));
      const file: string = /[a-c]\.txt/.exec(head?.textContent ?? "")?.[0] ?? "";
      const enabled: readonly Element[] = [...head?.querySelectorAll(":is(.previous, .next, .wrap, .stage-file):enabled") ?? []];
      return `${file}, ${head?.querySelector(".count")?.textContent ?? "no count"}, ${enabled.length} buttons`;
    }

    public button(name: string): HTMLButtonElement {
      const button: HTMLButtonElement | null = this.element.querySelector<HTMLButtonElement>(`.bar > .head .${name}`);
      if (Object.isNull(button))
        throw new Error(`The bar has no ${name} button.`);
      return button;
    }

    public pathEnd(): HTMLElement {
      const parts: readonly HTMLElement[] = [...this.element.querySelectorAll<HTMLElement>(".bar > .head .path button")].filter(t => t.textContent.includes(".txt"));
      return parts.at(-1) ?? this.button("more");
    }

    // The live bar's and editor's controls, not those of the still copy.
    public focusable(): readonly HTMLElement[] {
      return [...this.element.querySelectorAll<HTMLElement>(":is(.bar > .head, .stage > .diff) :is(button, textarea, [tabindex], [contenteditable])")];
    }

    public async typeInModifiedAsync(mouse: RealMouse): Promise<void> {
      const pane: Element | undefined = this.scrollers(".stage > .diff").at(-1);
      if (Object.isUndefined(pane))
        throw new Error("The diff has no pane.");
      await mouse.clickAsync(pane);
      await userEvent.keyboard("x");
      await new Frames(this).passAsync(3);
    }

    public requested(method: string): readonly unknown[] {
      return this.context.callsOf("requestAsync").filter(t => t[0] === method).map(t => t[1]);
    }

    public atTop(): string {
      return this.scrollers(".stage > .diff").map(t => {
        const top: number = t.getBoundingClientRect().top;
        return [...t.querySelectorAll(".nol-code-editor-line")].find(u => Math.abs(u.getBoundingClientRect().top - top) < 1)?.textContent ?? "";
      }).join("|");
    }

    public async scrollToLineAsync(line: number): Promise<void> {
      const height: number = this.element.querySelector(".stage > .diff .nol-code-editor-line")?.getBoundingClientRect().height ?? 0;
      this.scrollers(".stage > .diff").forEach(t => t.scrollTo(0, line * height));
      await Wait.until(() => this.atTop().endsWith(` ${line}`));
    }

    public async openWithManyChangesAsync(): Promise<void> {
      const linesOf = (side: string): string => Array.from({ length: 200 }, (_, i) => `a ${i % 2 === 0 ? side : "same"} ${i}\n`).join("");
      this.open("a");
      this.answerWith("a", new GitFileTexts("a.txt", linesOf("old"), linesOf("new"), false, false));
      await Wait.until(() => this.atTop() === "a old 0|a new 0" && this.actions() > 0);
      await this.scrollToLineAsync(60);
      await Wait.until(() => this.actions() > 0);
    }

    public async goOutOfViewAsync(): Promise<void> {
      this.active.set(false);
      await this.shown?.whenStable();
      this.element.style.display = "none";
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }

    // Hides the new lines after the document's own callback of the frame, as the editor does when their colors come right then.
    public async hideOnceDrawnAsync(): Promise<void> {
      let frame: number = 0;
      onTestFinished(() => cancelAnimationFrame(frame));
      await new Promise<void>((resolve, reject) => {
        let left: number = 600;
        const hide = (): void => {
          const diff: HTMLElement | null = this.element.querySelector<HTMLElement>(".stage > .diff");
          if (Object.isNull(diff) || Object.isNull(diff.querySelector(".nol-code-editor-line"))) {
            if (--left > 0)
              frame = requestAnimationFrame(hide);
            else
              reject(new Error("The new diff drew no line."));
            return;
          }
          diff.style.opacity = "0";
          resolve();
        };
        frame = requestAnimationFrame(hide);
      });
    }

    public visibility(): string {
      const line: Element | null = this.element.querySelector(".stage > .diff .nol-code-editor-line");
      return Object.isNull(line) ? "" : getComputedStyle(line).visibility;
    }

    public actionsInView(label: string): readonly HTMLElement[] {
      const pane: DOMRect = Geometry.box(this.scrollers(".stage > .diff").at(-1) ?? null);
      return [...this.element.querySelectorAll<HTMLElement>(".nol-code-editor-strip-action")].filter(t => {
        const { top, bottom } = t.getBoundingClientRect();
        return t.getAttribute("aria-label") === label && top >= pane.top && bottom <= pane.bottom;
      });
    }

    public actions(): number {
      return this.element.querySelectorAll(".nol-code-editor-strip-action").length;
    }

    public unhide(): void {
      this.element.querySelector<HTMLElement>(".stage > .diff")?.style.removeProperty("opacity");
    }

    public scrollers(within: string): readonly Element[] {
      return [...this.element.querySelectorAll(`${within} .nol-code-editor-scroller`)];
    }

    public placeOf(within: string): string {
      return [...this.element.querySelectorAll<HTMLElement>(`${within} :is(.nol-code-editor-line, .nol-code-editor-line-number, .nol-diff-editor-header)`)].map(t => {
        const { left, top, width, height } = t.getBoundingClientRect();
        const { color, fontFamily } = getComputedStyle(t);
        return [left, top, width, height, color, fontFamily].join();
      }).join("\n");
    }

    private async answerOfAsync(path: string): Promise<JsonValue> {
      // Some files are never answered, and a poll for one would go on in the specs that share the page.
      if (!this.answers.has(path))
        await new Promise<void>(resolve => this.asked.set(path, [...this.asked.get(path) ?? [], resolve]));
      return GitFixtures.answerFor(Object.fromEntries(this.answers), path);
    }

    private show(instance: string): void {
      this.shown?.destroy();
      const fixture: ComponentFixture<GitDiffDocumentComponent> = TestBed.createComponent(GitDiffDocumentComponent);
      fixture.componentRef.setInput("instance", instance);
      fixture.nativeElement.style.height = "20rem";
      document.body.append(fixture.nativeElement);
      fixture.autoDetectChanges();
      this.shown = fixture;
    }
  }

  class Frames {
    private readonly seen: string[] = [];
    private isOver: boolean = false;

    public constructor(shown: Window, read: () => string = () => shown.seen().slice(0, 1)) {
      const watch = (): void => {
        this.seen.push(read());
        if (!this.isOver)
          requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
      onTestFinished(() => {
        this.isOver = true;
      });
    }

    public async passAsync(count: number): Promise<void> {
      const from: number = this.seen.length;
      await Wait.until(() => this.seen.length >= from + count);
    }

    public end(): readonly string[] {
      this.isOver = true;
      return this.seen;
    }
  }

  it("shows the last file's diff in every frame until the next one's is drawn, where it was scrolled to, out of reach of the pointer, the keyboard and a screen reader", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");
    shown.scrollers(".stage > .diff").forEach(t => t.scrollTo(0, 600));
    await Wait.until(() => shown.seen() !== "a old 0");
    const scrolled: string = shown.seen();
    const place: string = shown.placeOf(".stage > .diff");
    const tops: readonly number[] = shown.scrollers(".stage > .diff").map(t => t.scrollTop);
    const frames: Frames = new Frames(shown);

    shown.open("b");
    await frames.passAsync(3);

    expect([shown.seen(), shown.scrollers(".picture").map(t => t.scrollTop), shown.placeOf(".picture")]).toEqual([scrolled, tops, place]);
    expect([shown.picture?.inert, shown.picture?.ariaHidden, shown.element.querySelector(".picture noldova-diff-editor")]).toEqual([true, "true", null]);
    expect(["stage-file", "next", "previous"].map(t => shown.element.querySelector<HTMLButtonElement>(`.head .${t}`)?.disabled)).toEqual([true, true, true]);
    expect(shown.element.querySelector(".head .path")?.textContent).toContain("b.txt");

    shown.answer("b");
    await Wait.until(() => Object.isNull(shown.picture));
    await frames.passAsync(2);
    expect(new Set(frames.end())).toEqual(new Set(["a", "b"]));
    expect(shown.seen()).toBe("b old 0");
  });

  it("changes the bar's file, count and buttons in one step, in the frame that shows the next file's diff", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");
    const frames: Frames = new Frames(shown, () => `${shown.seen().slice(0, 1)}: ${shown.bar()}`);

    shown.open("b");
    await frames.passAsync(3);
    shown.answer("b");
    await Wait.until(() => Object.isNull(shown.picture));
    await frames.passAsync(3);

    expect(frames.end().filter((t, i, all) => t !== all[i - 1])).toEqual(["a: a.txt, 1 change, 4 buttons", "b: b.txt, 1 change, 4 buttons"]);
  });

  it("takes no press and no focus on the new file's bar before its diff is seen, nor a press that began before and ends after", async () => {
    const shown: Window = new Window();
    const mouse: RealMouse = new RealMouse();
    await shown.openDrawnAsync("a");
    shown.open("b");
    const isHidden: Promise<void> = shown.hideOnceDrawnAsync();
    shown.answer("b");
    await isHidden;
    await Wait.until(() => !Object.isNull(shown.element.querySelector(".bar > .head .stage-file:enabled")));
    const wrapped: string | null = shown.button("wrap").getAttribute("aria-pressed");
    const place: string = shown.atTop();

    for (const name of ["next", "previous", "wrap", "stage-file", "more"])
      await mouse.clickAsync(shown.button(name));
    await mouse.clickAsync(shown.pathEnd());
    const focused: readonly string[] = shown.focusable().filter(t => {
      t.focus();
      return document.activeElement === t;
    }).map(t => t.className);
    await new Frames(shown).passAsync(3);

    expect([shown.requested("git.stage"), document.querySelector("button[nol-menu-item]"), focused, shown.button("wrap").getAttribute("aria-pressed"), shown.atTop(), shown.bar()])
      .toEqual([[], null, [], wrapped, place, "a.txt, 1 change, 4 buttons"]);

    await mouse.pressAsync(shown.button("stage-file"));
    shown.unhide();
    await Wait.until(() => Object.isNull(shown.picture) && Object.isNull(shown.element.querySelector(".bar > .head[inert]")));
    await mouse.releaseAsync();
    await new Frames(shown).passAsync(3);
    expect(shown.requested("git.stage")).toEqual([]);

    await mouse.clickAsync(shown.button("stage-file"));
    await Wait.until(() => shown.requested("git.stage").length === 1);
    expect(JSON.stringify(shown.requested("git.stage"))).toContain("b.txt");
  });

  it("shows a bar that waits, its buttons where they stay once the count comes, when the next file isn't read within the moment", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");
    const placesOf = (): readonly number[] => [".previous", ".next", ".wrap", ".stage-file", ".more"]
      .map(t => shown.element.querySelector(`.bar > .head ${t}`)?.getBoundingClientRect().left ?? 0);

    shown.open("b");
    vi.advanceTimersByTime(250);
    await Wait.until(() => Object.isNull(shown.picture));
    const waiting: string = shown.bar();
    const places: readonly number[] = placesOf();
    shown.answer("b");
    await Wait.until(() => shown.bar() === "b.txt, 1 change, 4 buttons");

    expect(waiting).toBe("b.txt, no count, 0 buttons");
    expect(placesOf()).toEqual(places);
  });

  it("keeps the last file's diff when the next one's lines are hidden again in the frame that drew them, until they are seen", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");

    shown.open("b");
    const isHidden: Promise<void> = shown.hideOnceDrawnAsync();
    const frames: Frames = new Frames(shown);
    shown.answer("b");
    await isHidden;
    await frames.passAsync(3);
    expect(shown.seen()).toBe("a old 0");

    vi.advanceTimersByTime(250);
    await frames.passAsync(3);
    expect(shown.seen()).toBe("a old 0");

    shown.unhide();
    await Wait.until(() => Object.isNull(shown.picture));
    await frames.passAsync(2);
    expect(new Set(frames.end())).toEqual(new Set(["a", "b"]));
  });

  it("takes the last file's diff away after a moment when the document itself isn't in view", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");

    shown.open("b");
    const isHidden: Promise<void> = shown.hideOnceDrawnAsync();
    shown.answer("b");
    await isHidden;
    shown.element.style.display = "none";
    vi.advanceTimersByTime(250);

    await Wait.until(() => Object.isNull(shown.picture));
  });

  it("keeps the diff that is in view through two switches in a row", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");
    const frames: Frames = new Frames(shown);

    shown.open("b");
    await frames.passAsync(2);
    shown.open("c");
    await frames.passAsync(2);

    expect(new Set(frames.end())).toEqual(new Set(["a"]));
  });

  it("takes the last file's diff away after a moment, when the next one still isn't read", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");
    const frames: Frames = new Frames(shown);

    shown.open("b");
    vi.advanceTimersByTime(249);
    await frames.passAsync(3);
    expect(shown.seen()).toBe("a old 0");

    vi.advanceTimersByTime(1);
    await Wait.until(() => Object.isNull(shown.picture));
    expect(shown.element.querySelector(".stage")).toBeNull();
  });

  it.each<[string, GitFileTexts | Error, string]>([
    ["a binary file", new GitFileTexts("b.txt", "", "", true, false), ".quiet"],
    ["a file that can't be read", GitFixtures.failure(FailureCode.Stale), ".failure"]
  ])("shows no other file's diff with %s, before or after", async (_name, answer, note) => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");

    shown.open("b");
    shown.answerWith("b", answer);
    await Wait.until(() => !Object.isNull(shown.element.querySelector(note)) && Object.isNull(shown.picture));
    shown.open("c");

    expect(shown.picture).toBeNull();
  });

  it("opens a file's diff again at the line it was left at, on both sides and in every frame", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");
    await shown.scrollToLineAsync(60);
    const left: string = shown.atTop();
    await shown.openDrawnAsync("b");
    const other: string = shown.atTop();
    const frames: Frames = new Frames(shown, () => Object.isNull(shown.picture) ? shown.atTop() : "the picture");

    shown.open("a");
    await Wait.until(() => Object.isNull(shown.picture) && shown.atTop() !== "");
    await frames.passAsync(5);

    expect([left, other]).toEqual(["a old 60|a new 60", "b old 0|b new 0"]);
    expect(new Set(frames.end().filter(t => t !== "the picture" && t !== other))).toEqual(new Set([left]));
  });

  it.each([["Stage this change", "a old 64\n", "a new 64\n"], ["Revert this change", "a old 64\n", ""]] as const)(
    "stays where it was scrolled to in every frame, with the caret out of view at the top, once a mouse presses %s and the button goes away", async (label, old, now) => {
    const shown: Window = new Window();
    const mouse: RealMouse = new RealMouse();
    // A change on every fourth line, as the editor folds longer runs of equal lines.
    const linesOf = (at64: string, side: string): string =>
      Array.from({ length: 200 }, (_, i) => i === 64 ? at64 : `a ${i % 4 === 0 ? side : "same"} ${i}\n`).join("");
    shown.open("a");
    shown.answerWith("a", new GitFileTexts("a.txt", linesOf(old, "old"), linesOf(now, "new"), false, false));
    await Wait.until(() => shown.bar() === "a.txt, 50 changes, 4 buttons");
    await mouse.clickAsync(shown.scrollers(".stage > .diff").at(-1)?.querySelectorAll(".nol-code-editor-line")[1] ?? shown.element);
    const typesAt: string = document.activeElement?.className ?? "";
    await shown.scrollToLineAsync(60);
    await Wait.until(() => shown.actionsInView(label).length > 1);
    // Line 60's change is the first in view and line 64's the second.
    const action: HTMLElement = shown.actionsInView(label)[1] ?? shown.element;
    const frames: Frames = new Frames(shown, () => shown.atTop());

    shown.answerWith("a", new GitFileTexts("a.txt", linesOf(now, "old"), linesOf(now, "new"), false, false));
    await mouse.clickAsync(action);
    await Wait.until(() => shown.bar() === "a.txt, 49 changes, 4 buttons");
    await frames.passAsync(10);

    expect([typesAt, action.isConnected, [...new Set(frames.end())]]).toEqual(["nol-code-editor-input", false, ["a old 60|a new 60"]]);
  });

  it("opens a file that changed since it was left at the top", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");
    await shown.scrollToLineAsync(60);
    await shown.openDrawnAsync("b");
    const linesOf = (side: string): string => Array.from({ length: 200 }, (_, i) => `a ${side} ${i}\n`).join("");
    shown.answerWith("a", new GitFileTexts("a.txt", linesOf("old"), linesOf("newer"), false, false));

    shown.open("a");
    await Wait.until(() => Object.isNull(shown.picture) && shown.atTop() !== "");

    expect(shown.atTop()).toBe("a old 0|a newer 0");
  });

  it("opens a file's diff at its place when it had gone out of view before it closed", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");
    await shown.scrollToLineAsync(60);
    await shown.goOutOfViewAsync();
    shown.open("b");
    shown.answer("b");
    await Wait.until(() => shown.atTop().startsWith("b old 0"));

    shown.open("a");
    await Wait.until(() => Object.isNull(shown.picture) && shown.atTop() !== "");

    expect(shown.atTop()).toBe("a old 60|a new 60");
  });

  it("shows a file's changes at its place after a moment when the texts still aren't compared, takes no edit before that, and offers to stage or revert one only once they are", async () => {
    const runner: GitHeldRunner = new GitHeldRunner();
    const mouse: RealMouse = new RealMouse();
    const shown: Window = new Window(runner);
    runner.releaseAll();
    await shown.openWithManyChangesAsync();
    await shown.openDrawnAsync("b");
    runner.hold();
    const frames: Frames = new Frames(shown);

    shown.open("a");
    await Wait.until(() => shown.atTop() !== "");
    await frames.passAsync(3);
    const covered: string = shown.atTop();
    const seenThrough: string = shown.visibility();
    await shown.typeInModifiedAsync(mouse);
    expect([new Set(frames.end()), shown.atTop(), shown.requested("git.saveFile")]).toEqual([new Set(["b"]), covered, []]);
    vi.advanceTimersByTime(250);
    await Wait.until(() => Object.isNull(shown.picture));
    const before: readonly unknown[] = [shown.atTop(), shown.actions(), shown.element.querySelector(".count")];
    runner.releaseAll();
    await Wait.until(() => shown.actions() > 0);

    expect([seenThrough, shown.visibility()]).toEqual(["hidden", "visible"]);
    expect(before).toEqual(["a old 60|a new 60", 0, null]);
    expect(shown.atTop()).toBe("a old 60|a new 60");
    await shown.typeInModifiedAsync(mouse);
    await Wait.until(() => shown.requested("git.saveFile").length === 1);
  });

  it("shows a file at its place when its comparison fails, and offers to stage or revert none of the changes it had", async () => {
    const runner: GitFailingRunner = new GitFailingRunner();
    const shown: Window = new Window(runner);
    await shown.openWithManyChangesAsync();
    await shown.openDrawnAsync("b");
    runner.isFailing = true;

    shown.open("a");
    await Wait.until(() => Object.isNull(shown.picture) && shown.atTop() !== "" && !Object.isNull(shown.element.querySelector(".count")));

    expect([shown.atTop(), shown.actions()]).toEqual(["a old 60|a new 60", 0]);
  });

  it("keeps nothing when the file already in front is opened again", async () => {
    const shown: Window = new Window();
    await shown.openDrawnAsync("a");

    shown.open("a");

    expect(shown.picture).toBeNull();
  });
});
