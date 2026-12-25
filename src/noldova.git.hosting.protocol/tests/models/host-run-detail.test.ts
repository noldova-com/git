/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { CheckState, HostActivityReference, HostReference, HostRun, HostRunDetail, HostRunJob, ReferenceKind } from "../../src/api/index.ts";

class Runs {
  public static of(state: CheckState): HostRun {
    return new HostRun(new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, "7"), "CI", state, "https://github.com/team/repo/actions/runs/7",
      null, "main", null, 1_000, state === CheckState.Running ? null : 2_000, 1, 0);
  }
}

const pullRequest: HostReference = new HostReference("git-github", "team", "repo", 42);
const job: HostRunJob = new HostRunJob("8", "Build", CheckState.Failed, false, null, 1_000, 2_000, []);
const failed: HostRunDetail = new HostRunDetail(Runs.of(CheckState.Failed), "Greet by name", 128, 2, "pull_request", false, pullRequest, [job], true);

describe("HostRunDetail", () => {
  it("keeps its parts as given and returns JSON that reads back the same, also without a pull request or jobs and for a cancelled run", () => {
    assert.deepEqual(failed.toJson(), { run: Runs.of(CheckState.Failed).toJson(), title: "Greet by name", number: 128, attempt: 2, event: "pull_request",
      isCancelled: false, pullRequest: pullRequest.toJson(), jobs: [job.toJson()], isChangeable: true });
    for (const detail of [failed, new HostRunDetail(Runs.of(CheckState.Running), "CI", 1, 1, "push", false, null, []),
      new HostRunDetail(Runs.of(CheckState.Neutral), "CI", 1, 1, "push", true, null, [job])])
      assert.deepEqual(HostRunDetail.fromJson(JSON.parse(JSON.stringify(detail.toJson()))), detail);
  });

  it("copies the jobs it is given", () => {
    const jobs: HostRunJob[] = [job];
    const detail: HostRunDetail = new HostRunDetail(Runs.of(CheckState.Failed), "CI", 1, 1, "push", false, null, jobs);
    jobs.length = 0;

    assert.deepEqual(detail.jobs, [job]);
  });

  it("refuses a blank title or event, a number or attempt at zero and a cancelled run that has a verdict, naming the parameter", () => {
    const run: HostRun = Runs.of(CheckState.Failed);

    assert.throws(() => new HostRunDetail(run, " ", 1, 1, "push", false, null, []), { name: "HostingArgumentException", parameterName: "title" });
    assert.throws(() => new HostRunDetail(run, "CI", 0, 1, "push", false, null, []), { name: "HostingArgumentException", parameterName: "number" });
    assert.throws(() => new HostRunDetail(run, "CI", 1, 0, "push", false, null, []), { name: "HostingArgumentException", parameterName: "attempt" });
    assert.throws(() => new HostRunDetail(run, "CI", 1, 1, "", false, null, []), { name: "HostingArgumentException", parameterName: "event" });
    assert.throws(() => new HostRunDetail(run, "CI", 1, 1, "push", true, null, []), { name: "HostingArgumentException", parameterName: "isCancelled" });
  });

  it("refuses JSON with a field it doesn't define, or a run it can't take, naming the field by its path", () => {
    assert.throws(() => HostRunDetail.fromJson({ ...failed.toJson(), log: "x" }), { name: "HostingFieldException", field: "$.log" });
    assert.throws(() => HostRunDetail.fromJson({ ...failed.toJson(), isChangeable: "yes" }), { name: "JsonException", path: "$.isChangeable" });
    assert.throws(() => HostRunDetail.fromJson({ ...failed.toJson(), attempt: 0 }), { name: "HostingFieldException", field: "$.attempt" });
    assert.throws(() => HostRunDetail.fromJson({ ...failed.toJson(), run: { ...failed.run.toJson(), name: "" } }), { name: "HostingFieldException", field: "$.run.name" });
  });
});
