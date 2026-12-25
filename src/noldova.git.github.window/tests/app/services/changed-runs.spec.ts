/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { effect, type EffectRef, EnvironmentInjector } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { FakeWindowPartContext } from "@noldova/desktop.window/testing";
import { CheckState, HostCheck } from "@noldova/git.hosting.protocol";
import { describe, expect, it } from "vitest";

import { ChangedRuns } from "../../../src/app/services/changed-runs.ts";
import { RunSamples } from "../../fixtures/run-samples.fixture.ts";

describe("ChangedRuns", () => {
  it("tells of a run each time it changed, in its own window only", () => {
    const context: FakeWindowPartContext = new FakeWindowPartContext();
    const heard: (string | null)[] = [];
    const following: EffectRef = effect(() => {
      heard.push(ChangedRuns.lastIn(context)()?.id ?? null);
    }, { injector: TestBed.inject(EnvironmentInjector) });
    TestBed.tick();
    for (const each of [context, context, new FakeWindowPartContext()]) {
      ChangedRuns.add(each, RunSamples.reference);
      TestBed.tick();
    }
    following.destroy();

    expect(heard).toEqual([null, "7", "7"]);
  });

  it("finds a run among the checks that link to one of its jobs", () => {
    const checks: readonly (string | null)[] = [`${RunSamples.page}/job/3`, null, RunSamples.page, "https://github.com/octocat/hello-world/actions/runs/8/job/3"];

    expect(checks.map(t => ChangedRuns.hasCheckIn(RunSamples.reference, [new HostCheck("Windows x64", CheckState.Failed, t)]))).toEqual([true, false, false, false]);
  });
});
