/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type {} from "@vitest/browser-playwright";
import { Component, input, type InputSignal, signal } from "@angular/core";
import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostAccount, HostAccountEntry, HostAccountList, type HostRunDetail, HostSignIn, HostStepLog, RunActionAnswer, RunActionOutcome, StepLogOutcome } from "@noldova/git.hosting.protocol";
import { DefaultTheme, ThemeMode } from "@noldova/ui.components.angular";
import { AppearanceFixture } from "@noldova/ui.components.angular/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { KitIcon } from "../../../../../noldova.git.window/tests/fixtures/kit-icon.fixture.ts";
import { GitHubRunComponent } from "../../../../src/app/components/github-run/github-run.component.ts";
import { GitHubAccountList } from "../../../../src/app/services/github-account-list.ts";
import { RealMouse } from "../../../fixtures/real-mouse.fixture.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";
import { RunSamples } from "../../../fixtures/run-samples.fixture.ts";
import { WindowFailure } from "../../../fixtures/window-failure.fixture.ts";

@Component({
  selector: "nol-git-github-run-tab",
  imports: [GitHubRunComponent],
  template: "<div class=\"tab\" [style.width.rem]=\"width()\" [style.height.rem]=\"height()\"><nol-git-github-run [instance]=\"instance\" /></div>",
  styles: [
    ".tab { background: var(--nol-panel); color: var(--nol-text); font-family: var(--nol-font-sans); font-size: var(--nol-text-panel);"
    + " line-height: var(--nol-line-panel); }"
  ]
})
class TabComponent {
  protected readonly instance: string = RunSamples.instance;

  public readonly width: InputSignal<number> = input<number>(60);
  public readonly height: InputSignal<number> = input<number>(40);
}

const screenshots: string = "../../../../../../_build/github-window/screenshots";
const testLog: HostStepLog = new HostStepLog(StepLogOutcome.Read, ["Run npm test", "", "✓ greeting.test.ts (14 tests) 210ms", "✗ greeting-form.test.ts > greets by name",
  "  AssertionError: expected 'Hello, ' to equal 'Hello, Mona'", "    at greeting-form.test.ts:41:23", "", "Process completed with exit code 1."].join("\n"), [8]);
const longLog: HostStepLog = new HostStepLog(StepLogOutcome.End, [...Array.from({ length: 20_000 }, (_, index) => `✓ sample-${index}.test.ts (3 tests) 12ms`),
  "Process completed with exit code 1."].join("\n"), [20_001]);

async function openAsync(mode: ThemeMode, detail: HostRunDetail | null, log: HostStepLog = testLog, width: number = 60,
  prepare: (context: FakeWindowPartContext, requests: RequestAnswers) => void = () => undefined): Promise<ComponentFixture<TabComponent>> {
  AppearanceFixture.apply(DefaultTheme.theme, mode);
  vi.spyOn(Date, "now").mockReturnValue(RunSamples.start + 840_000);
  const context: FakeWindowPartContext = new FakeWindowPartContext();
  const requests: RequestAnswers = new RequestAnswers(context);
  requests.setAside(GitHubNames.readStepLogMethod, log.toJson());
  GitHubAccountList.show(context, new HostAccountList([new HostAccountEntry(1, HostSignIn.signedIn(new HostAccount("monalisa", null, null, ["repo"])))]));
  prepare(context, requests);
  requests.answer(GitHubNames.readRunDetailMethod, detail?.toJson() ?? null);
  TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }, { provide: WindowPartTokens.shown, useValue: signal(true) }] });
  const fixture: ComponentFixture<TabComponent> = TestBed.createComponent(TabComponent);
  fixture.componentRef.setInput("width", width);
  fixture.autoDetectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  return fixture;
}

function all(fixture: ComponentFixture<TabComponent>, selector: string): HTMLElement[] {
  return [...fixture.nativeElement.querySelectorAll(selector)].filter((t: unknown) => t instanceof HTMLElement);
}

function find(fixture: ComponentFixture<TabComponent>, selector: string): HTMLElement {
  const [found] = all(fixture, selector);
  if (Object.isUndefined(found))
    throw new Error(`Nothing matches ${selector}.`);
  return found;
}

function resolve(color: string): string {
  const probe: HTMLElement = document.createElement("span");
  probe.style.color = color;
  document.body.append(probe);
  const resolved: string = getComputedStyle(probe).color;
  probe.remove();
  return resolved;
}

