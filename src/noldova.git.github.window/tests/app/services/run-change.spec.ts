/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { TestBed } from "@angular/core/testing";
import { WindowPartTokens } from "@noldova/desktop.window";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { GitHubNames } from "@noldova/git.github.protocol";
import { RunAction, RunActionAnswer, RunActionOutcome, RunActionRequest } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { RunChange } from "../../../src/app/services/run-change.ts";
import { RequestAnswers } from "../../fixtures/request-answers.fixture.ts";
import { RunSamples } from "../../fixtures/run-samples.fixture.ts";

describe("RunChange", () => {
  it("sends nothing while an earlier request is on its way, and sends again after its answer", async () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const requests: RequestAnswers = new RequestAnswers(context);
    TestBed.configureTestingModule({ providers: [{ provide: WindowPartTokens.context, useValue: context }] });
    const change: RunChange = TestBed.runInInjectionContext(() => new RunChange(() => undefined, () => undefined));
    const refused = new RunActionAnswer(RunActionOutcome.Refused).toJson();
    const release = requests.hold(GitHubNames.changeRunMethod);
    const rerun: RunActionRequest = new RunActionRequest(RunSamples.reference, 1, RunAction.RerunAllJobs);
    const first: Promise<void> = change.sendAsync(rerun);
    await change.sendAsync(new RunActionRequest(RunSamples.reference, 1, RunAction.RerunFailedJobs));
    const during: number = requests.payloads.length;
    release(refused);
    await first;
    requests.answer(GitHubNames.changeRunMethod, refused);
    await change.sendAsync(rerun);

    expect([during, requests.payloads]).toEqual([1, [rerun.toJson(), rerun.toJson()]]);
  });
});
