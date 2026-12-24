/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type ComponentFixture, TestBed } from "@angular/core/testing";
import "@noldova/context.core";
import type { JsonValue } from "@noldova/context.json";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { HostStepLog, StepLogOutcome, StepLogQuery } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { GitHubRunLogComponent } from "../../../../src/app/components/github-run-log/github-run-log.component.ts";
import { RequestAnswers } from "../../../fixtures/request-answers.fixture.ts";
import { RunSamples } from "../../../fixtures/run-samples.fixture.ts";
import { UnhandledRejections } from "../../../fixtures/unhandled-rejections.fixture.ts";
import { WindowFailure } from "../../../fixtures/window-failure.fixture.ts";

class LogPage {
  public readonly context: FakeWindowPartContext = new FakeWindowPartContext();
  public readonly requests: RequestAnswers = new RequestAnswers(this.context);
  public fixture: ComponentFixture<GitHubRunLogComponent> | null = null;
  public opened: number = 0;

  public get element(): HTMLElement {
    const element: unknown = this.fixture?.nativeElement;
    if (!(element instanceof HTMLElement))
      throw new Error("The log isn't open.");
    return element;
  }

  public get logs(): readonly unknown[] {
    return this.context.callsOf("log").map(t => t[0]);
  }

  public create(): void {
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: this.context }] });
    this.fixture = TestBed.createComponent(GitHubRunLogComponent);
    this.fixture.componentRef.setInput("run", RunSamples.reference);
    this.fixture.componentRef.setInput("job", "3");
    this.fixture.componentRef.setInput("step", 4);
    this.fixture.componentRef.setInput("label", "Log of Test");
    this.fixture.componentInstance.opened.subscribe(() => this.opened++);
    this.fixture.autoDetectChanges();
  }

  public async openAsync(...answers: JsonValue[]): Promise<this> {
    this.requests.answer(GitHubNames.readStepLogMethod, ...answers);
    this.create();
    await this.settleAsync();
    return this;
  }

  public async settleAsync(): Promise<void> {
    await this.fixture?.whenStable();
    this.fixture?.detectChanges();
    await this.fixture?.whenStable();
  }

  public texts(selector: string): string[] {
    return [...this.element.querySelectorAll(selector)].map(t => (t.textContent ?? "").trim());
  }

  public async clickAsync(): Promise<void> {
    this.element.querySelector("button")?.click();
    await this.settleAsync();
  }
}

