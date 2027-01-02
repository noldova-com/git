/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ErrorHandler, signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { DatePattern } from "@noldova/desktop.protocol";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { FailureCode, GitCommand, GitCommandLog, GitCommandOutput } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";

import { GitCommandLogComponent } from "../../../../src/app/components/git-command-log/git-command-log.component.ts";
import { GitRuntimeClient } from "../../../../src/app/services/git-runtime-client.ts";
import { GitCommandLogs } from "../../../../src/app/services/git-command-logs.ts";
import type { GitCommandAsk } from "../../../../src/app/models/git-command-ask.ts";
import { GitFixtures } from "../../../fixtures/git-fixtures.fixture.ts";
import { GitHeldRequests } from "../../../fixtures/git-held-requests.fixture.ts";
import { RightEdge } from "../../../fixtures/right-edge.fixture.ts";
import { RowLook } from "../../../fixtures/row-look.fixture.ts";
import { TimeFormatsFixture } from "../../../fixtures/time-formats.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

class MountedLog {
  public readonly fixture: ComponentFixture<GitCommandLogComponent>;
  public readonly element: HTMLElement;
  public readonly handled: WritableSignal<string[]>;
  public readonly shown: WritableSignal<string | null>;

  public constructor(fixture: ComponentFixture<GitCommandLogComponent>, element: HTMLElement, handled: WritableSignal<string[]>, shown: WritableSignal<string | null>) {
    this.fixture = fixture;
    this.element = element;
    this.handled = handled;
    this.shown = shown;
  }
}

