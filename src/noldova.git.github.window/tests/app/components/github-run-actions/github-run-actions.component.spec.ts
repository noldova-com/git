/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import { GitHubNames } from "@noldova/git.github.protocol";
import { CheckState, type HostRunDetail, RunAction, RunActionAnswer, RunActionOutcome, RunActionRequest } from "@noldova/git.hosting.protocol";
import { afterEach, describe, expect, it, vi } from "vitest";

import { KitIcon } from "../../../../../noldova.git.window/tests/fixtures/kit-icon.fixture.ts";
import { ChangedRuns } from "../../../../src/app/services/changed-runs.ts";
import { RunPage } from "../../../fixtures/run-page.fixture.ts";
import { RunSamples } from "../../../fixtures/run-samples.fixture.ts";
import { UnhandledRejections } from "../../../fixtures/unhandled-rejections.fixture.ts";
import { WindowFailure } from "../../../fixtures/window-failure.fixture.ts";

const failed: HostRunDetail = RunSamples.changeable(RunSamples.failedRun());
const running: HostRunDetail = RunSamples.changeable(RunSamples.runningRun());
const again: HostRunDetail = RunSamples.changeable(RunSamples.runningRun(), 2);
const queued: HostRunDetail = RunSamples.changeable(RunSamples.detail(CheckState.Queued, RunSamples.failedRun().jobs));
const cancelled: HostRunDetail = RunSamples.changeable(RunSamples.detail(CheckState.Neutral, [RunSamples.job("1", "Build", CheckState.Neutral, 5, [], true)], null, null, true));

function isBusy(page: RunPage): boolean {
  return page.action.getAttribute("aria-busy") === "true";
}

function readsOf(page: RunPage): number {
  return page.requests.methods.filter(t => t === GitHubNames.readRunDetailMethod).length;
}

function answerOf(outcome: RunActionOutcome, reason: string | null = null): ReturnType<RunActionAnswer["toJson"]> {
  return new RunActionAnswer(outcome, reason).toJson();
}