function expectGaps(rows: readonly HTMLElement[]): void {
  for (const [index, row] of rows.entries()) {
    const next: HTMLElement | undefined = rows[index + 1];
    AppearanceFixture.expectPixels(row.getBoundingClientRect().height, AppearanceFixture.toPixels(1.5));
    if (!Object.isUndefined(next))
      AppearanceFixture.expectPixels(next.getBoundingClientRect().top - row.getBoundingClientRect().bottom, AppearanceFixture.toPixels(0.125));
  }
}

describe("GitHubRunComponent in the kit's look", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    AppearanceFixture.reset();
  });

  it.each(AppearanceFixture.modes)("draws a failed run in rows of 1.5rem without lines, the code font only for the commit and the log, in %s mode", async mode => {
    const fixture = await openAsync(mode, RunSamples.failedRun());
    const steps: HTMLElement[] = all(fixture, ".step");

    expectGaps(all(fixture, ".job"));
    expectGaps(steps.slice(0, 4));
    expect(all(fixture, ".head, .body, .jobs, .steps, .row, .log, .line").filter(t => getComputedStyle(t).borderTopWidth !== "0px")).toEqual([]);
    expect([find(fixture, ".run-number"), find(fixture, ".branch")].map(t => getComputedStyle(t).fontFamily === getComputedStyle(find(fixture, ".title")).fontFamily)).toEqual([true, true]);
    expect(getComputedStyle(find(fixture, ".commit")).fontFamily).toBe(getComputedStyle(find(fixture, ".line")).fontFamily);
    expect([getComputedStyle(find(fixture, ".state .failed")).color, getComputedStyle(find(fixture, ".job .ok")).color, getComputedStyle(find(fixture, ".error .text")).color])
      .toEqual([resolve("var(--nol-status-failed)"), resolve("var(--nol-status-ok)"), resolve("var(--nol-error)")]);
    expect(find(fixture, ".steps").getBoundingClientRect().left).toBeGreaterThan(find(fixture, ".jobs").getBoundingClientRect().right);
    await page.elementLocator(find(fixture, ".tab")).screenshot({ path: `${screenshots}/run-failed-${mode}.png` });
    await KitIcon.expectNeutralAsync(find(fixture, ".tab"), ".step .fold");
    KitIcon.expectSize(find(fixture, ".tab"), ".mark");
  });

  it.each(AppearanceFixture.modes)("draws a running run with no background behind it, in %s mode", async mode => {
    const fixture = await openAsync(mode, RunSamples.runningRun());
    find(fixture, ".steps button.step:has(.running)").click();
    await fixture.whenStable();

    expect([all(fixture, ".state nol-spinner").length, find(fixture, "p.note").textContent]).toEqual([1, "GitHub gives a step's log once the step has ended."]);
    expect(getComputedStyle(find(fixture, ".state .running")).color).toBe(resolve("var(--nol-warning)"));
    expect(getComputedStyle(find(fixture, "nol-git-github-run")).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await page.elementLocator(find(fixture, ".tab")).screenshot({ path: `${screenshots}/run-running-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("draws the choices of a re-run under its button and the question before it, in %s mode", async mode => {
    const fixture = await openAsync(mode, RunSamples.changeable(RunSamples.failedRun()), testLog, 80);
    fixture.componentRef.setInput("height", 50);
    const button: HTMLElement = find(fixture, "button.change");
    const open: DOMRect = find(fixture, "button.open").getBoundingClientRect();
    AppearanceFixture.expectPixels(button.getBoundingClientRect().height, open.height);
    AppearanceFixture.expectPixels(button.getBoundingClientRect().top, open.top);
    AppearanceFixture.expectPixels(open.left - button.getBoundingClientRect().right, AppearanceFixture.toPixels(0.5));
    button.click();
    await fixture.whenStable();
    const menu: DOMRect | undefined = document.querySelector("nol-menu")?.getBoundingClientRect();
    AppearanceFixture.expectPixels(menu?.right ?? 0, button.getBoundingClientRect().right);
    await page.screenshot({ path: `${screenshots}/run-rerun-${mode}.png` });
    document.querySelector<HTMLElement>("nol-menu button")?.click();
    await fixture.whenStable();

    const texts: HTMLElement[] = [...document.querySelectorAll<HTMLElement>("nol-git-github-run-question .text")];
    expect(texts.length).toBe(2);
    AppearanceFixture.expectPixels((texts[1]?.getBoundingClientRect().top ?? 0) - (texts[0]?.getBoundingClientRect().bottom ?? 0), AppearanceFixture.toPixels(0.5));
    await page.screenshot({ path: `${screenshots}/run-question-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("draws the question before a cancel, the busy button and a refusal, in %s mode", async mode => {
    let release: (payload: JsonValue) => void = () => undefined;
    const fixture = await openAsync(mode, RunSamples.changeable(RunSamples.runningRun()), testLog, 80, (_, requests) => {
      release = requests.hold(GitHubNames.changeRunMethod);
      requests.always(GitHubNames.readRunDetailMethod, RunSamples.changeable(RunSamples.runningRun()).toJson());
    });
    fixture.componentRef.setInput("height", 50);
    find(fixture, "button.change").click();
    await fixture.whenStable();
    await page.screenshot({ path: `${screenshots}/run-cancel-${mode}.png` });
    document.querySelector<HTMLElement>("nol-git-github-run-question button.send")?.click();
    fixture.detectChanges();
    expect(find(fixture, "button.change").getAttribute("aria-busy")).toBe("true");
    const shade: Element | null = document.querySelector(".cdk-overlay-backdrop");
    shade?.getAnimations().forEach(t => t.finish());
    expect(Object.isNull(shade) || getComputedStyle(shade).opacity === "0").toBe(true);
    await page.elementLocator(find(fixture, ".tab")).screenshot({ path: `${screenshots}/run-busy-${mode}.png` });
    release(new RunActionAnswer(RunActionOutcome.Refused, "Cannot cancel a workflow run that is completed.").toJson());
    await fixture.whenStable();
    fixture.detectChanges();

    const notice: HTMLElement = find(fixture, ".change-notice");
    expect([find(fixture, ".change-notice .notice-text").textContent, getComputedStyle(notice).borderTopWidth, getComputedStyle(find(fixture, ".change-notice .notice-mark")).color])
      .toEqual(["GitHub refused this: Cannot cancel a workflow run that is completed.", "0px", resolve("var(--nol-status-failed)")]);
    AppearanceFixture.expectPixels(notice.getBoundingClientRect().left, find(fixture, ".jobs").getBoundingClientRect().left);
    await page.elementLocator(find(fixture, ".tab")).screenshot({ path: `${screenshots}/run-refused-${mode}.png` });
  });

  it.each([26, 34, 60])("keeps the run's title readable beside its buttons on a page %srem wide", async width => {
    const fixture = await openAsync(ThemeMode.Light, RunSamples.changeable(RunSamples.failedRun()), testLog, width);
    const host: HTMLElement = find(fixture, "nol-git-github-run");
    const title: HTMLElement = find(fixture, ".title .cut");

    expect([host.scrollWidth, title.scrollWidth]).toEqual([host.clientWidth, title.clientWidth]);
    await page.elementLocator(find(fixture, ".tab")).screenshot({ path: `${screenshots}/run-buttons-${width}.png` });
  });

  it.each(AppearanceFixture.modes)("puts the jobs above the steps on a narrow page, with nothing past its edge, in %s mode", async mode => {
    const fixture = await openAsync(mode, RunSamples.failedRun(), testLog, 26);
    const host: HTMLElement = find(fixture, "nol-git-github-run");

    expect(find(fixture, ".steps").getBoundingClientRect().top).toBeGreaterThanOrEqual(find(fixture, ".jobs").getBoundingClientRect().bottom);
    expect(host.scrollWidth).toBe(host.clientWidth);
    expect(getComputedStyle(find(fixture, ".meta")).clipPath).toBe("inset(-4px -4px -4px 10px)");
    for (const part of all(fixture, ".meta > *"))
      expect(part.getBoundingClientRect().left + AppearanceFixture.toPixels(0.75)).toBeGreaterThanOrEqual(find(fixture, ".state").getBoundingClientRect().left - 0.5);
    await page.elementLocator(find(fixture, ".tab")).screenshot({ path: `${screenshots}/run-narrow-${mode}.png` });
  });

  it.each(AppearanceFixture.modes)("shows the end of a long log in an area of its own, with a line above it, in %s mode", async mode => {
    const fixture = await openAsync(mode, RunSamples.failedRun(), longLog);
    await vi.waitFor(() => AppearanceFixture.expectPixels(find(fixture, "[data-line='19999']").getBoundingClientRect().bottom,
      find(fixture, "[data-line='20000']").getBoundingClientRect().top));
    const list: DOMRect = find(fixture, "nol-virtual-list").getBoundingClientRect();
    const last: DOMRect = find(fixture, ".line.error").getBoundingClientRect();

    expect([last.bottom <= list.bottom + 1, last.top >= list.top, all(fixture, ".line").length < 2_000, all(fixture, ".number").length]).toEqual([true, true, true, 0]);
    AppearanceFixture.expectPixels(list.height, AppearanceFixture.toPixels(20));
    AppearanceFixture.expectPixels(list.bottom - last.bottom, AppearanceFixture.toPixels(0.375));
    AppearanceFixture.expectPixels(find(fixture, "nol-virtual-list").getBoundingClientRect().top - find(fixture, "nol-git-github-run-log .note button").getBoundingClientRect().bottom,
      AppearanceFixture.toPixels(0.5));
    find(fixture, "nol-virtual-list").scrollIntoView({ block: "nearest" });
    await page.elementLocator(find(fixture, ".tab")).screenshot({ path: `${screenshots}/run-long-log-${mode}.png` });
  });

  it("reaches a long log's last line and the steps below it on a page only 20rem high, by the wheel alone", async () => {
    const fixture = await openAsync(ThemeMode.Light, RunSamples.failedRun(), longLog);
    fixture.componentRef.setInput("height", 20);
    await fixture.whenStable();
    const host: HTMLElement = find(fixture, "nol-git-github-run");
    const list: HTMLElement = find(fixture, "nol-virtual-list");
    const step: HTMLElement | undefined = all(fixture, ".step").at(-1);
    const mouse: RealMouse = new RealMouse();
    AppearanceFixture.expectPixels(list.getBoundingClientRect().height, AppearanceFixture.toPixels(10));
    await mouse.moveAsync(list, 100, 20);
    await vi.waitFor(async () => {
      await mouse.wheelAsync(120);
      expect(Math.ceil(host.scrollTop + host.clientHeight)).toBeGreaterThanOrEqual(host.scrollHeight);
    }, { interval: 700, timeout: 10_000 });

    expect(host.scrollTop).toBeGreaterThan(0);
    expect((step?.getBoundingClientRect().bottom ?? Infinity) <= host.getBoundingClientRect().bottom).toBe(true);
    expect(find(fixture, ".line.error").getBoundingClientRect().bottom).toBeLessThanOrEqual(host.getBoundingClientRect().bottom);
  });

  it.each(AppearanceFixture.modes)("says in one notice why a run isn't shown, in %s mode", async mode => {
    const signOut = (context: FakeWindowPartContext): void => GitHubAccountList.show(context, new HostAccountList([new HostAccountEntry(1, HostSignIn.signedOut())]));
    const fail = (context: FakeWindowPartContext, requests: RequestAnswers): void => {
      context.answer("log", () => undefined);
      requests.fail(GitHubNames.readRunDetailMethod, new WindowFailure("No connection."));
    };
    const texts: (string | null)[] = [];
    const colours: string[] = [];
    for (const [index, prepare] of [signOut, fail, undefined].entries()) {
      const fixture = await openAsync(mode, null, testLog, 48, prepare);
      const notice: HTMLElement = find(fixture, ".notice");
      const button: DOMRect = find(fixture, ".notice button").getBoundingClientRect();
      texts.push(find(fixture, ".notice-text").textContent);
      colours.push(getComputedStyle(find(fixture, ".notice-mark")).color);
      expect([getComputedStyle(notice).borderTopWidth, button.right <= notice.getBoundingClientRect().right]).toEqual(["0px", true]);
      await page.elementLocator(notice).screenshot({ path: `${screenshots}/run-message-${index + 1}-${mode}.png` });
      KitIcon.expectSize(notice, ".notice-mark");
      TestBed.resetTestingModule();
    }

    expect(colours).toEqual(["var(--nol-icon-color)", "var(--nol-status-failed)", "var(--nol-icon-color)"].map(resolve));
    expect(texts).toEqual(["You're signed out of GitHub, so this run can't be read.", "GitHub didn't answer.",
      "GitHub doesn't show this run to monalisa. It may be deleted, or private."]);
  });

  it.each(AppearanceFixture.modes)("says under the step why its log isn't shown, in %s mode", async mode => {
    for (const outcome of [StepLogOutcome.Missing, StepLogOutcome.TooLarge]) {
      const fixture = await openAsync(mode, RunSamples.failedRun(), new HostStepLog(outcome));

      expect([all(fixture, ".line").length, all(fixture, "nol-git-github-run-log .note").length]).toEqual([0, 1]);
      await page.elementLocator(find(fixture, ".steps")).screenshot({ path: `${screenshots}/run-log-${outcome}-${mode}.png` });
      TestBed.resetTestingModule();
    }
  });
});
