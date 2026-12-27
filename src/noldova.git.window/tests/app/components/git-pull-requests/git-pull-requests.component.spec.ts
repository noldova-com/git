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
import { DatePattern, FailureCode } from "@noldova/desktop.protocol";
import { LinkPlace, RuntimeRequestException, WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitRemote, RemoteTransport } from "@noldova/git.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { GitPullRequestsComponent } from "../../../../src/app/components/git-pull-requests/git-pull-requests.component.ts";
import type { IGitPullRequests } from "../../../../src/app/interfaces/i-git-pull-requests.ts";
import { GitPullRequestList } from "../../../../src/app/models/git-pull-request-list.ts";
import { GitPullRequestRow } from "../../../../src/app/models/git-pull-request-row.ts";
import { GitPullRequests } from "../../../../src/app/services/git-pull-requests.ts";
import { TimeFormatsFixture } from "../../../fixtures/time-formats.fixture.ts";
import { Wait } from "../../../fixtures/wait.fixture.ts";

describe("GitPullRequestsComponent", () => {
  const remoteOf = (path: string = "example-owner/example-repository"): GitRemote => new GitRemote("origin", "github.com", path, RemoteTransport.Https);
  const rowOf = (n: number, counts: Partial<Pick<GitPullRequestRow, "isDraft" | "approvals" | "passed" | "failing" | "pending">> = {},
    branch: string = `change-${n}`): GitPullRequestRow =>
    new GitPullRequestRow(`pull-${n}`, `#${n}`, `Change ${n}`, `https://github.com/example-owner/example-repository/pull/${n}`, counts.isDraft ?? false, counts.approvals ?? 0,
      counts.passed ?? 0, counts.failing ?? 0, counts.pending ?? 0, branch);

  interface IMounted {
    readonly fixture: ComponentFixture<GitPullRequestsComponent>;
    readonly element: HTMLElement;
    readonly context: FakeWindowPartContext;
    readonly list: WritableSignal<GitPullRequestList | null>;
    readonly refreshed: string[];
    readonly handled: unknown[];
  }

  const mount = async (host: Partial<IGitPullRequests> = {}, isShown: WritableSignal<boolean> = signal(true)): Promise<IMounted> => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const list: WritableSignal<GitPullRequestList | null> = signal<GitPullRequestList | null>(null);
    const refreshed: string[] = [];
    const handled: unknown[] = [];
    onTestFinished(GitPullRequests.provide(context, {
      claims: t => t.host === "github.com", hostName: "GitHub", signInPage: "git-github.account",
      listFor: () => list, refresh: (folder, remote) => refreshed.push(`${folder} ${remote.path ?? ""}`), ...host
    }));
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }, { provide: WindowPartTokens.shown, useValue: isShown }] });
    vi.spyOn(TestBed.inject(ErrorHandler), "handleError").mockImplementation(error => handled.push(error));
    const fixture: ComponentFixture<GitPullRequestsComponent> = TestBed.createComponent(GitPullRequestsComponent);
    fixture.componentRef.setInput("folder", "/work/site");
    fixture.componentRef.setInput("remote", remoteOf());
    fixture.autoDetectChanges();
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement, context, list, refreshed, handled };
  };
  const texts = (element: HTMLElement, selector: string): string[] => [...element.querySelectorAll(selector)].map(t =>
    (t.children.length === 0 ? [t] : [...t.children]).map(u => (u.textContent ?? "").trim()).filter(u => u.length > 0).join(" "));
  const rem = (pixels: number): number => pixels / parseFloat(getComputedStyle(document.documentElement).fontSize);
  const click = async (mounted: IMounted, selector: string): Promise<void> => {
    mounted.element.querySelector<HTMLElement>(selector)?.click();
    await mounted.fixture.whenStable();
  };

  it("lists the first 20 pull requests with a dot and a note each, the header saying there are more, in the panel's row geometry", async () => {
    AppearanceFixture.apply(DefaultTheme.theme, ThemeMode.Light);
    onTestFinished(() => AppearanceFixture.reset());
    const mounted: IMounted = await mount();
    mounted.list.set(GitPullRequestList.ready([
      rowOf(1, { failing: 2, pending: 1, approvals: 1 }), rowOf(2, { pending: 1, passed: 3 }), rowOf(3, { approvals: 1, passed: 1 }), rowOf(4, { approvals: 2, isDraft: true }),
      rowOf(5, { isDraft: true }), rowOf(6), ...Array.from({ length: 15 }, (_, i) => rowOf(7 + i))
    ]));
    await mounted.fixture.whenStable();
    const row: DOMRect = mounted.element.querySelector(".pull-request")?.getBoundingClientRect() ?? new DOMRect();
    const dot: DOMRect = mounted.element.querySelector(".pull-request .dot")?.getBoundingClientRect() ?? new DOMRect();
    const title: DOMRect = mounted.element.querySelector(".pull-request .title")?.getBoundingClientRect() ?? new DOMRect();

    expect(texts(mounted.element, "nol-section-header .host")).toEqual(["GitHub · 20+"]);
    expect(texts(mounted.element, ".pull-request")).toHaveLength(20);
    expect(texts(mounted.element, ".pull-request").slice(0, 6)).toEqual([
      "#1 · Change 1 2 failing", "#2 · Change 2 checks running", "#3 · Change 3 1 review", "#4 · Change 4 2 reviews", "#5 · Change 5 Draft", "#6 · Change 6"
    ]);
    expect([...mounted.element.querySelectorAll(".pull-request .dot")].slice(0, 6).map(t => t.className)).toEqual(["dot failed", "dot pending", "dot ok", "dot none", "dot none", "dot none"]);
    expect([rem(row.height), rem(dot.width), rem(dot.height), rem(dot.left - row.left), rem(title.left - row.left)]).toEqual([1.5, 0.5, 0.5, 1.875, 3.25]);
    expect(getComputedStyle(mounted.element.querySelector(".pull-request") ?? mounted.element).borderTopLeftRadius).toBe(`${0.25 * parseFloat(getComputedStyle(document.documentElement).fontSize)}px`);
    expect([mounted.element.querySelector(".pull-request")?.getAttribute("title"), mounted.element.querySelector(".pull-request .title")?.getAttribute("title")])
      .toEqual([null, "Change 1"]);
  });

  it("shows only the host's name in the header up to 20, and folds the section closed and open", async () => {
    const mounted: IMounted = await mount();
    mounted.list.set(GitPullRequestList.ready(Array.from({ length: 20 }, (_, i) => rowOf(i + 1))));
    await mounted.fixture.whenStable();
    const shown: readonly unknown[] = [texts(mounted.element, "nol-section-header .host"), mounted.element.querySelectorAll(".pull-request").length];

    await click(mounted, ".nol-section-header-toggle");
    const folded: readonly unknown[] = [mounted.element.querySelectorAll(".pull-request").length, mounted.element.querySelector(".nol-section-header-toggle")?.getAttribute("aria-expanded")];
    await click(mounted, ".nol-section-header-toggle");

    expect([shown, folded, mounted.element.querySelectorAll(".pull-request").length]).toEqual([[["GitHub"], 20], [0, "false"], 20]);
  });

  it("asks the host to read when it first shows a folder, again for another folder or remote but not an equal remote, and when the window takes the focus", async () => {
    const mounted: IMounted = await mount();
    mounted.fixture.componentRef.setInput("remote", remoteOf());
    await mounted.fixture.whenStable();
    const first: readonly string[] = [...mounted.refreshed];
    mounted.fixture.componentRef.setInput("folder", "/work/other");
    await mounted.fixture.whenStable();
    mounted.fixture.componentRef.setInput("remote", remoteOf("example-owner/fork"));
    await mounted.fixture.whenStable();
    window.dispatchEvent(new FocusEvent("focus"));

    expect([first, mounted.refreshed]).toEqual([
      ["/work/site example-owner/example-repository"],
      ["/work/site example-owner/example-repository", "/work/other example-owner/example-repository", "/work/other example-owner/fork", "/work/other example-owner/fork"]
    ]);
  });

  it("asks the host to read quietly every 3 minutes while the part and the section are open, and a read missed meanwhile once they are again", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const isShown: WritableSignal<boolean> = signal(true);
    const quiet: boolean[] = [];
    const mounted: IMounted = await mount({ refresh: (_folder, _remote, isQuiet) => quiet.push(isQuiet === true) }, isShown);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });
    window.dispatchEvent(new FocusEvent("focus"));
    vi.advanceTimersByTime(180_000);
    await click(mounted, ".nol-section-header-toggle");
    vi.advanceTimersByTime(180_000);
    const folded: number = quiet.length;
    await click(mounted, ".nol-section-header-toggle");
    const open: number = quiet.length;
    isShown.set(false);
    await mounted.fixture.whenStable();
    vi.advanceTimersByTime(180_000);

    expect([folded, open, quiet]).toEqual([3, 4, [false, false, true, true]]);
  });

  it("asks the host to read again each time the host counts a change in the shown repository, and reports a count that throws", async () => {
    const changes: WritableSignal<number> = signal(4);
    const mounted: IMounted = await mount({ changesOf: remote => {
      if (remote.path === "example-owner/fork")
        throw new RangeError("count broke");
      return changes;
    } });
    changes.set(5);
    await mounted.fixture.whenStable();
    const counted: number = mounted.refreshed.length;
    mounted.fixture.componentRef.setInput("remote", remoteOf("example-owner/fork"));
    await mounted.fixture.whenStable();
    changes.set(6);
    await mounted.fixture.whenStable();

    expect([counted, mounted.refreshed.length, mounted.handled.map(String)]).toEqual([2, 3, ["RangeError: count broke"]]);
  });

  it("says the host reads until it answers, keeps the last rows while it reads again, says when there are none, and offers a signed-out host's sign-in in Settings", async () => {
    const mounted: IMounted = await mount();
    mounted.context.answer("runCommandAsync", () => Promise.resolve(null));
    const notes: string[][] = [texts(mounted.element, ".note")];
    mounted.list.set(GitPullRequestList.reading());
    await mounted.fixture.whenStable();
    notes.push(texts(mounted.element, ".note"));
    mounted.list.set(GitPullRequestList.reading([rowOf(7)]));
    await mounted.fixture.whenStable();
    notes.push(texts(mounted.element, ".pull-request"));
    mounted.list.set(GitPullRequestList.ready([]));
    await mounted.fixture.whenStable();
    notes.push(texts(mounted.element, ".note"));
    mounted.list.set(GitPullRequestList.signedOut());
    await mounted.fixture.whenStable();
    notes.push(texts(mounted.element, ".link"));
    await click(mounted, ".link");

    expect(notes).toEqual([["Reading pull requests…"], ["Reading pull requests…"], ["#7 · Change 7"], ["No open pull requests"], ["Sign in to see pull requests"]]);
    expect(mounted.context.callsOf("runCommandAsync")).toEqual([["desktop.openSettings", { page: "git-github.account" }]]);
  });

  it("says why a read failed, in the error colour, with Try again that asks the host to read again", async () => {
    const mounted: IMounted = await mount();
    mounted.list.set(GitPullRequestList.failed("GitHub answered 502."));
    await mounted.fixture.whenStable();
    const failure: Element | null = mounted.element.querySelector(".failure");
    const before: number = mounted.refreshed.length;
    await click(mounted, ".retry");

    expect([texts(mounted.element, ".failure .note"), failure?.getAttribute("role"), mounted.refreshed.length - before]).toEqual([["GitHub answered 502."], "alert", 1]);
    expect(texts(mounted.element, ".retry")).toEqual(["Try again"]);
  });

  it("keeps the rows it has under why a read failed, and says neither that it reads nor that there are none when it has no rows", async () => {
    const mounted: IMounted = await mount();
    const shown = async (rows: readonly GitPullRequestRow[]): Promise<readonly string[]> => {
      mounted.list.set(GitPullRequestList.failed("GitHub answered 502.", rows));
      await mounted.fixture.whenStable();
      return texts(mounted.element, ".note, .pull-request .title");
    };

    expect([await shown([rowOf(7)]), await shown([])]).toEqual([["GitHub answered 502.", "#7 · Change 7"], ["GitHub answered 502."]]);
  });

  const limitedList = (until: number, rows: readonly GitPullRequestRow[] = []): GitPullRequestList =>
    GitPullRequestList.failedBy(new RuntimeRequestException(FailureCode.Unavailable, "Used up.", { rateLimitedUntil: until }), "No answer.", rows);

  it("writes shortly when a used-up rate limit resets, the whole reason in the tooltip, both by the date and time format setting, and again when it changes", async () => {
    const until: number = 1_800_003_600_000;
    const mounted: IMounted = await mount();
    mounted.list.set(limitedList(until));
    await mounted.fixture.whenStable();
    const note = (): readonly unknown[] => [texts(mounted.element, ".failure .note"), mounted.element.querySelector(".failure .note")?.getAttribute("title")];
    const before: readonly unknown[] = note();
    onTestFinished(() => TimeFormatsFixture.reset());
    TimeFormatsFixture.use24Hour();
    await mounted.fixture.whenStable();
    const written = (time: string, dateTime: string): readonly unknown[] => [[`Request limit used up until ${DatePattern.format(new Date(until), time)}`],
      `GitHub's rate limit for this account is used up until ${DatePattern.format(new Date(until), dateTime)}.`];

    expect([before, note()]).toEqual([written(TimeFormatsFixture.time, TimeFormatsFixture.dateTime), written(TimeFormatsFixture.time24, TimeFormatsFixture.dateTime24)]);
  });

  it.each([
    ["shown", true, true, [true]], ["hidden", false, true, []], ["without the focus", true, false, []]
  ] as const)("leaves Try again out until a used-up rate limit resets, and then offers it, reading again by itself only while the list can be seen (%s)",
    async (_name, isShown, hasFocus, reads) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      vi.spyOn(document, "hasFocus").mockReturnValue(hasFocus);
      onTestFinished(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
      });
      const quiet: boolean[] = [];
      const mounted: IMounted = await mount({ refresh: (_folder, _remote, isQuiet) => quiet.push(isQuiet === true) }, signal(isShown));
      quiet.length = 0;
      const retriesOf = async (): Promise<number> => {
        await mounted.fixture.whenStable();
        return texts(mounted.element, ".retry").length;
      };
      mounted.list.set(limitedList(Date.now() + 60_000, [rowOf(7)]));
      const limited: number = await retriesOf();
      vi.advanceTimersByTime(59_000);
      const before: readonly unknown[] = [await retriesOf(), quiet.length];
      vi.advanceTimersByTime(1_000);

      expect([limited, before, await retriesOf(), quiet, texts(mounted.element, ".pull-request .title")]).toEqual([0, [0, 0], 1, reads, ["#7 · Change 7"]]);
    });

  it("offers Try again at once for a rate limit that already reset, reads nothing by itself, and forgets a limit once a read worked", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    onTestFinished(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });
    const mounted: IMounted = await mount();
    const before: number = mounted.refreshed.length;
    mounted.list.set(limitedList(Date.now() - 1));
    await mounted.fixture.whenStable();
    const retries: readonly string[] = texts(mounted.element, ".retry");
    mounted.list.set(limitedList(Date.now() + 60_000));
    await mounted.fixture.whenStable();
    mounted.list.set(GitPullRequestList.ready([rowOf(7)]));
    await mounted.fixture.whenStable();
    vi.advanceTimersByTime(60_000);

    expect([retries, mounted.refreshed.length - before]).toEqual([["Try again"], 0]);
  });

  it("opens a pull request in the host's own page by its key when the host opens it, and otherwise its page in the browser", async () => {
    const opened: string[] = [];
    const mounted: IMounted = await mount({
      open: (folder, row) => {
        opened.push(`${folder} ${row.key}`);
        return row.key === "pull-1";
      }
    });
    mounted.context.answer("openLinkAsync", () => Promise.resolve());
    mounted.list.set(GitPullRequestList.ready([rowOf(1), rowOf(2)]));
    await mounted.fixture.whenStable();
    const rows: HTMLElement[] = [...mounted.element.querySelectorAll<HTMLElement>(".pull-request")];
    rows[0]?.click();
    rows[1]?.click();
    await mounted.fixture.whenStable();

    expect([opened, mounted.context.callsOf("openLinkAsync")]).toEqual([
      ["/work/site pull-1", "/work/site pull-2"], [["https://github.com/example-owner/example-repository/pull/2", { place: LinkPlace.System }]]
    ]);
  });

  describe("its row's menu", () => {
    const menuOf = async (row: Element | undefined): Promise<HTMLButtonElement[]> => {
      const box: DOMRect = row?.getBoundingClientRect() ?? new DOMRect();
      row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 4, clientY: box.top + 4, button: 2 }));
      await Wait.until(() => !Object.isNull(document.querySelector("[nol-menu-item]")));
      return [...document.querySelectorAll<HTMLButtonElement>("[nol-menu-item]")];
    };
    const choose = async (row: Element | undefined, action: string): Promise<void> => {
      (await menuOf(row)).find(t => t.dataset["action"] === action)?.click();
      await Wait.until(() => Object.isNull(document.querySelector("[nol-menu-item]")));
    };
    const close = async (): Promise<void> => {
      document.querySelector("[nol-menu-item]")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
      await Wait.until(() => Object.isNull(document.querySelector("[nol-menu-item]")));
    };
    const isOff = (item: HTMLButtonElement): boolean => item.disabled || item.getAttribute("aria-disabled") === "true";

    it("offers Switch to branch, Open in browser and Copy link on the whole row, the switch off until the panel can switch and on the current branch's own", async () => {
      const mounted: IMounted = await mount();
      const switched: string[] = [];
      mounted.fixture.componentInstance.switchTo.subscribe(t => switched.push(t));
      mounted.list.set(GitPullRequestList.ready([rowOf(1), rowOf(2)]));
      await mounted.fixture.whenStable();
      const rows: Element[] = [...mounted.element.querySelectorAll(".pull-request")];
      const items: HTMLButtonElement[] = await menuOf(rows[0]);
      const before: readonly (readonly unknown[])[] = items.map(t => [t.dataset["action"], isOff(t)]);
      const beforeTexts: readonly string[] = items.map(t => (t.textContent ?? "").trim());
      await close();
      mounted.fixture.componentRef.setInput("canSwitch", true);
      mounted.fixture.componentRef.setInput("current", "change-2");
      await mounted.fixture.whenStable();
      const ownIsOff: boolean = isOff((await menuOf(rows[1]))[0] ?? document.createElement("button"));
      await close();
      await choose(rows[0], "switch");

      expect(before).toEqual([["switch", true], ["open", false], ["copy", false]]);
      expect(beforeTexts.map(t => t.endsWith("Switch to branch") || t.endsWith("Open in browser") || t.endsWith("Copy link"))).toEqual([true, true, true]);
      expect([ownIsOff, switched]).toEqual([true, ["change-1"]]);
    });

    it("keeps the switch off for a fork's pull request, also when the branch has the name of the current one or of another here", async () => {
      const mounted: IMounted = await mount();
      const forks: readonly string[] = ["hubot/hello-world:main", "hubot/hello-world:change-2", "ghost:change-2"];
      mounted.list.set(GitPullRequestList.ready([...forks.map((t, i) => rowOf(i + 3, {}, t)), rowOf(2)]));
      mounted.fixture.componentRef.setInput("canSwitch", true);
      mounted.fixture.componentRef.setInput("current", "main");
      await mounted.fixture.whenStable();
      const off: boolean[] = [];
      for (const row of mounted.element.querySelectorAll(".pull-request")) {
        off.push(isOff((await menuOf(row))[0] ?? document.createElement("button")));
        await close();
      }

      expect(off).toEqual([true, true, true, false]);
    });

    it("opens the pull request's page in the browser even for a host with its own page, copies its link, and reports a copy the system refuses", async () => {
      const mounted: IMounted = await mount({ open: () => true });
      mounted.context.answer("openLinkAsync", () => Promise.resolve());
      const writes = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("copy refused"));
      onTestFinished(() => writes.mockRestore());
      mounted.list.set(GitPullRequestList.ready([rowOf(1)]));
      await mounted.fixture.whenStable();
      const row: Element | undefined = mounted.element.querySelector(".pull-request") ?? undefined;

      await choose(row, "open");
      await choose(row, "copy");
      await choose(row, "copy");
      await Wait.until(() => mounted.handled.length > 0);

      expect([mounted.context.callsOf("openLinkAsync"), writes.mock.calls, mounted.handled.map(t => String(t))]).toEqual([
        [["https://github.com/example-owner/example-repository/pull/1", { place: LinkPlace.System }]],
        [["https://github.com/example-owner/example-repository/pull/1"], ["https://github.com/example-owner/example-repository/pull/1"]],
        ["Error: copy refused"]
      ]);
    });
  });

  it("makes each row one button with no link in it, selected while the host says its pull request's page is in front, in the panel's selection colour", async () => {
    const shown: WritableSignal<string | null> = signal<string | null>(null);
    const mounted: IMounted = await mount({ open: () => true, isShown: (folder, row) => folder === "/work/site" && row.key === shown() });
    mounted.list.set(GitPullRequestList.ready([rowOf(1), rowOf(2)]));
    await mounted.fixture.whenStable();
    const rows: HTMLElement[] = [...mounted.element.querySelectorAll<HTMLElement>(".pull-request")];
    const looks = (): readonly unknown[] => rows.map(t => [t.classList.contains("sel"), t.getAttribute("aria-current"), getComputedStyle(t).backgroundColor]);
    const before: readonly unknown[] = looks();
    shown.set("pull-2");
    await mounted.fixture.whenStable();
    const selected: string = getComputedStyle(document.documentElement).getPropertyValue("--nol-selected").trim();
    const probe: HTMLElement = document.body.appendChild(document.createElement("div"));
    probe.style.background = selected;
    const colour: string = getComputedStyle(probe).backgroundColor;
    probe.remove();

    expect([rows.map(t => [t.tagName, t.getAttribute("type"), t.querySelectorAll("a").length]), before, looks()]).toEqual([
      [["BUTTON", "button", 0], ["BUTTON", "button", 0]],
      [[false, null, "rgba(0, 0, 0, 0)"], [false, null, "rgba(0, 0, 0, 0)"]],
      [[false, null, "rgba(0, 0, 0, 0)"], [true, "true", colour]]
    ]);
  });

  it("shows no row selected for a host whose isShown throws, and reports it", async () => {
    const mounted: IMounted = await mount({ isShown: () => {
      throw new Error("shown failed");
    } });
    mounted.list.set(GitPullRequestList.ready([rowOf(1)]));
    await mounted.fixture.whenStable();

    expect([mounted.element.querySelector(".pull-request")?.classList.contains("sel"), mounted.handled.map(t => String(t)).includes("Error: shown failed")]).toEqual([false, true]);
  });

  it("opens the page in the browser for a host with no page of its own, and reports a link or a sign-in the window couldn't open", async () => {
    const mounted: IMounted = await mount();
    mounted.context.answer("openLinkAsync", () => Promise.reject(new Error("no browser")));
    mounted.context.answer("runCommandAsync", () => Promise.reject(new Error("no settings")));
    mounted.list.set(GitPullRequestList.ready([rowOf(3)]));
    await mounted.fixture.whenStable();
    await click(mounted, ".pull-request");
    mounted.list.set(GitPullRequestList.signedOut());
    await mounted.fixture.whenStable();
    await click(mounted, ".link");
    await Wait.until(() => mounted.handled.length === 2);

    expect([mounted.context.callsOf("openLinkAsync").map(t => t[0]), mounted.handled.map(String)]).toEqual([
      ["https://github.com/example-owner/example-repository/pull/3"], ["Error: no browser", "Error: no settings"]
    ]);
  });

  it("reports a host's list or read that throws, reading on as if it had none, and shows nothing for a remote no host claims", async () => {
    const mounted: IMounted = await mount({
      listFor: () => { throw new RangeError("list broke"); },
      refresh: () => { throw new RangeError("read broke"); }
    });
    const reading: string[] = texts(mounted.element, ".note");
    mounted.fixture.componentRef.setInput("remote", new GitRemote("nas", "nas.home", "notes", RemoteTransport.Ssh));
    await mounted.fixture.whenStable();

    expect([reading, mounted.element.children.length, mounted.handled.map(String).sort()]).toEqual([
      ["Reading pull requests…"], 0, ["RangeError: list broke", "RangeError: read broke"]
    ]);
  });

  it("reports a host's page that throws and opens the pull request's page in the browser instead", async () => {
    const mounted: IMounted = await mount({ open: () => { throw new RangeError("page broke"); } });
    mounted.context.answer("openLinkAsync", () => Promise.resolve());
    mounted.list.set(GitPullRequestList.ready([rowOf(4)]));
    await mounted.fixture.whenStable();
    await click(mounted, ".pull-request");

    expect([mounted.handled.map(String), mounted.context.callsOf("openLinkAsync").map(t => t[0])]).toEqual([
      ["RangeError: page broke"], ["https://github.com/example-owner/example-repository/pull/4"]
    ]);
  });
});