describe("GitHubRunLogComponent", () => {
  it("reads the step's log and shows its lines with their numbers and its errors", async () => {
    const page: LogPage = await new LogPage().openAsync(new HostStepLog(StepLogOutcome.Read, "Run npm test\nIt failed.", [2]).toJson());

    expect([page.requests.methods, page.requests.payloads]).toEqual([[GitHubNames.readStepLogMethod], [new StepLogQuery(RunSamples.reference, "3", 4).toJson()]]);
    expect([page.texts(".number"), page.texts(".text"), page.texts(".error .text"), page.texts(".note"), page.element.querySelector("[role=group]")?.getAttribute("aria-label")])
      .toEqual([["1", "2"], ["Run npm test", "It failed."], ["It failed."], [], "Log of Test"]);
  });

  it("says that the log is being read until it answers", async () => {
    const page: LogPage = new LogPage();
    const release = page.requests.hold(GitHubNames.readStepLogMethod);
    page.create();
    page.fixture?.detectChanges();
    const reading: string[] = page.texts("[role=status]");
    release(new HostStepLog(StepLogOutcome.Read, "one").toJson());
    await page.settleAsync();

    expect([reading, page.texts("[role=status]"), page.texts(".text")]).toEqual([["Reading the log…"], [], ["one"]]);
  });

  it("says above the end of a long log that its start isn't shown, without numbers, and opens it on GitHub", async () => {
    const page: LogPage = await new LogPage().openAsync(new HostStepLog(StepLogOutcome.End, "one\ntwo").toJson());
    await page.clickAsync();

    expect([page.texts(".note-text"), page.texts(".number"), page.texts(".text"), page.texts("button"), page.opened])
      .toEqual([["The start of this log isn't shown."], [], ["one", "two"], ["Open on GitHub"], 1]);
  });

  it("says why a log isn't shown, and opens it on GitHub where GitHub has it", async () => {
    const shown: (string | number)[][] = [];
    for (const outcome of [StepLogOutcome.Missing, StepLogOutcome.TooLarge, StepLogOutcome.Elsewhere]) {
      TestBed.resetTestingModule();
      const page: LogPage = await new LogPage().openAsync(new HostStepLog(outcome).toJson());
      await page.clickAsync();
      shown.push([...page.texts(".note-text"), ...page.texts("button"), page.opened, page.element.querySelectorAll(".line").length]);
    }

    expect(shown).toEqual([["GitHub no longer has this step's log.", 0, 0], ["This step wrote more than 4 MB. Its log opens on GitHub.", "Open on GitHub", 1, 0],
      ["This step's log opens on GitHub.", "Open on GitHub", 1, 0]]);
  });

  it("says that a log couldn't be read, logs why, and reads it again on request, also after an empty answer", async () => {
    const page: LogPage = new LogPage();
    page.requests.fail(GitHubNames.readStepLogMethod, new WindowFailure("No connection."));
    await page.openAsync(null, new HostStepLog(StepLogOutcome.Read, "one").toJson());
    const first: string[] = page.texts("[role=alert] .note-text");
    await page.clickAsync();
    const second: string[] = page.texts("[role=alert] .note-text");
    await page.clickAsync();

    expect([first, second, page.texts("[role=alert]"), page.texts(".text")]).toEqual([["GitHub's log couldn't be read."], ["GitHub's log couldn't be read."], [], ["one"]]);
    expect(page.logs).toEqual([`The GitHub module's ${GitHubNames.readStepLogMethod} request failed: WindowFailure: No connection.`]);
  });

  it("shows only the log of the step it was last given, whatever answers later", async () => {
    const page: LogPage = new LogPage();
    const release = page.requests.hold(GitHubNames.readStepLogMethod);
    const refuse = page.requests.holdFailure(GitHubNames.readStepLogMethod);
    page.requests.answer(GitHubNames.readStepLogMethod, new HostStepLog(StepLogOutcome.Read, "third").toJson());
    page.create();
    page.fixture?.detectChanges();
    page.fixture?.componentRef.setInput("step", 5);
    page.fixture?.detectChanges();
    page.fixture?.componentRef.setInput("step", 6);
    page.fixture?.detectChanges();
    release(new HostStepLog(StepLogOutcome.Read, "first").toJson());
    refuse(new WindowFailure("Too late."));
    await page.settleAsync();

    expect([page.texts(".text"), page.texts("[role=alert]"), page.logs.length]).toEqual([["third"], [], 1]);
  });

  it("doesn't hide any other error", async () => {
    const page: LogPage = new LogPage();
    const rejected = UnhandledRejections.nextAsync();
    page.requests.fail(GitHubNames.readStepLogMethod, new Error("A fault."));
    page.create();

    expect(String(await rejected)).toBe("Error: A fault.");
  });

  it("draws only the part in view of a log with 200,000 lines, in a feed that opens at its end", async () => {
    const text: string = Array.from({ length: 200_000 }, (_, index) => `line ${index + 1}`).join("\n");
    const page: LogPage = await new LogPage().openAsync(new HostStepLog(StepLogOutcome.Read, text, [200_000]).toJson());
    const list: Element | null = page.element.querySelector("nol-virtual-list");

    expect([list === null, page.element.querySelectorAll(".line").length < 2_000, page.texts(".error .text"), page.element.querySelector("[role=feed]")?.getAttribute("aria-label")])
      .toEqual([false, true, ["line 200000"], "Log of Test"]);
  });
});
