/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { signal, type WritableSignal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { CheckState, HostAccount, HostAccountEntry, HostAccountList, type HostRunDetail, HostSignIn, HostStepLog, StepLogOutcome } from "@noldova/git.hosting.protocol";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GitHubRunComponent } from "../../../../src/app/components/github-run/github-run.component.ts";
import { GitHubAccountList } from "../../../../src/app/services/github-account-list.ts";
import { RunPages } from "../../../../src/app/services/run-pages.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";
import { RunSamples } from "../../../fixtures/run-samples.fixture.ts";
import { UnhandledRejections } from "../../../fixtures/unhandled-rejections.fixture.ts";
import { WindowFailure } from "../../../fixtures/window-failure.fixture.ts";

class RunPage {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly requests: RequestAnswers = new RequestAnswers(this.context);
  public readonly shown: WritableSignal<boolean> = signal<boolean>(true);
  public fixture: ComponentFixture<GitHubRunComponent> | null = null;

  public constructor() {
    this.context.answer("openLinkAsync", async () => undefined);
    this.context.answer("openDocument", () => undefined);
    this.context.answer("runCommandAsync", async () => null);
    this.requests.setAside(GitHubNames.readStepLogMethod, new HostStepLog(StepLogOutcome.Read, "one\ntwo").toJson());
    this.signIn("monalisa");
  }

  public get element(): HTMLElement {
    const element: unknown = this.fixture?.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The page isn't open.");
    return element;
  }

  public get links(): readonly unknown[] {
    return this.context.callsOf("openLinkAsync").map(t => t[0]);
  }

  public get logs(): readonly unknown[] {
    return this.context.callsOf("log").map(t => t[0]);
  }

  public get logReads(): number {
    return this.context.callsOf("requestAsync").filter(t => t[0] === GitHubNames.readStepLogMethod).length;
  }

  public signIn(...logins: string[]): void {
    GitHubAccountList.show(this.context, new HostAccountList(logins.length === 0 ? [new HostAccountEntry(1, HostSignIn.signedOut())]
      : logins.map((t, index) => new HostAccountEntry(index + 1, HostSignIn.signedIn(new HostAccount(t, null, null, ["repo"]))))));
  }

  public create(instance: string = RunSamples.instance): void {
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: this.context }, { provide: WindowPartTokens.shown, useValue: this.shown }] });
    this.fixture = TestBed.createComponent(GitHubRunComponent);
    this.fixture.componentRef.setInput("instance", instance);
    this.fixture.autoDetectChanges();
  }

  public async openAsync(...answers: (HostRunDetail | null)[]): Promise<this> {
    this.requests.answer(GitHubNames.readRunDetailMethod, ...answers.map(t => t?.toJson() ?? null));
    this.create();
    await this.settleAsync();
    return this;
  }

  public async settleAsync(): Promise<void> {
    await this.fixture?.whenStable();
    this.fixture?.detectChanges();
    await this.fixture?.whenStable();
  }

  public async passAsync(milliseconds: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(milliseconds);
    await this.settleAsync();
  }

  public texts(selector: string): string[] {
    return [...this.element.querySelectorAll(selector)].map(t => RunPage.wordsOf(t));
  }

  public async clickAsync(selector: string, label: string): Promise<void> {
    const found: HTMLElement | undefined = [...this.element.querySelectorAll<HTMLElement>(selector)].find(t => (t.textContent ?? "").includes(label));
    if (Object.isUndefined(found))
      throw new Error(`Nothing at ${selector} reads ${label}.`);
    found.click();
    await this.settleAsync();
  }

  private static wordsOf(node: Node): string {
    const words: string[] = [];
    const walker: TreeWalker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); !Object.isNull(text); text = walker.nextNode())
      words.push((text.textContent ?? "").trim());
    return words.filter(t => t.length > 0).join(" ");
  }
}