describe("GitCommandLogComponent", () => {
  const at: string = "2026-11-22T18:05:00Z";
  const push: GitCommand = new GitCommand("2", at, `git push --porcelain -- origin 8c41e0a:refs/heads/${"feature/".repeat(40)}graph`, 1, 1_250);
  const time: string = DatePattern.format(new Date(at), "h:mm a");
  const commands: GitCommandLog = new GitCommandLog([new GitCommand("1", at, "git add -- a.txt", 0, 40), push, new GitCommand("3", at, "git fetch --quiet", null, 30_000)]);

  const mount = (context: FakeWindowPartContext): MountedLog => {
    const shown: WritableSignal<string | null> = GitFixtures.setUp(context);
    const handled: WritableSignal<string[]> = signal<string[]>([]);
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.update(t => [...t, String(error)]));
    const fixture: ComponentFixture<GitCommandLogComponent> = TestBed.createComponent(GitCommandLogComponent);
    fixture.componentRef.setInput("instance", GitFixtures.folder);
    fixture.autoDetectChanges();
    return new MountedLog(fixture, fixture.nativeElement, handled, shown);
  };
  const until = (done: () => boolean): Promise<void> => Wait.until(done);
  const rows = (element: HTMLElement): string[][] =>
    [...element.querySelectorAll(".command")].map(row => [...row.children].map(t => (t.children.length === 0 ? [t] : [...t.children]).map(u => (u.textContent ?? "").trim()).join(" ")));
  const requests = (context: FakeWindowPartContext): readonly (readonly unknown[])[] => context.callsOf("requestAsync").filter(t => t[0] !== "git.status");
  const rem = (pixels: number): number => pixels / parseFloat(getComputedStyle(document.documentElement).fontSize);

  beforeEach(() => AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light));

  afterEach(() => {
    TimeFormatsFixture.reset();
    AppearanceFixture.reset();
  });

  it("lists the commands oldest first, the newest at the end, with when each started, its line, how it ended and how long it took, cutting a long line in its column", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": commands.toJson() });
    const { element } = mount(context);
    await until(() => element.querySelectorAll(".command").length === 3);
    const line: HTMLElement | null = element.querySelector<HTMLElement>(".command:nth-child(2) .line");
    const row: DOMRect = element.querySelector(".command")?.getBoundingClientRect() ?? new DOMRect();
    const list: DOMRect = element.querySelector(".commands")?.getBoundingClientRect() ?? new DOMRect();

    expect(rows(element)).toEqual([
      [time, "git add -- a.txt", "check_circle Done", "40 ms"],
      [time, push.line, "error Exit code 1", "1.3 s"],
      [time, "git fetch --quiet", "do_not_disturb_on Didn't finish", "30.0 s"]
    ]);
    expect([...element.querySelectorAll(".exit")].map(t => t.className)).toEqual(["exit ok", "exit failure", "exit muted"]);
    expect([line?.title, (line?.scrollWidth ?? 0) > (line?.clientWidth ?? 0), rem(row.height), rem(row.left - list.left), rem(list.right - row.right)]).toEqual([
      push.line, true, 1.5, RightEdge.contentInset(), RightEdge.contentInset()
    ]);
    expect(RowLook.of(element.querySelectorAll(".command"))).toEqual([1.5, 0.125, 0]);
  });

  it("shows when each command started by the time format setting, and again when it changes", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": commands.toJson() });
    const { element } = mount(context);
    await until(() => element.querySelectorAll(".command").length === 3);
    const before: string[] = [...element.querySelectorAll(".command .time")].map(t => (t.textContent ?? "").trim());
    TimeFormatsFixture.use24Hour();
    const after: string = DatePattern.format(new Date(at), "HH:mm");
    await until(() => element.querySelector(".command .time")?.textContent?.trim() === after);

    expect([before, [...element.querySelectorAll(".command .time")].map(t => (t.textContent ?? "").trim())])
      .toEqual([[time, time, time], [after, after, after]]);
  });

  it("ends every row's duration, whatever its length, the content padding inside the panel, with no gutter kept for a scrollbar the list doesn't show", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": commands.toJson() });
    const { element } = mount(context);
    await until(() => element.querySelectorAll(".command").length === 3);
    const list: Element | null = element.querySelector(".commands");
    const edge: number = RightEdge.insideOf(element, RightEdge.contentInset());

    expect([Object.isNull(list) ? null : RightEdge.insideOf(list, 0), getComputedStyle(element).scrollbarGutter]).toEqual([RightEdge.insideOf(element, 0), "auto"]);
    expect([1, 2, 3].flatMap(t => RightEdge.missesOf(element, edge, [`.command:nth-child(${String(t)}) .duration`]))).toEqual([]);
    await page.screenshot({ element, path: "../../../../../../_build/window/screenshots/git-command-log.png" });
  });

  it("draws no card, heading, help text or line between rows, the first row at its top and each row's time the content padding inside the panel", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": commands.toJson() });
    const { element } = mount(context);
    await until(() => element.querySelectorAll(".command").length === 3);
    const panel: HTMLElement = element.querySelector<HTMLElement>(".panel") ?? element;
    const leftOf = (selector: string): number => rem((element.querySelector(selector)?.getBoundingClientRect().left ?? 0) - element.getBoundingClientRect().left);

    const style: CSSStyleDeclaration = getComputedStyle(element);
    expect([style.paddingLeft, style.paddingRight, getComputedStyle(panel).backgroundColor, getComputedStyle(panel).borderTopWidth]).toEqual(["0px", "0px", "rgba(0, 0, 0, 0)", "0px"]);
    const top: number = rem((element.querySelector(".command")?.getBoundingClientRect().top ?? -1) - element.getBoundingClientRect().top - parseFloat(style.paddingTop));
    const lines: readonly string[] = [...element.querySelectorAll(".command")].flatMap(t => [getComputedStyle(t).borderTopWidth, getComputedStyle(t).borderBottomWidth]);

    expect([element.querySelectorAll("h1, h2, header, .hint, hr").length, top, leftOf(".command .time"), new Set(lines)]).toEqual([0, 0, RightEdge.contentInset(), new Set(["0px"])]);
  });

  it("keeps the newest row in sight as commands arrive, and leaves the list where it is once the person has scrolled up, before any scroll event", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let count: number = 30;
    const logOf = (): GitCommandLog => new GitCommandLog(Array.from({ length: count }, (_, index) => new GitCommand(String(index), at, `git add -- f${index}.txt`, 0, 40)));
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": () => logOf().toJson() });
    const { element } = mount(context);
    element.style.height = "10rem";
    const list = (): HTMLElement => element.querySelector<HTMLElement>(".commands") ?? element;
    const gapUnderLast = (): number => rem(list().getBoundingClientRect().bottom - (element.querySelector(".command:last-child")?.getBoundingClientRect().bottom ?? 0));
    const arriveAsync = async (more: number): Promise<void> => {
      count += more;
      context.raiseEvent("git.changed", { folder: GitFixtures.folder });
      await until(() => element.querySelectorAll(".command").length === count);
      await Wait.drainedAsync();
    };
    await until(() => element.querySelectorAll(".command").length === count);
    await Wait.drainedAsync();
    const opened: number = gapUnderLast();
    await arriveAsync(5);
    const followed: number = gapUnderLast();
    list().scrollTop = 0;
    await arriveAsync(5);

    expect([opened, followed, list().scrollTop, rem((element.querySelector(".command")?.getBoundingClientRect().top ?? -1) - list().getBoundingClientRect().top)]).toEqual([0, 0, 0, 0]);
  });

  it("keeps the newest row in sight when the list shrinks at its end, and leaves a list scrolled up where it is", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const log: GitCommandLog = new GitCommandLog(Array.from({ length: 30 }, (_, index) => new GitCommand(String(index), at, `git add -- f${index}.txt`, 0, 40)));
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": log.toJson() });
    const { element } = mount(context);
    element.style.height = "10rem";
    const list = (): HTMLElement => element.querySelector<HTMLElement>(".commands") ?? element;
    const gapUnderLast = (): number => rem(list().getBoundingClientRect().bottom - (element.querySelector(".command:last-child")?.getBoundingClientRect().bottom ?? 0));
    const resizeAsync = async (height: string): Promise<void> => {
      const before: number = list().clientHeight;
      let seen: boolean = false;
      const observer: ResizeObserver = new ResizeObserver(() => {
        seen = list().clientHeight !== before;
      });
      observer.observe(list());
      element.style.height = height;
      await until(() => seen);
      observer.disconnect();
    };
    await until(() => element.querySelectorAll(".command").length === 30);
    await Wait.drainedAsync();
    await resizeAsync("6rem");
    const shrunk: number = gapUnderLast();
    list().scrollTop = 0;
    await resizeAsync("5rem");

    expect([shrunk, list().scrollTop]).toEqual([0, 0]);
  });

  it("says no command ran yet, and reads the log again each time the repository changes", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let log: GitCommandLog = new GitCommandLog([]);
    let fingerprint: number = 1;
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": () => GitFixtures.status([], null, { fingerprint: `f${fingerprint}` }).toJson(), "git.commandLog": () => log.toJson()
    });
    const { element } = mount(context);
    await until(() => !Object.isNull(element.querySelector(".note")));
    const empty: string | undefined = element.querySelector(".note")?.textContent?.trim();

    log = commands;
    fingerprint = 2;
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await until(() => element.querySelectorAll(".command").length === 3);

    expect([empty, element.querySelector(".note")]).toEqual(["No git commands yet: each write you make here shows its command as it runs.", null]);
  });

  it("drops a read's log or failure once a later read started, keeping the later one's", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    let fingerprint: number = 1;
    const held: GitHeldRequests = new GitHeldRequests(context, ["git.commandLog"], {
      ...GitFixtures.watching, "git.status": () => GitFixtures.status([], null, { fingerprint: `f${fingerprint}` }).toJson()
    });
    const reads = vi.spyOn(GitRuntimeClient.prototype, "commandLogAsync");
    onTestFinished(() => reads.mockRestore());
    const { fixture, element } = mount(context);
    const changed = (): void => {
      fingerprint += 1;
      context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    };
    const settledAsync = async (): Promise<void> => {
      await Promise.allSettled(reads.mock.results.flatMap(t => t.type === "return" ? [t.value] : []));
      await fixture.whenStable();
    };

    const first = await held.nextAsync("git.commandLog");
    changed();
    const second = await held.nextAsync("git.commandLog");
    second(GitFixtures.failure(FailureCode.Unavailable, null, "Git can't run."));
    await until(() => !Object.isNull(element.querySelector(".failure")));
    first(commands.toJson());
    await settledAsync();
    const failed: readonly unknown[] = [element.querySelector(".failure")?.textContent?.trim(), element.querySelectorAll(".command").length];
    changed();
    const third = await held.nextAsync("git.commandLog");
    changed();
    const fourth = await held.nextAsync("git.commandLog");
    fourth(new GitCommandLog([]).toJson());
    await until(() => !Object.isNull(element.querySelector(".note:not(.failure)")));
    third(GitFixtures.failure(FailureCode.Unavailable, null, "Old failure."));
    await settledAsync();

    expect([failed, element.querySelector(".failure"), !Object.isNull(element.querySelector(".note:not(.failure)"))]).toEqual([["Git can't run.", 0], null, true]);
  });

  it("says why a read failed, keeps a later read's log over an earlier one's, and reports a failure outside Git", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": GitFixtures.failure(FailureCode.Unavailable, null, "Git can't run.") });
    const { element, handled } = mount(context);
    await until(() => !Object.isNull(element.querySelector(".failure")));
    const failed: string | undefined = element.querySelector(".failure")?.textContent?.trim();

    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status([], null, { fingerprint: "f2" }).toJson(), "git.commandLog": new Error("log broke") });
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await until(() => handled().length > 0);

    expect([failed, handled()]).toEqual(["Git can't run.", ["Error: log broke"]]);
  });

  it("watches its own repository while it is open, whichever repository the Git view shows, and reads again only when that repository changes", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson() });
    const { fixture, shown } = mount(context);
    shown.set("/work/other");
    await until(() => requests(context).length === 2);
    context.raiseEvent("git.changed", { folder: "/work/other" });
    context.raiseEvent("git.changed", { folder: GitFixtures.folder });
    await until(() => requests(context).length === 3);
    fixture.destroy();
    await until(() => requests(context).length === 4);

    expect(requests(context)).toEqual([
      ["git.watch", { folder: GitFixtures.folder }], ["git.commandLog", { folder: GitFixtures.folder }], ["git.commandLog", { folder: GitFixtures.folder }],
      ["git.unwatch", { folder: GitFixtures.folder }]
    ]);
  });

  it("logs that it can't watch its repository, or stop watching it, and still lists the commands", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    GitFixtures.answerWith(context, {
      ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": commands.toJson(),
      "git.watch": GitFixtures.failure(FailureCode.Unavailable, null, "No watcher."), "git.unwatch": GitFixtures.failure(FailureCode.Unavailable, null, "Gone.")
    });
    const { fixture, element } = mount(context);
    await until(() => element.querySelectorAll(".command").length === 3 && context.callsOf("log").length === 1);
    fixture.destroy();
    await until(() => context.callsOf("log").length === 2);

    expect(context.callsOf("log")).toEqual([
      [`The command log of ${GitFixtures.folder} doesn't follow new commands, since the folder couldn't be watched: No watcher.`],
      [`The command log couldn't stop watching ${GitFixtures.folder}: Gone.`]
    ]);
  });

  describe("with what git printed", () => {
    const message: string = "error: gpg failed to sign the data\nfatal: failed to write commit object";
    const failed: GitCommand = new GitCommand("c9", "2026-11-22T18:05:02Z", "git commit -F -", 128, 90, undefined, true);
    const around: readonly GitCommand[] = Array.from({ length: 30 }, (_, index) => new GitCommand(String(index), `2026-11-22T18:05:${index < 15 ? "01" : "03"}Z`, `git add -- f${index}.txt`, 0, 40));
    const withFailed: GitCommandLog = new GitCommandLog([...around.slice(0, 15), failed, ...around.slice(15)]);
    const answers = (log: GitCommandLog | Error, output: GitCommandOutput | Error | null): FakeWindowPartContext => {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      GitFixtures.answerWith(context, {
        ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": log instanceof Error ? log : log.toJson(),
        "git.commandOutput": output instanceof GitCommandOutput ? output.toJson() : output
      });
      return context;
    };
    const textOf = (element: HTMLElement, selector: string): string | undefined => element.querySelector(selector)?.textContent?.trim();
    const askFor = (folder: string): void => GitCommandLogs.openAt(new FakeWindowPartContext(), folder, failed.id);

    afterEach(() => {
      const ask: GitCommandAsk | null = GitCommandLogs.ask();
      if (!Object.isNull(ask))
        GitCommandLogs.take(ask);
    });

    it("opens at the failed command, its message unfolded with its line breaks, and stays there as commands arrive", async () => {
      const context: FakeWindowPartContext = answers(withFailed, new GitCommandOutput(failed, message));
      askFor(GitFixtures.folder);
      const { element } = mount(context);
      element.style.height = "10rem";
      await until(() => !Object.isNull(element.querySelector(".output-text")) && element.querySelectorAll(".command").length === 31);
      const list: HTMLElement = element.querySelector<HTMLElement>(".commands") ?? element;
      const row = (): HTMLElement => element.querySelector<HTMLElement>("[data-command=c9]") ?? element;
      const topOf = (): number => rem(row().getBoundingClientRect().top - list.getBoundingClientRect().top);
      await until(() => Math.abs(topOf()) < 0.1);
      GitFixtures.answerWith(context, {
        ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": new GitCommandLog([...withFailed.commands, new GitCommand("z", "2026-11-22T18:06:00Z", "git fetch", 0, 1)]).toJson()
      });
      context.raiseEvent("git.changed", { folder: GitFixtures.folder });
      await until(() => element.querySelectorAll(".command").length === 32);
      await Wait.drainedAsync();

      const text: HTMLElement = row().querySelector<HTMLElement>(".output-text") ?? element;
      expect([topOf() < 0.1, text.textContent, getComputedStyle(text).whiteSpace, textOf(element, ".output > .muted")]).toEqual([true, message, "pre-wrap", "Git output"]);
      expect([requests(context).filter(t => t[0] === "git.commandOutput"), GitCommandLogs.ask()]).toEqual([[["git.commandOutput", { id: "c9" }]], null]);
    });

    it("folds and unfolds a message from its row's button, offered only where git printed something", async () => {
      const context: FakeWindowPartContext = answers(withFailed, new GitCommandOutput(failed, message));
      const { element } = mount(context);
      await until(() => element.querySelectorAll(".command").length === 31);
      const button: HTMLButtonElement = element.querySelector<HTMLButtonElement>(".expand") ?? document.createElement("button");
      const look = (): readonly unknown[] => [button.getAttribute("aria-label"), button.getAttribute("aria-expanded"), textOf(element, ".output-text")];
      const folded: readonly unknown[] = look();
      const height: number = rem(button.closest(".command")?.getBoundingClientRect().height ?? 0);
      button.click();
      await until(() => !Object.isNull(element.querySelector(".output-text")));
      const unfolded: readonly unknown[] = look();
      button.click();
      await until(() => Object.isNull(element.querySelector(".output-text")));

      expect([element.querySelectorAll(".expand").length, height, folded, unfolded, look()])
        .toEqual([1, 1.5, ["Show Git output", "false", undefined], ["Hide Git output", "true", message], ["Show Git output", "false", undefined]]);
    });

    it("shows the command of a failed clone, whose folder has no log, under why the log can't be read", async () => {
      askFor(GitFixtures.folder);
      const { element } = mount(answers(GitFixtures.failure(FailureCode.NotRepository, null, "The folder isn't in a Git repository."), new GitCommandOutput(failed, message)));
      await until(() => !Object.isNull(element.querySelector(".output-text")) && !Object.isNull(element.querySelector(".failure")));

      expect([textOf(element, ".note"), element.querySelectorAll(".command").length, textOf(element, ".command .line")]).toEqual(["The folder isn't in a Git repository.", 1, failed.line]);
    });

    it("puts the asked command in its place by time when the log no longer holds it, and last when nothing ran after it", async () => {
      askFor(GitFixtures.folder);
      const context: FakeWindowPartContext = answers(new GitCommandLog(around), new GitCommandOutput(failed, message));
      const { element } = mount(context);
      const placeOf = (): number => [...element.querySelectorAll(".command")].findIndex(t => t.getAttribute("data-command") === failed.id);
      await until(() => element.querySelectorAll(".command").length === 31);
      const between: number = placeOf();
      GitFixtures.answerWith(context, { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": new GitCommandLog(around.slice(0, 15)).toJson() });
      context.raiseEvent("git.changed", { folder: GitFixtures.folder });
      await until(() => element.querySelectorAll(".command").length === 16);

      expect([between, placeOf()]).toEqual([15, 15]);
    });

    it("says the details are gone once they are no longer kept, and leaves another folder's ask alone", async () => {
      askFor("/work/other");
      const { element } = mount(answers(withFailed, null));
      await until(() => element.querySelectorAll(".command").length === 31);
      const other: readonly unknown[] = [element.querySelector(".note"), GitCommandLogs.ask()?.folder];
      askFor(GitFixtures.folder);
      await until(() => !Object.isNull(element.querySelector(".note")));

      expect([other, textOf(element, ".note"), element.querySelector(".output")]).toEqual([[null, "/work/other"], "Details are no longer available.", null]);
    });

    const other: GitCommand = new GitCommand("c8", "2026-11-22T18:05:02Z", "git push", 1, 70, undefined, true);
    const mountHeld = (log: () => GitCommandLog): [MountedLog, GitHeldRequests, FakeWindowPartContext] => {
      const context: FakeWindowPartContext = new FakeWindowPartContext();
      const held: GitHeldRequests = new GitHeldRequests(context, ["git.commandOutput"], { ...GitFixtures.watching, "git.status": GitFixtures.status().toJson(), "git.commandLog": () => log().toJson() });
      const mounted: MountedLog = mount(context);
      mounted.element.style.height = "10rem";
      return [mounted, held, context];
    };
    const unfolded = (element: HTMLElement): readonly (string | undefined)[] => [...element.querySelectorAll<HTMLElement>(".command:has(.output-text)")].map(t => t.dataset["command"]);
    const topIn = (element: HTMLElement, id: string): number =>
      rem((element.querySelector(`[data-command=${id}]`)?.getBoundingClientRect().top ?? -1) - (element.querySelector(".commands")?.getBoundingClientRect().top ?? 0));
    const orders: readonly (readonly [string, readonly [number, number]])[] = [["first", [1, 0]], ["last", [0, 1]]];

    it.each(orders)("opens at the command asked for last, whose answer comes %s", async (_, order) => {
      const [{ fixture, element }, held] = mountHeld(() => new GitCommandLog([other, ...around, failed]));
      await until(() => element.querySelectorAll(".command").length === 32);
      GitCommandLogs.openAt(new FakeWindowPartContext(), GitFixtures.folder, failed.id);
      const earlier = await held.nextAsync("git.commandOutput");
      GitCommandLogs.openAt(new FakeWindowPartContext(), GitFixtures.folder, other.id);
      const later = await held.nextAsync("git.commandOutput");
      const answer: readonly (() => void)[] = [() => earlier(new GitCommandOutput(failed, message).toJson()), () => later(new GitCommandOutput(other, "fatal: other").toJson())];
      for (const index of order) {
        answer[index]?.();
        await Wait.drainedAsync();
        await fixture.whenStable();
      }

      expect([unfolded(element), textOf(element, ".output-text"), Math.abs(topIn(element, other.id)) < 0.1, element.querySelector(".note")]).toEqual([[other.id], "fatal: other", true, null]);
    });

    it.each(orders)("says the command asked for last is gone, and shows no earlier asked one the log doesn't hold, when the last answer comes %s", async (_, order) => {
      const [{ fixture, element }, held] = mountHeld(() => new GitCommandLog(around));
      await until(() => element.querySelectorAll(".command").length === 30);
      askFor(GitFixtures.folder);
      await held.answerAsync("git.commandOutput", new GitCommandOutput(failed, message).toJson());
      await until(() => unfolded(element).length === 1);
      const shown: readonly unknown[] = unfolded(element);
      GitCommandLogs.openAt(new FakeWindowPartContext(), GitFixtures.folder, other.id);
      const earlier = await held.nextAsync("git.commandOutput");
      GitCommandLogs.openAt(new FakeWindowPartContext(), GitFixtures.folder, "gone");
      const later = await held.nextAsync("git.commandOutput");
      const answer: readonly (() => void)[] = [() => earlier(new GitCommandOutput(other, "fatal: other").toJson()), () => later(null)];
      for (const index of order) {
        answer[index]?.();
        await Wait.drainedAsync();
        await fixture.whenStable();
      }

      expect([shown, unfolded(element), element.querySelectorAll(".command").length, textOf(element, ".note")]).toEqual([["c9"], [], 30, "Details are no longer available."]);
    });

    it("says the details of a row the person unfolds are gone, and nothing once another row's are there", async () => {
      const [{ element }, held] = mountHeld(() => new GitCommandLog([other, failed]));
      await until(() => element.querySelectorAll(".expand").length === 2);
      const buttons: readonly HTMLButtonElement[] = [...element.querySelectorAll<HTMLButtonElement>(".expand")];
      buttons[0]?.click();
      await held.answerAsync("git.commandOutput", null);
      await until(() => !Object.isNull(element.querySelector(".note")));
      const gone: readonly unknown[] = [textOf(element, ".note"), unfolded(element)];
      buttons[1]?.click();
      await held.answerAsync("git.commandOutput", new GitCommandOutput(failed, message).toJson());
      await until(() => unfolded(element).length === 1);

      expect([gone, element.querySelector(".note"), unfolded(element)]).toEqual([["Details are no longer available.", []], null, ["c9"]]);
    });

    it.each([["before", false], ["after", true]] as const)("lets a message go with its row, which leaves the log %s the message is read, and follows new commands again", async (_, isLate) => {
      let log: GitCommandLog = new GitCommandLog([failed, ...around]);
      const [{ fixture, element }, held, context] = mountHeld(() => log);
      const arriveAsync = async (next: readonly GitCommand[]): Promise<void> => {
        log = new GitCommandLog(next);
        context.raiseEvent("git.changed", { folder: GitFixtures.folder });
        await until(() => element.querySelectorAll(".command").length === next.length);
        await Wait.drainedAsync();
      };
      const printed: JsonValue = new GitCommandOutput(failed, message).toJson();
      await until(() => element.querySelectorAll(".command").length === 31);
      element.querySelector<HTMLButtonElement>(".expand")?.click();
      const answer = await held.nextAsync("git.commandOutput");
      if (!isLate) {
        answer(printed);
        await until(() => unfolded(element).length === 1);
      }
      await arriveAsync(around);
      if (isLate) {
        answer(printed);
        await Wait.drainedAsync();
        await fixture.whenStable();
      }
      const list: HTMLElement = element.querySelector<HTMLElement>(".commands") ?? element;
      list.scrollTop = list.scrollHeight;
      await arriveAsync([...around, new GitCommand("z", "2026-11-22T18:06:00Z", "git fetch", 0, 1)]);
      const gap: number = rem(list.getBoundingClientRect().bottom - (element.querySelector("[data-command=z]")?.getBoundingClientRect().bottom ?? 0));
      await arriveAsync([failed, ...around]);

      expect([gap, unfolded(element)]).toEqual([0, []]);
    });

    it("says nothing of a row that left the log before its details turn out to be gone, and keeps another's message open", async () => {
      let log: GitCommandLog = new GitCommandLog([failed, other]);
      const [{ fixture, element }, held, context] = mountHeld(() => log);
      await until(() => element.querySelectorAll(".expand").length === 2);
      element.querySelector<HTMLButtonElement>("[data-command=c9] .expand")?.click();
      const answer = await held.nextAsync("git.commandOutput");
      log = new GitCommandLog([other]);
      context.raiseEvent("git.changed", { folder: GitFixtures.folder });
      await until(() => element.querySelectorAll(".command").length === 1);
      element.querySelector<HTMLButtonElement>("[data-command=c8] .expand")?.click();
      await held.answerAsync("git.commandOutput", new GitCommandOutput(other, "fatal: other").toJson());
      await until(() => unfolded(element).length === 1);
      answer(null);
      await Wait.drainedAsync();
      await fixture.whenStable();

      expect([unfolded(element), textOf(element, ".output-text"), element.querySelector(".note")]).toEqual([["c8"], "fatal: other", null]);
    });

    it("reports a details read that fails", async () => {
      askFor(GitFixtures.folder);
      const { element, handled } = mount(answers(withFailed, new Error("output broke")));
      await until(() => handled().length > 0);

      expect([handled(), element.querySelector(".output")]).toEqual([["Error: output broke"], null]);
    });

    const long: string = `${Array.from({ length: 24 }, (_, index) => `src/pages/page-${index}.ts:${index + 1}:1 error Unexpected any. Specify a different type`).join("\n")}\nhusky - pre-commit script failed (code 1)\n${"x".repeat(400)}`;
    const looks = AppearanceFixture.modes.flatMap(mode => [["short", mode, message], ["long", mode, long]] as const);

    it.each(looks)("lays a %s message under its command, from the line's start, with the exit code whole and no scrolling sideways, in %s mode", async (name, mode, output) => {
      AppearanceFixture.apply(DefaultTheme.theme, mode);
      askFor(GitFixtures.folder);
      const { element } = mount(answers(new GitCommandLog([...commands.commands, failed]), new GitCommandOutput(failed, output)));
      element.style.width = "50rem";
      element.style.height = "30rem";
      await until(() => !Object.isNull(element.querySelector(".output-text")) && element.querySelectorAll(".command").length === 4);
      await Wait.drainedAsync();
      const leftOf = (selector: string): number => rem(element.querySelector(`[data-command=c9] ${selector}`)?.getBoundingClientRect().left ?? -1);
      const list: HTMLElement = element.querySelector<HTMLElement>(".commands") ?? element;
      const boxOf = (selector: string): DOMRect => element.querySelector(`[data-command=c9] ${selector}`)?.getBoundingClientRect() ?? new DOMRect();
      const exit: HTMLElement = element.querySelector<HTMLElement>("[data-command=c9] .exit-text") ?? element;

      expect([leftOf(".output-text") - leftOf(".line"), leftOf(".output > .muted") - leftOf(".line"), list.scrollWidth <= list.clientWidth, exit.scrollWidth <= exit.clientWidth])
        .toEqual([0, 0, true, true]);
      expect([rem(boxOf(".output > .muted").top - boxOf(".output").top) >= 0.5, rem(boxOf(".output").bottom - boxOf(".output-text").bottom)]).toEqual([true, 0.5]);
      await page.screenshot({ element, path: `../../../../../../_build/window/screenshots/git-command-log-${name}-${mode}.png` });
    });
  });
});
