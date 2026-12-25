/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostActivityReference, ReferenceKind, RunAction, RunActionRequest } from "../../src/api/index.ts";

const run: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, "7");
const ofJob: RunActionRequest = new RunActionRequest(run, 2, RunAction.RerunJob, "8");
const wholeRun: readonly RunAction[] = [RunAction.RerunFailedJobs, RunAction.RerunAllJobs, RunAction.Cancel];

describe("RunActionRequest", () => {
  it("keeps its parts as given and returns JSON that reads back the same, for each action", () => {
    assert.deepEqual(ofJob.toJson(), { run: run.toJson(), attempt: 2, action: "RerunJob", job: "8" });
    for (const request of [ofJob, ...wholeRun.map(t => new RunActionRequest(run, 1, t))])
      assert.deepEqual(RunActionRequest.fromJson(JSON.parse(JSON.stringify(request.toJson()))), request);
  });

  it("names a job exactly for the action that runs one job again", () => {
    assert.throws(() => new RunActionRequest(run, 1, RunAction.RerunJob), { name: "HostingArgumentException", parameterName: "job" });
    for (const action of wholeRun)
      assert.throws(() => new RunActionRequest(run, 1, action, "8"), { name: "HostingArgumentException", parameterName: "job" }, action);
  });

  it("refuses a commit's reference, an attempt at zero and a job id that could change an address, naming the parameter", () => {
    const commit: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, "5f8d627");

    assert.throws(() => new RunActionRequest(commit, 1, RunAction.Cancel), { name: "HostingArgumentException", parameterName: "run" });
    for (const attempt of [0, 1.5, -1])
      assert.throws(() => new RunActionRequest(run, attempt, RunAction.Cancel), { name: "HostingArgumentException", parameterName: "attempt" });
    for (const job of ["", "8/../9", "8?a", "8#a", "%2e%2e"])
      assert.throws(() => new RunActionRequest(run, 1, RunAction.RerunJob, job), { name: "HostingArgumentException", parameterName: "job" }, job);
  });

  it("refuses JSON with a field it doesn't define or a part it can't take, naming the field by its path", () => {
    assert.throws(() => RunActionRequest.fromJson({ ...ofJob.toJson(), force: true }), { name: "HostingFieldException", field: "$.force" });
    assert.throws(() => RunActionRequest.fromJson({ ...ofJob.toJson(), action: "Delete" }), { name: "JsonException", path: "$.action" });
    assert.throws(() => RunActionRequest.fromJson({ ...ofJob.toJson(), job: null }), { name: "HostingFieldException", field: "$.job" });
    assert.throws(() => RunActionRequest.fromJson({ ...ofJob.toJson(), run: { ...run.toJson(), id: "0" } }), { name: "HostingFieldException", field: "$.run.id" });
  });
});