describe("GitHubRunComponent", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setTime(minutes: number): void {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"], now: RunSamples.start + minutes * 60_000 });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
  }

  it("shows a failed run with its first failed job and that job's failed step open", async () => {
    setTime(14);
    const page: RunPage = await new RunPage().openAsync(RunSamples.failedRun());

    expect([page.requests.methods, page.requests.payloads]).toEqual([[GitHubNames.readRunDetailMethod], [RunSamples.reference.toJson()]]);
    expect([page.texts(".state"), page.texts(".run-number"), page.texts(".title"), page.texts(".meta > *")]).toEqual([["cancel Failed"], ["#128"], ["Greet by name"],
      ["Build and test", "Pull request #42", "feature/greeting", "1a23b65", "started 14 minutes ago by monalisa", "took 9m 12s"]]);
    expect(page.texts(".job")).toEqual(["check_circle Build Passed 2m 40s", "check_circle Linux x64 Passed 3m 2s", "cancel Windows x64 Failed 4m 18s",
      "check_circle macOS arm64 Passed 5m 51s", "block End-to-end test Skipped"]);
    expect([page.texts("[aria-current=true] .name"), page.texts(".steps .caption")]).toEqual([["Windows x64"], ["cancel Windows x64 4m 18s"]]);
    expect(page.texts(".step")).toEqual(["chevron_right check_circle Set up job Passed 2s", "chevron_right check_circle Check out the revision Passed 6s",
      "chevron_right check_circle Install the packages Passed 1m 4s", "keyboard_arrow_down cancel Test Failed 2m 58s", "block Upload the coverage Skipped",
      "chevron_right check_circle Complete job Passed 0s"]);
    expect([page.texts("nol-git-github-run-log .text"), page.logReads]).toEqual([["one", "two"], 1]);
  });

  it("shows the job whose check was clicked, also when another one is clicked while the page is open, and not a job of another run", async () => {
    const page: RunPage = new RunPage();
    RunPages.open(page.context, `${RunSamples.page}/job/2`, null, "Linux x64");
    await page.openAsync(RunSamples.failedRun(), RunSamples.failedRun());
    const chosen: string[][] = [page.texts("[aria-current=true] .name")];
    RunPages.open(page.context, `${RunSamples.page}/job/1`, null, "Build");
    await page.settleAsync();
    chosen.push(page.texts("[aria-current=true] .name"));
    RunPages.open(page.context, "https://github.com/octocat/hello-world/actions/runs/8/job/4", null, "macOS arm64");
    await page.settleAsync();
    chosen.push(page.texts("[aria-current=true] .name"));

    expect(chosen).toEqual([["Linux x64"], ["Build"], ["Build"]]);
  });

  it("reads an ended run again when one of its checks is clicked, and follows the attempt that runs now", async () => {
    setTime(6);
    const again: HostRunDetail = RunSamples.detail(CheckState.Running, [RunSamples.job("1", "Build", CheckState.Succeeded, 160), RunSamples.job("6", "Windows x64", CheckState.Running)]);
    const page: RunPage = await new RunPage().openAsync(RunSamples.failedRun(), again, again, again);
    RunPages.open(page.context, `${RunSamples.page}/job/6`, null, "Windows x64");
    await page.settleAsync();
    const shown: string[][] = [page.texts(".state"), page.texts("[aria-current=true] .name"), page.texts(".job .name")];
    RunPages.open(page.context, `${RunSamples.page}/job/1`, null, "Build");
    await page.settleAsync();
    const reads: number[] = [page.requests.methods.length];
    RunPages.open(page.context, `${RunSamples.page}/job/9`, null, "Lint");
    await page.settleAsync();
    reads.push(page.requests.methods.length);
    await page.passAsync(20_000);
    reads.push(page.requests.methods.length);

    expect([shown, reads]).toEqual([[["Running"], ["Windows x64"], ["Build", "Windows x64"]], [2, 3, 4]]);
  });

  it("asks again for a run GitHub didn't show or answer when one of its checks is clicked, and once while it is being read", async () => {
    const page: RunPage = await new RunPage().openAsync(null);
    const release = page.requests.hold(GitHubNames.readRunDetailMethod);
    RunPages.open(page.context, `${RunSamples.page}/job/1`, null, "Build");
    page.fixture?.detectChanges();
    const reading: string[] = page.texts(".notice-text");
    RunPages.open(page.context, `${RunSamples.page}/job/2`, null, "Linux x64");
    page.fixture?.detectChanges();
    release(RunSamples.failedRun().toJson());
    await page.settleAsync();

    expect([reading, page.texts("[aria-current=true] .name"), page.requests.methods.length]).toEqual([["Reading the run…"], ["Linux x64"], 2]);
  });

  it("shows another job on a click, and opens and closes its steps", async () => {
    const page: RunPage = await new RunPage().openAsync(RunSamples.failedRun());
    await page.clickAsync("button.step", "Test");
    const closed: number = page.element.querySelectorAll("nol-git-github-run-log").length;
    await page.clickAsync("button.job", "Build");
    const before: number = page.element.querySelectorAll("[aria-expanded=true]").length;
    await page.clickAsync("button.step", "Set up job");

    expect([closed, before, page.texts("[aria-expanded=true] .name"), page.element.querySelectorAll("nol-git-github-run-log").length]).toEqual([0, 0, ["Set up job"], 1]);
  });

  it("opens the run, its pull request and a step's log on GitHub, and logs a page that doesn't open", async () => {
    const page: RunPage = new RunPage();
    page.requests.setAside(GitHubNames.readStepLogMethod, new HostStepLog(StepLogOutcome.TooLarge).toJson());
    await page.openAsync(RunSamples.failedRun());
    await page.clickAsync("button.open", "Open on GitHub");
    await page.clickAsync("button.link", "Pull request #42");
    page.context.answer("openLinkAsync", async () => {
      throw new WindowFailure("No browser.");
    });
    await page.clickAsync("nol-git-github-run-log button", "Open on GitHub");

    expect(page.links).toEqual([RunSamples.page, "https://github.com/octocat/hello-world/pull/42", `${RunSamples.page}/job/3`]);
    expect(page.logs).toEqual([`The GitHub module couldn't open ${RunSamples.page}/job/3: WindowFailure: No browser.`]);
  });

  it("opens the run's page for the log of a job without a page of its own", async () => {
    const page: RunPage = new RunPage();
    page.requests.setAside(GitHubNames.readStepLogMethod, new HostStepLog(StepLogOutcome.Elsewhere).toJson());
    const job = RunSamples.job("3", "Windows x64", CheckState.Failed, 5, [RunSamples.step(1, "Test", CheckState.Failed, 5)], false, null);
    await page.openAsync(RunSamples.detail(CheckState.Failed, [job]));
    await page.clickAsync("nol-git-github-run-log button", "Open on GitHub");

    expect(page.links).toEqual([RunSamples.page]);
  });

  it("follows a running run, counts its time, and reads it once more when it ended with a job that still runs", async () => {
    setTime(6);
    const running: HostRunDetail = RunSamples.runningRun();
    const ended: HostRunDetail = RunSamples.detail(CheckState.Failed, running.jobs);
    const page: RunPage = await new RunPage().openAsync(running, ended, RunSamples.failedRun());
    const first: string[][] = [page.texts(".state"), page.texts(".meta .muted"), page.texts("[aria-current=true] .name")];
    await page.clickAsync("button.step", "Test");
    const note: string[] = page.texts("p.note");
    const reads: number[] = [page.logReads];
    await page.passAsync(3_000);
    const later: string[] = page.texts(".meta .muted");
    await page.passAsync(17_000);
    reads.push(page.requests.methods.length);
    await page.passAsync(20_000);
    reads.push(page.requests.methods.length);
    await page.passAsync(120_000);
    reads.push(page.requests.methods.length);

    expect(first).toEqual([["Running"], ["1a23b65", "started 6 minutes ago by monalisa", "6m 0s so far"], ["Windows x64"]]);
    expect([note, later.at(-1), reads, page.texts(".state")]).toEqual([["GitHub gives a step's log once the step has ended."], "6m 3s so far", [0, 2, 3, 3], ["cancel Failed"]]);
  });

  it("reads an ended run no more than once again, whatever its jobs say", async () => {
    setTime(6);
    const ended: HostRunDetail = RunSamples.detail(CheckState.Failed, RunSamples.runningRun().jobs);
    const page: RunPage = await new RunPage().openAsync(ended, ended);
    await page.passAsync(20_000);
    await page.passAsync(120_000);

    expect(page.requests.methods.length).toBe(2);
  });

  it("keeps the run it shows when a later read fails or finds nothing", async () => {
    setTime(6);
    const page: RunPage = new RunPage();
    page.requests.answer(GitHubNames.readRunDetailMethod, RunSamples.runningRun().toJson());
    page.requests.fail(GitHubNames.readRunDetailMethod, new WindowFailure("No connection."));
    await page.openAsync(null);
    await page.passAsync(20_000);
    const kept: string[] = page.texts(".title");
    await page.passAsync(20_000);
    await page.passAsync(120_000);

    expect([kept, page.texts(".title"), page.texts("[role=alert]"), page.requests.methods.length]).toEqual([["Greet by name"], ["Greet by name"], [], 3]);
  });

  it("says that GitHub didn't answer, and reads the run again on request", async () => {
    const page: RunPage = new RunPage();
    page.requests.fail(GitHubNames.readRunDetailMethod, new WindowFailure("No connection."));
    await page.openAsync(RunSamples.failedRun());
    const alert: string[] = page.texts("[role=alert]");
    await page.clickAsync("[role=alert] button", "Try again");

    expect([alert, page.texts("[role=alert]"), page.texts(".title")]).toEqual([["error GitHub didn't answer. Try again"], [], ["Greet by name"]]);
    expect(page.logs).toEqual([`The GitHub module's ${GitHubNames.readRunDetailMethod} request failed: WindowFailure: No connection.`]);
  });

  it("says that GitHub doesn't show the run, to whom when one account is signed in, and opens it on GitHub", async () => {
    const page: RunPage = await new RunPage().openAsync(null, null);
    const one: string[] = page.texts(".notice-text");
    page.signIn("monalisa", "hubot");
    await page.settleAsync();
    const two: string[] = page.texts(".notice-text");
    GitHubAccountList.show(page.context, null);
    await page.settleAsync();
    await page.clickAsync(".notice button", "Open on GitHub");

    expect(page.requests.methods.length).toBe(2);
    expect([one, two, page.texts(".notice-text"), page.links]).toEqual([["GitHub doesn't show this run to monalisa. It may be deleted, or private."],
      ["GitHub doesn't show this run to your account. It may be deleted, or private."], ["GitHub doesn't show this run to your account. It may be deleted, or private."], [RunSamples.page]]);
  });

  it("asks again for a run GitHub doesn't show once another account of its server is signed in, and not for one that still waits", async () => {
    const page: RunPage = await new RunPage().openAsync(null, RunSamples.failedRun());
    const monalisa: HostAccountEntry = new HostAccountEntry(1, HostSignIn.signedIn(new HostAccount("monalisa", null, null, ["repo"])));
    GitHubAccountList.show(page.context, new HostAccountList([monalisa, new HostAccountEntry(2, HostSignIn.signedOut()),
      new HostAccountEntry(3, HostSignIn.signedIn(new HostAccount("hubot", null, null, ["repo"])), "ghe.example.com")]));
    await page.settleAsync();
    const before: unknown[] = [page.requests.methods.length, page.texts(".notice-text")];
    page.signIn("monalisa", "hubot");
    await page.settleAsync();

    expect([before, page.requests.methods.length, page.texts(".title")]).toEqual([[1, ["GitHub doesn't show this run to monalisa. It may be deleted, or private."]], 2,
      ["Greet by name"]]);
  });

  it("asks a signed-out person to sign in, and reads the run once they have", async () => {
    const page: RunPage = new RunPage();
    page.signIn();
    await page.openAsync(RunSamples.failedRun());
    const out: string[] = page.texts(".notice-text");
    const reads: number = page.requests.methods.length;
    await page.clickAsync(".notice button", "Sign in");
    page.signIn("monalisa");
    await page.settleAsync();

    expect([out, reads, page.context.callsOf("runCommandAsync"), page.texts(".title")]).toEqual([["You're signed out of GitHub, so this run can't be read."], 0,
      [["desktop.openSettings", { page: "git.accounts" }]], ["Greet by name"]]);
  });

  it("says that the run is being read, and leaves a page that closed alone when it answers or fails", async () => {
    const page: RunPage = new RunPage();
    const release = page.requests.hold(GitHubNames.readRunDetailMethod);
    page.create();
    page.fixture?.detectChanges();
    const reading: string[] = page.texts("[role=status]");
    page.fixture?.destroy();
    release(RunSamples.failedRun().toJson());
    TestBed.resetTestingModule();
    const refuse = page.requests.holdFailure(GitHubNames.readRunDetailMethod);
    page.create();
    page.fixture?.detectChanges();
    page.fixture?.destroy();
    refuse(new WindowFailure("Too late."));
    await vi.waitFor(() => expect(page.logs.length).toBe(1));

    expect([reading, page.requests.methods.length]).toEqual([["Reading the run…"], 2]);
  });

  it("says that a tab names no run", async () => {
    const page: RunPage = new RunPage();
    page.create("github.com/octocat/hello-world/first");
    await page.settleAsync();

    expect([page.texts(".notice-text"), page.requests.methods]).toEqual([["This tab names no run."], []]);
  });

  it("names a cancelled run and its cancelled parts, and a run with no jobs yet", async () => {
    const step = RunSamples.step(1, "Test", CheckState.Neutral, 4, true);
    const cancelled: RunPage = await new RunPage().openAsync(
      RunSamples.detail(CheckState.Neutral, [RunSamples.job("1", "Build", CheckState.Neutral, 5, [step], true)], null, null, true));
    const first: string[][] = [cancelled.texts(".state"), cancelled.texts(".job"), cancelled.texts("button.step")];
    cancelled.fixture?.destroy();
    TestBed.resetTestingModule();
    setTime(0);
    const queued: RunPage = await new RunPage().openAsync(RunSamples.detail(CheckState.Queued, []));

    expect(first).toEqual([["block Cancelled"], ["block Build Cancelled 5s"], ["chevron_right block Test Cancelled 4s"]]);
    expect([queued.texts(".state"), queued.texts(".job"), queued.texts(".steps"), queued.texts(".meta .muted")]).toEqual([["radio_button_unchecked Queued"], [], [],
      ["1a23b65", "started just now", "0s so far"]]);
  });

  it("doesn't hide any other error", async () => {
    const page: RunPage = new RunPage();
    const unread = UnhandledRejections.nextAsync();
    page.requests.fail(GitHubNames.readRunDetailMethod, new Error("A fault."));
    page.create();
    const first: string = String(await unread);
    TestBed.resetTestingModule();
    await page.openAsync(RunSamples.failedRun());
    page.context.answer("openLinkAsync", async () => {
      throw new Error("Another fault.");
    });
    const unopened = UnhandledRejections.nextAsync();
    await page.clickAsync("button.open", "Open on GitHub");

    expect([first, String(await unopened), page.logs]).toEqual(["Error: A fault.", "Error: Another fault.", []]);
  });
});
