/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonObject } from "@noldova/context.json";
import { LinkPlace, WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { DeviceCode, HostAccount, HostEventsState, HostSignIn, SignInFailure } from "@noldova/git.hosting.protocol";
import { ClipboardWriter } from "@noldova/ui.components.angular";
import { ClipboardWriterFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GitHubLiveUpdatesComponent } from "../../../../src/app/components/github-live-updates/github-live-updates.component.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";
import { UnhandledRejections } from "../../../fixtures/unhandled-rejections.fixture.ts";
import { WindowFailure } from "../../../fixtures/window-failure.fixture.ts";

const code: DeviceCode = new DeviceCode("WDJB-MJHT", "https://github.com/login/device", Date.now() + 872_000);
const signedIn: HostSignIn = HostSignIn.signedIn(new HostAccount("octocat", null, null, []));

class Page {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly requests: RequestAnswers = new RequestAnswers(this.context);
  public fixture: ComponentFixture<GitHubLiveUpdatesComponent> | null = null;

  public get element(): HTMLElement {
    const element = this.fixture?.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The page isn't open.");
    return element;
  }

  public get logs(): readonly unknown[] {
    return this.context.callsOf("log").map(t => t[0]);
  }

  public get clipboard(): string[] {
    const writer = TestBed.inject(ClipboardWriter);
    return writer instanceof ClipboardWriterFixture ? writer.texts : [];
  }

  public async openAsync(first: HostSignIn | null, state: JsonObject | null = new HostEventsState("github.com", []).toJson()): Promise<this> {
    this.requests.answer(GitHubNames.readEventsSignInMethod, Object.isNull(first) ? null : first.toJson());
    this.requests.always(GitHubNames.readEventsStateMethod, state);
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: this.context }] });
    this.fixture = TestBed.createComponent(GitHubLiveUpdatesComponent);
    await this.settleAsync();
    return this;
  }

  public async settleAsync(): Promise<void> {
    await this.fixture?.whenStable();
    this.fixture?.detectChanges();
    await this.fixture?.whenStable();
    this.fixture?.detectChanges();
  }

  public texts(selector: string): string[] {
    return [...this.element.querySelectorAll(selector)].map(t => (t.textContent ?? "").replace(/\s+/g, " ").trim());
  }

  public async clickAsync(label: string): Promise<void> {
    const found = [...this.element.querySelectorAll("button")].find(t => (t.textContent ?? "").includes(label));
    if (Object.isUndefined(found))
      throw new Error(`No button reads ${label}.`);
    found.click();
    await this.settleAsync();
  }
}

