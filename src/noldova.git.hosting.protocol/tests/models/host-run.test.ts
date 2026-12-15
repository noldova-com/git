/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { CheckState, HostActivityReference, HostPerson, HostRun, ReferenceKind } from "../../src/api/index.ts";

const reference: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, "48815109155");
const author: HostPerson = new HostPerson("octocat", null, "https://github.com/octocat");
const commit: string = "1a23b654".padEnd(40, "0");
const url: string = "https://github.com/team/repo/actions/runs/48815109155";

function runOf(state: CheckState, finishedAt: number | null, startedAt: number = 1_000): HostRun {
  return new HostRun(reference, "CI", state, url, author, "main", commit, startedAt, finishedAt, 1, 2);
}

describe("HostRun", () => {
  it("keeps its parts as given and returns JSON that reads back the same", () => {
    const run: HostRun = runOf(CheckState.Failed, 2_120_000);
    const json = run.toJson();

    assert.deepEqual([run.name, run.state, run.url, run.author, run.branch, run.commit, run.startedAt, run.finishedAt, run.failed, run.passed],
      ["CI", "Failed", url, author, "main", commit, 1_000, 2_120_000, 1, 2]);
    assert.deepEqual(json, { reference: reference.toJson(), name: "CI", state: "Failed", url, author: author.toJson(), branch: "main", commit,
      startedAt: 1_000, finishedAt: 2_120_000, failed: 1, passed: 2 });
    assert.deepEqual(HostRun.fromJson(JSON.parse(JSON.stringify(json))), run);
  });

  it("takes no author, branch or commit, and a run still queued or running with no finish time", () => {
    const running: HostRun = new HostRun(reference, "CI", CheckState.Running, url, null, null, null, 1_000, null, 0, 0);

    assert.deepEqual(HostRun.fromJson(JSON.parse(JSON.stringify(running.toJson()))), running);
    assert.equal(runOf(CheckState.Queued, null).finishedAt, null);
  });

  it("refuses a finish time on a queued or running run, none on a finished one, and one before the start, naming the field", () => {
    for (const [state, finishedAt] of [[CheckState.Running, 2_000], [CheckState.Queued, 2_000], [CheckState.Succeeded, null], [CheckState.Neutral, null],
      [CheckState.Failed, 999]] as const)
      assert.throws(() => runOf(state, finishedAt), { name: "HostingArgumentException", parameterName: "finishedAt" }, `${state} ${String(finishedAt)}`);
    assert.equal(runOf(CheckState.Succeeded, 1_000).finishedAt, 1_000);
  });

  it("refuses a commit's reference, a blank name or branch, an address that isn't https, a short hash, a start at zero and a count below zero", () => {
    const commitReference: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, "5f8d627");

    assert.throws(() => new HostRun(commitReference, "CI", CheckState.Running, url, null, null, null, 1, null, 0, 0),
      { name: "HostingArgumentException", parameterName: "reference", message: "The argument reference is invalid: expected a reference to a run." });
    assert.throws(() => new HostRun(reference, " ", CheckState.Running, url, null, null, null, 1, null, 0, 0), { name: "HostingArgumentException", parameterName: "name" });
    assert.throws(() => new HostRun(reference, "CI", CheckState.Running, "http://github.com/x", null, null, null, 1, null, 0, 0),
      { name: "HostingArgumentException", parameterName: "url" });
    assert.throws(() => new HostRun(reference, "CI", CheckState.Running, url, null, " ", null, 1, null, 0, 0), { name: "HostingArgumentException", parameterName: "branch" });
    assert.throws(() => new HostRun(reference, "CI", CheckState.Running, url, null, null, "1a23b654", 1, null, 0, 0), { name: "HostingArgumentException", parameterName: "commit" });
    assert.throws(() => new HostRun(reference, "CI", CheckState.Running, url, null, null, null, 0, null, 0, 0), { name: "HostingArgumentException", parameterName: "startedAt" });
    assert.throws(() => new HostRun(reference, "CI", CheckState.Running, url, null, null, null, 1, null, -1, 0), { name: "HostingArgumentException", parameterName: "failed" });
    assert.throws(() => new HostRun(reference, "CI", CheckState.Running, url, null, null, null, 1, null, 0, 1.5), { name: "HostingArgumentException", parameterName: "passed" });
  });

  it("refuses JSON with a field it doesn't define, a state it doesn't know or a part out of its range, naming the field by its path", () => {
    const json = runOf(CheckState.Failed, 2_000).toJson();

    assert.throws(() => HostRun.fromJson({ ...json, title: "x" }), { name: "HostingFieldException", field: "$.title" });
    assert.throws(() => HostRun.fromJson({ ...json, state: "Cancelled" }), { name: "JsonException", path: "$.state" });
    assert.throws(() => HostRun.fromJson({ ...json, finishedAt: null }), { name: "HostingFieldException", field: "$.finishedAt" });
    assert.throws(() => HostRun.fromJson({ ...json, reference: { ...reference.toJson(), id: "0" } }), { name: "HostingFieldException", field: "$.reference.id" });
    assert.throws(() => HostRun.fromJson({ ...json, author: "octocat" }), { name: "JsonException", path: "$.author" });
  });
});
