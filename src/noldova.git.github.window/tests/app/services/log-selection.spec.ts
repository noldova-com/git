/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostStepLog, StepLogOutcome } from "@noldova/git.hosting.protocol";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { GitHubRunLogComponent } from "../../../src/app/components/github-run-log/github-run-log.component.ts";
import { Resources } from "../../../src/resources.ts";
import { RealMouse } from "../../fixtures/real-mouse.fixture.ts";
import { RequestAnswers } from "../../fixtures/request-answers.fixture.ts";
import { RunSamples } from "../../fixtures/run-samples.fixture.ts";

class SelectedLog {
  private readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  private readonly requests: RequestAnswers = new RequestAnswers(this.context);
  private readonly fixture: ComponentFixture<GitHubRunLogComponent>;

  public readonly before: HTMLElement = document.createElement("p");
  public readonly after: HTMLElement = document.createElement("p");

  public constructor(...texts: (string | HostStepLog)[]) {
    this.requests.answer(GitHubNames.readStepLogMethod, ...texts.map(t => (t instanceof HostStepLog ? t : new HostStepLog(StepLogOutcome.Read, t)).toJson()));
    if (texts.length === 0)
      this.requests.hold(GitHubNames.readStepLogMethod);
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: this.context }] });
    this.fixture = SelectedLog.create(1);
    this.before.className = "beside";
    this.after.className = "beside";
    this.before.textContent = "Before the log";
    this.after.textContent = "After the log";
    this.element.before(this.before);
    this.element.after(this.after);
    this.fixture.autoDetectChanges();
  }

  public get element(): HTMLElement {
    return SelectedLog.elementOf(this.fixture);
  }

  public get drawn(): readonly number[] {
    return [...this.element.querySelectorAll<HTMLElement>(".line")].map(t => Number(t.dataset["line"]));
  }

  public get list(): HTMLElement {
    return this.find("[role=group], [role=feed]");
  }

  public async settleAsync(): Promise<this> {
    await this.fixture.whenStable();
    this.fixture.detectChanges();
    await this.fixture.whenStable();
    return this;
  }

  public async addAboveAsync(): Promise<HTMLElement> {
    const id: string = this.element.id;
    this.element.removeAttribute("id");
    const next: ComponentFixture<GitHubRunLogComponent> = SelectedLog.create(2);
    this.element.id = id;
    const top: HTMLElement = document.createElement("p");
    top.className = "beside";
    top.textContent = "Page's top";
    this.before.before(top, SelectedLog.elementOf(next));
    next.autoDetectChanges();
    await next.whenStable();
    await this.settleAsync();
    return top;
  }

  public async showStepAsync(step: number): Promise<void> {
    this.fixture.componentRef.setInput("step", step);
    await this.settleAsync();
  }

  public find(selector: string): HTMLElement {
    const found: HTMLElement | null = this.element.querySelector<HTMLElement>(selector);
    if (Object.isNull(found))
      throw new Error(`Nothing matches ${selector}.`);
    return found;
  }

  public line(index: number): HTMLElement {
    return this.find(`[data-line="${index}"]`);
  }

  public text(index: number): Node {
    const [text] = this.find(`[data-line="${index}"] .text`).childNodes;
    if (Object.isUndefined(text))
      throw new Error(`Line ${index} has no text.`);
    return text;
  }

  public press(init: PointerEventInit = {}): void {
    this.list.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, ...init }));
  }

  public release(type: string = "pointerup"): void {
    this.list.dispatchEvent(new PointerEvent(type, { bubbles: true }));
  }

  public async selectAsync(from: Node, fromOffset: number, to: Node, toOffset: number): Promise<void> {
    const changed: Promise<void> = this.nextAsync("selectionchange");
    document.getSelection()?.setBaseAndExtent(from, fromOffset, to, toOffset);
    await changed;
  }

  public async dragAsync(from: Node, fromOffset: number, to: Node, toOffset: number, init: PointerEventInit = {}): Promise<void> {
    this.press(init);
    from.dispatchEvent(new Event("selectstart", { bubbles: true }));
    await this.selectAsync(from, fromOffset, to, toOffset);
    this.release();
  }

  public async scrollAsync(top: number): Promise<void> {
    const ended: Promise<void> = this.nextAsync("scrollend");
    this.list.scrollTop = top;
    await ended;
    await this.settleAsync();
  }

  public async scrollUntilAsync(top: () => number, done: () => boolean): Promise<void> {
    await vi.waitFor(() => {
      if (done())
        return;
      this.list.dispatchEvent(new WheelEvent("wheel"));
      this.list.scrollTop = top();
      throw new Error("The log isn't scrolled there yet.");
    }, { timeout: 5_000 });
    await this.settleAsync();
  }

  public pressKey(init: KeyboardEventInit): boolean {
    this.list.focus();
    return !this.list.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  }

  public copy(): string | null {
    const data: DataTransfer = new DataTransfer();
    const isLeft: boolean = this.list.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data }));
    return isLeft ? null : data.getData("text/plain");
  }

  public browserCopy(): string | null {
    let copied: string | null = null;
    window.addEventListener("copy", t => {
      copied = t.defaultPrevented ? t.clipboardData?.getData("text/plain") ?? null : null;
    }, { once: true });
    if (!document.execCommand("copy"))
      throw new Error("The browser refused to copy.");
    return copied;
  }

  private static create(step: number): ComponentFixture<GitHubRunLogComponent> {
    const fixture: ComponentFixture<GitHubRunLogComponent> = TestBed.createComponent(GitHubRunLogComponent);
    fixture.componentRef.setInput("run", RunSamples.reference);
    fixture.componentRef.setInput("job", "3");
    fixture.componentRef.setInput("step", step);
    fixture.componentRef.setInput("label", "Log of Test");
    return fixture;
  }

  private static elementOf(fixture: ComponentFixture<GitHubRunLogComponent>): HTMLElement {
    const element: unknown = fixture.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The log has no element.");
    return element;
  }

  public async nextAsync(type: string): Promise<void> {
    await new Promise(resolve => document.addEventListener(type, resolve, { capture: true, once: true }));
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
}