describe("GitHubLiveUpdatesComponent", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows nothing while the main process answers that live updates are off", async () => {
    const page = await new Page().openAsync(null);
    page.context.raiseEvent(GitHubNames.eventsSignInChangedEvent, signedIn.toJson());
    await page.settleAsync();

    expect([page.element.innerHTML.includes("section"), page.requests.methods]).toEqual([false, [GitHubNames.readEventsSignInMethod]]);
  });

  it("offers to turn live updates on, signs in with a code it copies and opens, and shows them on with Turn off", async () => {
    const page = await new Page().openAsync(HostSignIn.signedOut());
    const off = [...page.texts("h3, p"), ...page.texts("button .nol-button-label")];
    page.requests.answer(GitHubNames.startEventsSignInMethod, HostSignIn.waiting(code).toJson());
    page.context.answer("openLinkAsync", async () => undefined);
    await page.clickAsync("Turn on");
    const waiting = [...page.texts("h3, .nol-git-github-code"), ...page.texts("button .nol-button-label")];
    page.context.raiseEvent(GitHubNames.eventsSignInChangedEvent, signedIn.toJson());
    await page.settleAsync();
    const on = [...page.texts("h3, p"), ...page.texts("button .nol-button-label")];
    page.requests.answer(GitHubNames.signOutEventsMethod, HostSignIn.signedOut().toJson());
    await page.clickAsync("Turn off");

    expect(off).toEqual(["Live updates", "Pull requests and checks refresh as soon as GitHub reports a change, rather than every few minutes. Turning this on"
      + " signs you in to Noldova's events app on GitHub. Where it's installed, the app can read issues, pull requests, Actions, checks and commit statuses, but not code, and it"
      + " can't change anything. Noldova's relay uses your sign-in only to see which repositories you can read, and passes on what changed, by number and commit.", "Turn on"]);
    expect(waiting).toEqual(["Live updates", "WDJB-MJHT", "Copy code", "Open the page again", "Cancel"]);
    expect(on).toEqual(["Live updates", "On as octocat. Repositories where Noldova's events app is installed refresh as soon as GitHub reports a change.",
      "Turn off"]);
    expect([page.clipboard, page.context.callsOf("openLinkAsync")])
      .toEqual([["WDJB-MJHT"], [["https://github.com/login/device", { place: LinkPlace.System }]]]);
    expect(page.requests.methods).toEqual([GitHubNames.readEventsSignInMethod, GitHubNames.readEventsStateMethod, GitHubNames.startEventsSignInMethod, GitHubNames.signOutEventsMethod]);
    expect(page.texts("button .nol-button-label")).toEqual(["Turn on"]);
  });

  it("says that live updates can't take all of the person's repositories, from its first read and from each change", async () => {
    const [over, connected] = [new HostEventsState("github.com", [], true).toJson(), new HostEventsState("github.com", []).toJson()];
    const page = await new Page().openAsync(signedIn, over);
    const notes = [page.texts("p")];
    for (const state of [connected, over, { host: "github.com" }]) {
      page.context.raiseEvent(GitHubNames.eventsChangedEvent, state);
      await page.settleAsync();
      notes.push(page.texts("p"));
    }

    const on = "On as octocat. Repositories where Noldova's events app is installed refresh as soon as GitHub reports a change.";
    const limited = "On as octocat, but GitHub is read every few minutes instead: octocat can read more repositories through Noldova's events app than live updates can take.";
    expect(notes).toEqual([[limited], [on], [limited], [limited]]);
    expect(page.logs.map(t => String(t).split(":")[0])).toEqual([`The GitHub module's ${GitHubNames.eventsChangedEvent} event couldn't be read`]);
  });

  it("keeps a change it heard before its first read was answered, and shows the row when that read fails or answers nothing", async () => {
    const page = new Page();
    page.requests.answer(GitHubNames.readEventsSignInMethod, signedIn.toJson());
    const answer = page.requests.hold(GitHubNames.readEventsStateMethod);
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: page.context }] });
    page.fixture = TestBed.createComponent(GitHubLiveUpdatesComponent);
    page.fixture.detectChanges();
    await Promise.resolve();
    page.context.raiseEvent(GitHubNames.eventsChangedEvent, new HostEventsState("github.com", [], true).toJson());
    answer(new HostEventsState("github.com", []).toJson());
    await page.settleAsync();
    expect(page.texts("p")[0]).toContain("but GitHub is read every few minutes instead");

    TestBed.resetTestingModule();
    const failed = new Page();
    failed.requests.fail(GitHubNames.readEventsStateMethod, new WindowFailure("Not connected."));
    await failed.openAsync(signedIn);
    expect([failed.texts("p")[0]?.startsWith("On as octocat."), failed.logs.length]).toEqual([true, 1]);

    TestBed.resetTestingModule();
    expect((await new Page().openAsync(signedIn, null)).texts("p")[0]?.startsWith("On as octocat.")).toBe(true);
  });

  it("cancels a waiting sign-in, and shows why the last one ended", async () => {
    const page = await new Page().openAsync(HostSignIn.waiting(code));
    page.requests.answer(GitHubNames.cancelEventsSignInMethod, HostSignIn.signedOut(SignInFailure.Expired).toJson());
    await page.clickAsync("Cancel");

    expect(page.texts("[role=alert] .nol-git-github-strong").length).toBe(1);
    expect(page.texts("button .nol-button-label")).toEqual(["Turn on"]);
  });

  it("logs a request the main process fails and says live updates didn't answer, and logs an event it can't read", async () => {
    const page = await new Page().openAsync(HostSignIn.signedOut());
    page.requests.fail(GitHubNames.startEventsSignInMethod, new WindowFailure("Not connected."));
    await page.clickAsync("Turn on");
    page.context.raiseEvent(GitHubNames.eventsSignInChangedEvent, { state: "Lost" });
    await page.settleAsync();

    expect(page.texts("[role=alert] .nol-git-github-strong")).toEqual(["Live updates didn't answer."]);
    expect(page.logs.map(t => String(t).split(":")[0])).toEqual([`The GitHub module's ${GitHubNames.startEventsSignInMethod} request failed`,
      `The GitHub module's ${GitHubNames.eventsSignInChangedEvent} event couldn't be read`]);
  });

  it("shows nothing when the first read fails, and logs it", async () => {
    const page = new Page();
    page.requests.fail(GitHubNames.readEventsSignInMethod, new WindowFailure("Not connected."));
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: page.context }] });
    page.fixture = TestBed.createComponent(GitHubLiveUpdatesComponent);
    await page.settleAsync();

    expect([page.element.querySelector("section"), page.logs.length]).toEqual([null, 1]);
  });

  it("counts down to the code's expiry each second, and asks the person to enter a code the clipboard refused", async () => {
    vi.useFakeTimers({ now: code.expiresAt - 872_000, toFake: ["Date", "setInterval", "clearInterval"] });
    const page = await new Page().openAsync(HostSignIn.waiting(code));
    const writer = TestBed.inject(ClipboardWriter);
    if (writer instanceof ClipboardWriterFixture)
      writer.answer = (): Promise<boolean> => Promise.resolve(false);
    await page.clickAsync("Copy code");
    const first = page.texts("p, [role=timer]");

    vi.advanceTimersByTime(1_000);
    await page.settleAsync();

    expect([first, page.texts("[role=timer]")]).toEqual([["Enter this code at github.com/login/device.", "Waiting for GitHub. The code expires in 14:32."],
      ["Waiting for GitHub. The code expires in 14:31."]]);
  });

  it("opens nothing when turning live updates on answers without a code, and says why", async () => {
    const page = await new Page().openAsync(HostSignIn.signedOut());
    page.requests.answer(GitHubNames.startEventsSignInMethod, HostSignIn.signedOut(SignInFailure.Unreachable).toJson());
    await page.clickAsync("Turn on");

    expect([page.clipboard, page.texts("[role=alert] .nol-git-github-strong").length]).toEqual([[], 1]);
  });

  it("keeps a change it heard while a request was out, also one in the same state", async () => {
    const page = await new Page().openAsync(HostSignIn.signedOut());
    const release = page.requests.hold(GitHubNames.startEventsSignInMethod);
    const other = new DeviceCode("QXRT-PLMN", code.verificationUri, code.expiresAt);
    page.context.answer("openLinkAsync", async () => undefined);
    const clicked = page.clickAsync("Turn on");
    await page.requests.askedAsync(3);
    page.context.raiseEvent(GitHubNames.eventsSignInChangedEvent, HostSignIn.waiting(code).toJson());
    page.context.raiseEvent(GitHubNames.eventsSignInChangedEvent, HostSignIn.waiting(other).toJson());
    release(HostSignIn.waiting(code).toJson());
    await clicked;
    await page.settleAsync();

    expect(page.texts(".nol-git-github-code")).toEqual(["QXRT-PLMN"]);
  });

  it("passes on a failure of a request or a link that isn't the window's", async () => {
    const failures: unknown[] = [];
    const unexpected = new TypeError("Unexpected.");
    for (const fail of [(page: Page): void => page.requests.fail(GitHubNames.readEventsSignInMethod, unexpected), (page: Page): void => page.requests.fail(GitHubNames.readEventsStateMethod, unexpected)]) {
      const page = new Page();
      fail(page);
      const rejected = UnhandledRejections.nextAsync();
      await page.openAsync(signedIn);
      failures.push(await rejected, page.logs.length);
      TestBed.resetTestingModule();
    }
    const opened = await new Page().openAsync(HostSignIn.waiting(code));
    opened.context.answer("openLinkAsync", () => Promise.reject(unexpected));
    const rejected = UnhandledRejections.nextAsync();
    await opened.clickAsync("Open the page again");
    failures.push(await rejected, opened.logs.length);

    expect(failures).toEqual([unexpected, 0, unexpected, 0, unexpected, 0]);
  });

  it("passes on a failure to read an event that isn't the event's shape", async () => {
    const page = await new Page().openAsync(signedIn);
    const payload = { get host(): string {
      throw new RangeError("Unexpected.");
    }, get state(): string {
      throw new RangeError("Unexpected.");
    } };

    for (const event of [GitHubNames.eventsChangedEvent, GitHubNames.eventsSignInChangedEvent])
      expect(() => page.context.raiseEvent(event, payload)).toThrow("Unexpected.");
  });

  it("shows a link that didn't open as a failure and logs it", async () => {
    const page = await new Page().openAsync(HostSignIn.waiting(code));
    page.context.answer("openLinkAsync", () => Promise.reject(new WindowFailure("No browser.")));
    await page.clickAsync("Open the page again");

    expect(page.texts("[role=alert] .nol-git-github-strong").length).toBe(1);
    expect(page.logs.length).toBe(1);
  });
});