describe("The buttons that change a run", () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setTime(): void {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"], now: RunSamples.start + 840_000 });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
  }

  it("are missing for an account that may only read the run", async () => {
    const page: RunPage = await new RunPage().openAsync(RunSamples.failedRun());

    expect([page.texts(".buttons button"), page.element.querySelector("button.change")]).toEqual([["open_in_new Open on GitHub"], null]);
  });

  it("offer a re-run once the run has ended, and send nothing before the person's yes", async () => {
    const page: RunPage = await new RunPage().openAsync(failed);
    const label: string | undefined = page.texts("button.change")[0];
    page.action.click();
    await page.settleAsync();
    const labels: string[] = page.menuLabels();
    await page.pressAsync("nol-menu button", "failed jobs");
    const question: string[][] = [page.dialogTexts(".text"), page.dialogTexts(".nol-dialog-actions button")];
    const focused: string = (document.activeElement?.textContent ?? "").trim();
    await page.pressAsync("nol-git-github-run-question button.keep");
    const kept: number = page.dialogTexts(".text").length;
    await page.askRerunAsync("all jobs");
    await page.pressAsync("nol-git-github-run-question .nol-dialog-close");

    expect([label, labels, focused]).toEqual(["replay Re-run keyboard_arrow_down", ["Re-run failed jobs", "Re-run all jobs", "Re-run Windows x64"], "Cancel"]);
    expect(question).toEqual([["GitHub runs Windows x64 again, and the jobs that depend on it, on the same commit, 1a23b65.",
      "If one of them publishes or deploys something, it does so again."], ["Cancel", "Re-run"]]);
    expect([kept, page.dialogTexts(".text"), page.changes, isBusy(page)]).toEqual([0, [], [], false]);
    KitIcon.expectSize(page.element, "button.change .more");
  });

  it("send a re-run once, stay busy until a read shows the new attempt, and tell the checks", async () => {
    setTime();
    const page: RunPage = await new RunPage().openAsync(failed);
    const release = page.requests.hold(GitHubNames.changeRunMethod);
    page.requests.answer(GitHubNames.readRunDetailMethod, queued.toJson(), again.toJson());
    page.requests.always(GitHubNames.readRunDetailMethod, again.toJson());
    await page.askRerunAsync("Windows x64");
    document.querySelector<HTMLElement>("nol-git-github-run-question button.send")?.click();
    page.fixture?.detectChanges();
    const states: [boolean, string, number][] = [[isBusy(page), page.texts(".state").join(), readsOf(page)]];
    page.action.click();
    page.fixture?.detectChanges();
    const menus: number = page.menuLabels().length;
    release(answerOf(RunActionOutcome.Accepted));
    await page.settleAsync();
    states.push([isBusy(page), page.texts(".state").join(), readsOf(page)]);
    const early = ChangedRuns.lastIn(page.context)();
    await page.passAsync(3_000);
    states.push([isBusy(page), page.texts(".state").join(), readsOf(page)]);

    expect(states).toEqual([[true, "cancel Failed", 1], [true, "radio_button_unchecked Queued", 2], [false, "Running", 3]]);
    expect([menus, page.changes]).toEqual([0, [new RunActionRequest(RunSamples.reference, 1, RunAction.RerunJob, "3").toJson()]]);
    expect([early, ChangedRuns.lastIn(page.context)()?.id, page.texts("button.change"), page.texts(".change-notice")]).toEqual([null, "7", ["stop_circle Cancel run"], []]);
  });

  it("ask before they cancel a run that goes, and stay busy until it has ended", async () => {
    setTime();
    const page: RunPage = await new RunPage().openAsync(running, running, running, cancelled);
    page.requests.answer(GitHubNames.changeRunMethod, answerOf(RunActionOutcome.Accepted));
    page.action.focus();
    await page.pressAsync("button.change");
    const asked: string[][] = [page.menuLabels(), page.dialogTexts(".nol-dialog-title"), page.dialogTexts(".nol-dialog-actions button")];
    const before: number = page.changes.length;
    await page.pressAsync("nol-git-github-run-question button.send");
    await page.passAsync(3_000);
    const waiting: boolean = isBusy(page);
    await page.passAsync(20_000);

    expect([asked, before]).toEqual([[[], ["Cancel this run?"], ["Keep running", "Cancel run"]], 0]);
    expect(page.changes).toEqual([new RunActionRequest(RunSamples.reference, 1, RunAction.Cancel).toJson()]);
    expect([waiting, isBusy(page), page.texts(".state"), page.texts("button.change")]).toEqual([true, false, ["block Cancelled"], ["replay Re-run keyboard_arrow_down"]]);
    expect(document.activeElement).toBe(page.action);
  });

  it.each([
    [RunActionOutcome.Refused, "This workflow is already running", "error GitHub refused this: This workflow is already running", "alert"],
    [RunActionOutcome.Refused, "<b>No</b>", "error GitHub refused this: <b>No</b>", "alert"],
    [RunActionOutcome.Refused, null, "error GitHub refused this and gave no reason.", "alert"],
    [RunActionOutcome.Changed, null, "info Nothing was sent, because the run had changed on GitHub. This page shows it as it is now.", "status"],
    [null, null, "error Nothing was sent. GitHub no longer shows this run to your account.", "alert"]
  ])("say what came of it when nothing changed, %s with %s, and read the run again", async (outcome, reason, text, role) => {
    const page: RunPage = await new RunPage().openAsync(failed, failed);
    page.requests.answer(GitHubNames.changeRunMethod, Object.isNull(outcome) ? null : answerOf(outcome, reason));
    await page.askRerunAsync("all jobs");
    await page.pressAsync("nol-git-github-run-question button.send");
    const notice: Element | null = page.element.querySelector(".change-notice");
    const shown: [string | undefined, string | null | undefined] = [page.texts(".change-notice .material-symbols-rounded, .change-notice .notice-text").slice(0, 2).join(" "),
      notice?.getAttribute("role")];
    await page.pressAsync(".change-notice .dismiss");

    expect([shown, isBusy(page), readsOf(page), page.texts(".change-notice")]).toEqual([[text, role], false, 2, []]);
  });

  it("stay busy after no answer, and take the notice back once a read shows the new attempt", async () => {
    setTime();
    const page: RunPage = await new RunPage().openAsync(failed, failed, again);
    page.requests.answer(GitHubNames.changeRunMethod, answerOf(RunActionOutcome.Unanswered));
    await page.askRerunAsync("failed jobs");
    await page.pressAsync("nol-git-github-run-question button.send");
    const waiting: [boolean, string[]] = [isBusy(page), page.texts(".change-notice .notice-text")];
    await page.passAsync(3_000);

    expect(waiting).toEqual([true, ["GitHub didn't answer, so this may not have arrived. This page shows the run as GitHub has it."]]);
    expect([isBusy(page), page.texts(".change-notice"), page.texts(".state")]).toEqual([false, [], ["Running"]]);
  });

  it("come back after a minute without a new attempt, still saying that GitHub didn't answer, and the reading ends", async () => {
    setTime();
    const page: RunPage = new RunPage();
    page.requests.always(GitHubNames.readRunDetailMethod, failed.toJson());
    page.requests.fail(GitHubNames.changeRunMethod, new WindowFailure("No connection."));
    await page.openAsync();
    await page.askRerunAsync("failed jobs");
    await page.pressAsync("nol-git-github-run-question button.send");
    await page.passAsync(3_000);
    await page.passAsync(20_000);
    await page.passAsync(20_000);
    const waiting: boolean = isBusy(page);
    await page.passAsync(20_000);
    const reads: number = readsOf(page);
    await page.passAsync(120_000);

    expect([waiting, isBusy(page), page.texts(".change-notice").length, page.changes.length, readsOf(page) - reads]).toEqual([true, false, 1, 1, 0]);
    expect(page.logs).toEqual([expect.stringContaining("git-github.changeRun")]);
  });

  it("come back when a read no longer finds the run, and the page says so", async () => {
    const page: RunPage = await new RunPage().openAsync(failed, null);
    page.requests.answer(GitHubNames.changeRunMethod, answerOf(RunActionOutcome.Accepted));
    await page.askRerunAsync("all jobs");
    await page.pressAsync("nol-git-github-run-question button.send");

    expect([readsOf(page), isBusy(page), page.texts(".state"), page.changes.length]).toEqual([2, false, ["cancel Failed"], 1]);
    expect(page.texts(".change-notice .notice-text")).toEqual(["GitHub no longer shows this run to your account. This page shows it as it was last read."]);
  });

  it("never go back to a running run when a read that began before the cancel answers last", async () => {
    setTime();
    const page: RunPage = await new RunPage().openAsync(running);
    const release = page.requests.hold(GitHubNames.readRunDetailMethod);
    page.requests.answer(GitHubNames.readRunDetailMethod, cancelled.toJson());
    page.requests.answer(GitHubNames.changeRunMethod, answerOf(RunActionOutcome.Accepted));
    await page.pressAsync("button.change");
    await vi.advanceTimersByTimeAsync(20_000);
    const before: number = readsOf(page);
    document.querySelector<HTMLElement>("nol-git-github-run-question button.send")?.click();
    await vi.advanceTimersByTimeAsync(0);
    page.fixture?.detectChanges();
    const ended: string[] = page.texts(".state");
    release(running.toJson());
    await page.settleAsync();

    expect([before, readsOf(page), ended, page.texts(".state"), isBusy(page)]).toEqual([2, 3, ["block Cancelled"], ["block Cancelled"], false]);
  });

  it("never go back to an earlier attempt that a late read still shows", async () => {
    setTime();
    const page: RunPage = await new RunPage().openAsync(again, failed);
    await page.passAsync(20_000);

    expect([readsOf(page), page.texts(".state")]).toEqual([2, ["Running"]]);
  });

  it("close their question with the page", async () => {
    const page: RunPage = await new RunPage().openAsync(running);
    await page.pressAsync("button.change");
    const open: number = page.dialogTexts(".text").length;
    page.signIn();
    await page.settleAsync();

    expect([open, page.dialogTexts(".text"), page.changes]).toEqual([1, [], []]);
  });

  async function leaveAsync(page: RunPage): Promise<number> {
    page.requests.always(GitHubNames.readRunDetailMethod, running.toJson());
    await page.openAsync();
    await page.pressAsync("button.change");
    document.querySelector<HTMLElement>("nol-git-github-run-question button.send")?.click();
    page.fixture?.detectChanges();
    page.signIn();
    page.fixture?.detectChanges();
    page.signIn("monalisa");
    await vi.waitFor(() => {
      page.fixture?.detectChanges();
      expect(isBusy(page)).toBe(false);
    });
    return readsOf(page);
  }

  it("leave a page alone that was read anew before the answer came", async () => {
    const page: RunPage = new RunPage();
    const release = page.requests.hold(GitHubNames.changeRunMethod);
    const reads: number = await leaveAsync(page);
    release(answerOf(RunActionOutcome.Refused));
    await page.settleAsync();

    expect([page.changes.length, page.texts(".change-notice"), isBusy(page), readsOf(page) - reads]).toEqual([1, [], false, 0]);
  });

  it("don't hide an error that comes after the page was read anew", async () => {
    const page: RunPage = new RunPage();
    const reject = page.requests.holdFailure(GitHubNames.changeRunMethod);
    await leaveAsync(page);
    const caught = UnhandledRejections.nextAsync();
    reject(new Error("A late fault."));

    expect([String(await caught), page.texts(".change-notice"), isBusy(page)]).toEqual(["Error: A late fault.", [], false]);
  });

  it("don't hide any other error, and can be used again after it", async () => {
    const page: RunPage = await new RunPage().openAsync(running);
    page.requests.fail(GitHubNames.changeRunMethod, new Error("A fault."));
    await page.pressAsync("button.change");
    const caught = UnhandledRejections.nextAsync();
    await page.pressAsync("nol-git-github-run-question button.send");

    expect([String(await caught), isBusy(page), page.texts(".change-notice")]).toEqual(["Error: A fault.", false, []]);
  });
});