const long: readonly string[] = Array.from({ length: 3_000 }, (_, index) => `line ${index}`);

describe("LogSelection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.getSelection()?.removeAllRanges();
    for (const beside of document.querySelectorAll(".beside"))
      beside.remove();
  });

  afterAll(() => expect(document.querySelectorAll("[data-line]")).toHaveLength(0));

  it.each([{ ctrlKey: true, key: "a" }, { metaKey: true, key: "A" }])("copies every line of a long log after Select All by its keys, drawn or not", async init => {
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();

    expect([log.pressKey(init), log.drawn.length < 2_000, log.copy()]).toEqual([true, true, long.join("\n")]);
    expect(document.getSelection()?.toString()).toContain("line 2999");
  });

  it("copies every line, the empty ones too, after the menu's Select All with the focus in the log, and the page's text around them without it", async () => {
    const log: SelectedLog = await new SelectedLog("one\n\nthree\n").settleAsync();
    const selected: Promise<void> = log.nextAsync("selectionchange");
    document.execCommand("selectAll");
    await selected;
    const unfocused: string | null = log.copy();
    const cleared: Promise<void> = log.nextAsync("selectionchange");
    document.getSelection()?.removeAllRanges();
    await cleared;
    log.list.focus();
    document.execCommand("selectAll");
    await vi.waitFor(() => expect(log.copy()).toBe("one\n\nthree\n"));

    expect([unfocused, document.getSelection()?.toString().includes("Before the log")]).toEqual(["Before the log\none\n\nthree\n\nAfter the log", false]);
  });

  it("leaves other keys, and a log that isn't there yet, to the page", async () => {
    const log: SelectedLog = await new SelectedLog("one").settleAsync();
    const pressed: boolean[] = [log.pressKey({ key: "a" }), log.pressKey({ key: "c", ctrlKey: true })];
    const kept: string | null = log.copy();
    vi.spyOn(document, "getSelection").mockReturnValue(null);
    pressed.push(log.pressKey({ key: "a", ctrlKey: true }));
    document.dispatchEvent(new Event("selectionchange"));
    log.release();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    const waiting: SelectedLog = new SelectedLog();
    await waiting.selectAsync(waiting.before, 0, waiting.after, 1);
    const isTaken: boolean = !waiting.element.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, cancelable: true }));

    expect([pressed, kept, isTaken]).toEqual([[false, false, false], null, false]);
  });

  it("copies all lines between the two ends of a real drag across a scroll, drawn or not", async () => {
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();
    const mouse: RealMouse = new RealMouse();
    log.element.scrollIntoView({ block: "center" });
    await mouse.moveAsync(log.list, 100, log.list.clientHeight - 30);
    await mouse.pressAsync();
    await mouse.moveAsync(log.list, 110, log.list.clientHeight - 60);
    for (let turn: number = 0; turn < 10; turn++)
      await mouse.wheelAsync(-2_000);
    await vi.waitFor(() => expect(log.drawn).not.toContain(2_400));
    await mouse.moveAsync(log.list, 60, 40);
    await mouse.moveAsync(log.list, 61, 41);
    await mouse.releaseAsync();
    const copied: string[] = (log.copy() ?? "").split("\n");
    const next: number = Number(copied[1]?.slice(5));
    const last: number = next + copied.length - 2;

    expect([copied.length > 500, last > 2_980, log.drawn.includes(2_400)]).toEqual([true, true, false]);
    expect(copied.slice(1, -1)).toEqual(long.slice(next, last));
    expect([long[next - 1]?.endsWith(copied[0] ?? "?"), long[last]?.startsWith(copied.at(-1) ?? "?")]).toEqual([true, true]);
  });

  it("keeps a selection whose rows were scrolled away, and shows it again when they come back", async () => {
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();
    await log.dragAsync(log.text(2_990), 5, log.text(2_995), 4);
    await log.scrollAsync(0);
    const away: string | null = log.copy();
    await log.scrollAsync(log.list.scrollHeight);
    await log.scrollAsync(log.list.scrollTop - 1);

    expect([away, log.copy()]).toEqual(Array.from({ length: 2 }, () => "2990\nline 2991\nline 2992\nline 2993\nline 2994\nline"));
    expect(document.getSelection()?.toString()).toContain("line 2993");
  });

  it("extends by keys a selection whose first line isn't drawn, from where it began", async () => {
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();
    log.pressKey({ key: "a", ctrlKey: true });
    await log.scrollAsync(log.list.scrollTop - 5);
    const selection: Selection | null = document.getSelection();
    await log.selectAsync(selection?.anchorNode ?? log.element, selection?.anchorOffset ?? 0, log.text(2_998), 4);

    expect(log.copy()).toBe([...long.slice(0, 2_998), "line"].join("\n"));
  });

  it("copies an upward selection, part of one line, and an end beside a line's text in the log's order", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond\nthird").settleAsync();
    const copied: (string | null)[] = [];
    await log.dragAsync(log.text(2), 2, log.text(0), 3);
    copied.push(log.copy());
    await log.dragAsync(log.text(1), 1, log.text(1), 4);
    copied.push(log.copy());
    await log.dragAsync(log.text(1), 4, log.text(1), 1);
    copied.push(log.copy());
    await log.dragAsync(log.text(0), 0, log.line(1), 0);
    copied.push(log.copy());

    expect(copied).toEqual(["st\nsecond\nth", "eco", "eco", "first\n"]);
  });

  it("ends at the log's edge when a drag leaves it, and leaves one that began between the lines to the page", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond\nthird").settleAsync();
    const copied: (string | null)[] = [];
    await log.dragAsync(log.list, 0, log.text(1), 2);
    copied.push(log.copy());
    await log.dragAsync(log.text(1), 2, log.after, 1);
    copied.push(log.copy());
    await log.dragAsync(log.text(1), 2, log.before, 0);
    copied.push(log.copy());
    await log.dragAsync(log.before, 0, log.text(1), 2);
    copied.push(log.copy());
    await log.dragAsync(log.text(1), 2, log.list, 0);
    copied.push(log.copy());

    expect(copied).toEqual([null, "cond\nthird", "first\nse", "Before the log\nfirst\nse", null]);
  });

  it("goes on from where it began with Shift, starts anew without, and isn't touched by another button", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond\nthird").settleAsync();
    const copied: (string | null)[] = [];
    await log.dragAsync(log.text(0), 1, log.text(0), 3);
    await log.dragAsync(log.text(0), 1, log.text(2), 2, { shiftKey: true });
    copied.push(log.copy());
    log.press({ button: 2 });
    copied.push(log.copy());
    log.press();
    log.release("pointercancel");
    copied.push(log.copy());
    await log.dragAsync(log.text(1), 2, log.text(1), 2);
    copied.push(log.copy());

    expect(copied).toEqual([...Array.from({ length: 3 }, () => "irst\nsecond\nth"), null]);
  });

  it("keeps the selection through a real press on a button, as a menu's Copy is, also when the press scrolls the selected lines away", async () => {
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();
    const mouse: RealMouse = new RealMouse();
    const button: HTMLButtonElement = document.createElement("button");
    button.textContent = "Copy";
    log.before.replaceChildren(button);
    log.pressKey({ key: "a", ctrlKey: true });
    button.scrollIntoView({ block: "center" });
    const copied: (string | null)[] = [];
    for (const top of [null, 0]) {
      button.onclick = () => log.list.scrollTo({ top: top ?? log.list.scrollTop });
      await mouse.moveAsync(button, 4, 4);
      await mouse.pressAsync();
      await mouse.releaseAsync();
      await vi.waitFor(() => expect(log.drawn.includes(0)).toBe(top === 0));
      await vi.waitFor(() => expect([top, document.getSelection()?.isCollapsed]).toEqual([top, false]));
      copied.push(log.browserCopy());
    }

    expect(copied.map(t => t === long.join("\n"))).toEqual([true, true]);
  });

  it("copies every line after Select All in the middle of a long log when a press on its scrollbar draws other lines", async () => {
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();
    await log.scrollUntilAsync(() => log.list.scrollHeight / 2, () => (log.drawn[0] ?? 0) > 0 && (log.drawn.at(-1) ?? 2_999) < 2_999);
    log.pressKey({ key: "a", ctrlKey: true });
    const last: number = log.drawn.at(-1) ?? 0;
    log.press();
    await log.scrollUntilAsync(() => log.list.scrollTop + 200, () => (log.drawn.at(-1) ?? 0) > last);
    const isOther: boolean = log.drawn.includes(last) && (log.drawn.at(-1) ?? 0) > last;
    log.release();
    const copied: (string | null)[] = [log.copy()];
    await new Promise(resolve => requestAnimationFrame(resolve));
    copied.push(log.copy());

    expect([isOther, ...copied.map(t => t === long.join("\n"))]).toEqual([true, true, true]);
  });

  it("copies from a real click to a click with Shift, though the button to the log's end took the clicked line away between them", async () => {
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();
    const mouse: RealMouse = new RealMouse();
    log.element.scrollIntoView({ block: "center" });
    await log.scrollUntilAsync(() => 0, () => log.list.scrollTop === 0 && log.drawn.includes(12));
    await mouse.clickAsync(log.find("[data-line=\"12\"] .text"), 20, 8);
    await mouse.clickAsync(log.find(".nol-virtual-list-jump"), 8, 8);
    await vi.waitFor(() => {
      expect(log.list.scrollTop + log.list.clientHeight).toBeGreaterThan(log.list.scrollHeight - 2);
      expect(log.drawn).not.toContain(12);
    });
    await mouse.clickAsync(log.find("[data-line=\"2997\"] .text"), 20, 8, true);
    await vi.waitFor(() => expect(log.copy()).not.toBeNull());
    const copied: string[] = (log.copy() ?? "").split("\n");

    expect([copied.length, long[12]?.endsWith(copied[0] ?? "?"), long[2_997]?.startsWith(copied.at(-1) ?? "?")]).toEqual([2_986, true, true]);
    expect(copied.slice(1, -1)).toEqual(long.slice(13, 2_997));
  });

  it("forgets the selection after a real click on a line of it, and on the page beside the log", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond\nthird").settleAsync();
    const mouse: RealMouse = new RealMouse();
    const copied: (string | null)[] = [];
    for (const place of [log.find("[data-line=\"1\"] .text"), log.before]) {
      log.pressKey({ key: "a", ctrlKey: true });
      copied.push(log.copy());
      await mouse.moveAsync(place, 20, 8);
      await mouse.pressAsync();
      await mouse.releaseAsync();
      await vi.waitFor(() => expect(log.copy()).toBeNull());
    }

    expect(copied).toEqual(["first\nsecond\nthird", "first\nsecond\nthird"]);
  });

  it("shows and copies a real drag that leaves the log at its top or its end up to that edge", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond\nthird").settleAsync();
    const mouse: RealMouse = new RealMouse();
    const copied: (string | null)[] = [];
    for (const place of [log.before, log.after]) {
      document.getSelection()?.removeAllRanges();
      await mouse.moveAsync(log.find("[data-line=\"1\"] .text"), 20, 8);
      await mouse.pressAsync();
      await mouse.moveAsync(log.find("[data-line=\"1\"] .text"), 21, 9);
      await mouse.moveAsync(place, 4, 8);
      await mouse.releaseAsync();
      await vi.waitFor(() => expect(document.getSelection()?.toString()).not.toMatch(/Before|After/));
      copied.push(log.browserCopy());
    }
    const [up, down] = copied.map(t => t?.split("\n") ?? []);

    expect([up?.[0], up?.length, down?.[1], down?.length]).toEqual(["first", 2, "third", 2]);
    expect(`${up?.[1]}${down?.[0]}`).toBe("second");
  });

  it("keeps the selection when the browser's caret falls between the lines, and copies nothing while a press has selected nothing", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond").settleAsync();
    log.pressKey({ key: "a", ctrlKey: true });
    await log.selectAsync(log.list, 0, log.list, 0);
    const copied: (string | null)[] = [log.copy()];
    log.press();
    await log.selectAsync(log.text(1), 2, log.text(1), 2);
    copied.push(log.copy());
    log.release();
    copied.push(log.copy());

    expect(copied).toEqual(["first\nsecond", null, null]);
  });

  it("forgets the selection once the page has none", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond").settleAsync();
    log.pressKey({ key: "a", ctrlKey: true });
    const before: string | null = log.copy();
    document.getSelection()?.removeAllRanges();
    await vi.waitFor(() => expect(log.copy()).toBeNull());

    expect(before).toBe("first\nsecond");
  });

  it("shows a selection up to the last line that is drawn, and copies all of it even with none", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond\nthird").settleAsync();
    log.pressKey({ key: "a", ctrlKey: true });
    log.line(2).remove();
    await new Promise(resolve => requestAnimationFrame(resolve));
    const shown: string | undefined = document.getSelection()?.toString();
    const copied: (string | null)[] = [log.copy()];
    log.line(1).remove();
    log.line(0).remove();
    await new Promise(resolve => requestAnimationFrame(resolve));
    copied.push(log.copy());

    expect([shown?.includes("second"), shown?.includes("third"), copied]).toEqual([true, false, ["first\nsecond\nthird", "first\nsecond\nthird"]]);
  });

  it("forgets the selection when another log is shown, and leaves a copy without a clipboard alone", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond", "other").settleAsync();
    log.pressKey({ key: "a", ctrlKey: true });
    const isLeft: boolean = log.list.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true }));
    const first: string | null = log.copy();
    await log.showStepAsync(2);

    expect([isLeft, first, log.find(".text").textContent, log.copy()]).toEqual([true, "first\nsecond", "other", null]);
  });

  it("copies every line of a long log from its top to a real drag's end that began above it, also once other lines are drawn", async () => {
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();
    const mouse: RealMouse = new RealMouse();
    log.element.scrollIntoView({ block: "center" });
    await mouse.moveAsync(log.before, 30, 8);
    await mouse.pressAsync();
    await mouse.moveAsync(log.list, 100, 40);
    await mouse.moveAsync(log.list, 101, log.list.clientHeight / 2);
    await mouse.releaseAsync();
    const copied: (string | null)[] = [log.browserCopy()];
    const isDrawn: boolean = log.drawn.includes(1_000);
    await log.scrollUntilAsync(() => 0, () => log.list.scrollTop === 0 && log.drawn.includes(12));
    copied.push(log.browserCopy());
    const lines: string[] = (copied[0] ?? "").split("\n");
    const last: number = lines.length - 2;

    expect([isDrawn, last > 2_900, copied[1] === copied[0]]).toEqual([false, true, true]);
    expect([lines[0] !== "" && "Before the log".endsWith(lines[0] ?? "?"), long[last]?.startsWith(lines.at(-1) ?? "?")]).toEqual([true, true]);
    expect(lines.slice(1, -1)).toEqual(long.slice(0, last));
  });

  it("copies every line of a long log to its end from a real drag upwards that began below it, also once other lines are drawn", async () => {
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();
    const mouse: RealMouse = new RealMouse();
    log.element.scrollIntoView({ block: "center" });
    await log.scrollUntilAsync(() => 0, () => log.list.scrollTop === 0 && log.drawn.includes(12));
    await mouse.moveAsync(log.after, 30, 8);
    await mouse.pressAsync();
    await mouse.moveAsync(log.list, 100, log.list.clientHeight - 40);
    await mouse.moveAsync(log.list, 60, 40);
    await mouse.releaseAsync();
    const copied: (string | null)[] = [log.browserCopy()];
    const isDrawn: boolean = log.drawn.includes(2_000);
    await log.scrollUntilAsync(() => log.list.scrollHeight, () => log.drawn.includes(2_999));
    copied.push(log.browserCopy());
    const lines: string[] = (copied[0] ?? "").split("\n");
    const first: number = 3_000 - (lines.length - 1);

    expect([isDrawn, first < 100, copied[1] === copied[0]]).toEqual([false, true, true]);
    expect([long[first]?.endsWith(lines[0] ?? "?"), lines.at(-1) !== "" && "After the log".startsWith(lines.at(-1) ?? "?")]).toEqual([true, true]);
    expect(lines.slice(1, -1)).toEqual(long.slice(first + 1));
  });

  it.each([
    { name: "above", isAbove: true, start: 0, line: 50, away: 3_000 },
    { name: "below", isAbove: false, start: 3_000, line: 2_950, away: 0 }
  ])("copies up to the chosen line, scrolled away since, when the text $name the log changes where the selection began", async t => {
    const { isAbove, start, line, away } = t;
    const log: SelectedLog = await new SelectedLog(long.join("\n")).settleAsync();
    const topOf = (index: number): number => log.list.scrollHeight * index / 3_000;
    await log.scrollUntilAsync(() => topOf(start), () => log.drawn.includes(line));
    const [beside] = (isAbove ? log.before : log.after).childNodes;
    if (!(beside instanceof Text))
      throw new Error("The page has no text.");
    await log.dragAsync(beside, 5, log.text(line), 4);
    await log.scrollUntilAsync(() => topOf(away), () => log.drawn.includes(Math.min(away, 2_999)));
    const isAway: boolean = !log.drawn.includes(line + (isAbove ? 1 : -1) * Resources.logBlockLines);

    const changed: Promise<void> = log.nextAsync("selectionchange");
    beside.data = "Took 2 s";
    await changed;
    const copied: string | null = log.browserCopy();

    const lines: string = (isAbove ? [...long.slice(0, line), "line"] : [` ${line}`, ...long.slice(line + 1)]).join("\n");
    expect([isAway, copied]).toEqual([true, isAbove ? `Took 2 s\n${lines}` : lines]);
  });

  it("copies the page's text and every line of each log a selection runs through, in the page's order and both ways, and leaves the selection as it was", async () => {
    const log: SelectedLog = await new SelectedLog(long.join("\n"), "one\ntwo").settleAsync();
    const top: HTMLElement = await log.addAboveAsync();
    const copied: (string | null)[] = [];
    const kept: (boolean | undefined)[] = [];
    const [above] = top.childNodes;
    const [below] = log.after.childNodes;
    if (Object.isUndefined(above) || Object.isUndefined(below))
      throw new Error("The page has no text.");
    for (const from of [above, below]) {
      const to: Node = from === above ? below : above;
      await log.selectAsync(from, 3, to, 3);
      copied.push(log.browserCopy());
      const selection: Selection | null = document.getSelection();
      kept.push(selection?.anchorNode === from && selection.focusNode === to && selection.anchorOffset === 3);
    }
    const [between] = log.before.childNodes;
    await log.selectAsync(above, 3, between ?? log.before, 3);
    copied.push(log.browserCopy());
    await log.selectAsync(log.before, 0, log.before, 1);
    copied.push(log.browserCopy());

    expect(kept).toEqual([true, true]);
    const whole: string = ["e's top", "one", "two", "Before the log", ...long, "Aft"].join("\n");
    expect(copied).toEqual([whole, whole, "e's top\none\ntwo\nBef", null]);
  });

  it("copies every line between the two ends of a drag from one long log into another, down and up, before the button is let go", async () => {
    const upper: readonly string[] = Array.from({ length: 3_000 }, (_, index) => `upper ${index}`);
    const log: SelectedLog = await new SelectedLog(long.join("\n"), upper.join("\n")).settleAsync();
    const top: HTMLElement = await log.addAboveAsync();
    const list: HTMLElement | null | undefined = top.nextElementSibling?.querySelector<HTMLElement>("[role=group], [role=feed]");
    const first: Node = await vi.waitFor(() => {
      const [text] = list?.querySelector("[data-line=\"5\"] .text")?.childNodes ?? [];
      if (!Object.isUndefined(text))
        return text;
      list?.dispatchEvent(new WheelEvent("wheel"));
      list?.scrollTo(0, 0);
      throw new Error("The upper log isn't scrolled to its top yet.");
    }, { timeout: 5_000 });
    const last: Node = log.text(2_995);
    const isDrawn: boolean = log.drawn.includes(1_000) || !Object.isNull(list?.querySelector("[data-line=\"2500\"]") ?? null);
    const copied: (string | null)[] = [];

    log.press();
    first.dispatchEvent(new Event("selectstart", { bubbles: true }));
    await log.selectAsync(first, 2, last, 4);
    copied.push(log.browserCopy());
    log.release();
    log.press();
    last.dispatchEvent(new Event("selectstart", { bubbles: true }));
    await log.selectAsync(last, 4, first, 2);
    copied.push(log.browserCopy());
    log.release();

    const lines: string = ["per 5", ...upper.slice(6), "Before the log", ...long.slice(0, 2_995), "line"].join("\n");
    expect([isDrawn, copied]).toEqual([false, [lines, lines]]);
  });

  it("copies the note above a log's end with the lines, and ends at the first line when a drag leaves the lines for the note", async () => {
    const log: SelectedLog = await new SelectedLog(new HostStepLog(StepLogOutcome.End, long.join("\n"))).settleAsync();
    const [note] = log.find(".note-text").childNodes;
    if (Object.isUndefined(note))
      throw new Error("The note has no text.");
    await log.dragAsync(note, 0, log.text(2_998), 4);
    const copied: (string | null)[] = [log.copy()];
    await log.dragAsync(log.text(2_998), 4, note, 0);
    copied.push(log.copy());

    const lines: string = [...long.slice(0, 2_998), "line"].join("\n");

    expect([copied[0]?.startsWith(`${note.textContent?.trim()}\n`), copied[0]?.endsWith(`\n${lines}`), copied[1]]).toEqual([true, true, lines]);
  });

  it("keeps a page's selection at the last line it reached while the browser's end falls between the lines, and at the log's edge before it reached one", async () => {
    const log: SelectedLog = await new SelectedLog("first\nsecond\nthird").settleAsync();
    const copied: (string | null)[] = [];
    await log.dragAsync(log.before, 0, log.list, 0);
    copied.push(log.copy());
    await log.selectAsync(log.before, 0, log.text(1), 6);
    await log.selectAsync(log.before, 0, log.list, 0);
    copied.push(log.copy());
    await log.selectAsync(log.before, 0, log.after, 1);
    log.release();
    copied.push(log.copy());
    await log.selectAsync(log.text(1), 1, log.text(1), 4);
    copied.push(log.copy());

    expect(copied).toEqual(["Before the log", "Before the log\nfirst\nsecond", "Before the log\nfirst\nsecond\nthird\nAfter the log", "eco"]);
  });
});
