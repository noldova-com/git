/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { HostActivityReference, ReferenceKind, StepLogQuery } from "../../src/api/index.ts";

const run: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Run, "7");
const query: StepLogQuery = new StepLogQuery(run, "8", 4);

describe("StepLogQuery", () => {
  it("keeps its parts as given and returns JSON that reads back the same", () => {
    assert.deepEqual(query.toJson(), { run: run.toJson(), job: "8", step: 4 });
    assert.deepEqual(StepLogQuery.fromJson(JSON.parse(JSON.stringify(query.toJson()))), query);
  });

  it("refuses a commit's reference, a job id that could change an address and a step at zero, naming the parameter", () => {
    const commit: HostActivityReference = new HostActivityReference("git-github", "team", "repo", ReferenceKind.Commit, "5f8d627");

    assert.throws(() => new StepLogQuery(commit, "8", 4), { name: "HostingArgumentException", parameterName: "run" });
    for (const job of ["", "8/../9", "8?a", "8#a", "%2e%2e"])
      assert.throws(() => new StepLogQuery(run, job, 4), { name: "HostingArgumentException", parameterName: "job" }, job);
    for (const step of [0, 1.5, -1])
      assert.throws(() => new StepLogQuery(run, "8", step), { name: "HostingArgumentException", parameterName: "step" });
  });

  it("refuses JSON with a field it doesn't define or a part it can't take, naming the field by its path", () => {
    assert.throws(() => StepLogQuery.fromJson({ ...query.toJson(), url: "x" }), { name: "HostingFieldException", field: "$.url" });
    assert.throws(() => StepLogQuery.fromJson({ ...query.toJson(), job: 8 }), { name: "JsonException", path: "$.job" });
    assert.throws(() => StepLogQuery.fromJson({ ...query.toJson(), run: { ...run.toJson(), id: "0" } }), { name: "HostingFieldException", field: "$.run.id" });
  });
});
