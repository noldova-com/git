/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { MergeRule, MergeRuleKind } from "../../src/api/index.ts";

const failed: MergeRule = new MergeRule(MergeRuleKind.FailedCheck, "Build and test");
const checks: readonly MergeRuleKind[] = [MergeRuleKind.FailedCheck, MergeRuleKind.RunningCheck, MergeRuleKind.MissingCheck];
const others: readonly MergeRuleKind[] = Object.values(MergeRuleKind).filter(t => !checks.includes(t));

describe("MergeRule", () => {
  it("keeps its parts as given and returns JSON that reads back the same, for each kind", () => {
    assert.deepEqual(failed.toJson(), { kind: "FailedCheck", name: "Build and test" });
    for (const rule of [...checks.map(t => new MergeRule(t, "Lint")), ...others.map(t => new MergeRule(t)), new MergeRule(MergeRuleKind.Other, "update")])
      assert.deepEqual(MergeRule.fromJson(JSON.parse(JSON.stringify(rule.toJson()))), rule);
  });

  it("has a name that isn't blank for a check, and perhaps for a rule of the host's own", () => {
    for (const kind of checks)
      assert.throws(() => new MergeRule(kind), { name: "HostingArgumentException", parameterName: "name" }, kind);
    for (const kind of others.filter(t => t !== MergeRuleKind.Other))
      assert.throws(() => new MergeRule(kind, "x"), { name: "HostingArgumentException", parameterName: "name" }, kind);
    for (const kind of [MergeRuleKind.FailedCheck, MergeRuleKind.Other])
      assert.throws(() => new MergeRule(kind, " "), { name: "HostingArgumentException", parameterName: "name" }, kind);
  });

  it("is the same as a rule of its kind and name only", () => {
    assert.deepEqual([new MergeRule(MergeRuleKind.FailedCheck, "Build and test"), new MergeRule(MergeRuleKind.FailedCheck, "Lint"),
      new MergeRule(MergeRuleKind.RunningCheck, "Build and test"), new MergeRule(MergeRuleKind.Behind)].map(t => failed.isSame(t)), [true, false, false, false]);
  });

  it("refuses JSON with a field it doesn't define or a kind it doesn't know, naming the field by its path", () => {
    assert.throws(() => MergeRule.fromJson({ ...failed.toJson(), url: "x" }), { name: "HostingFieldException", field: "$.url" });
    assert.throws(() => MergeRule.fromJson({ ...failed.toJson(), kind: "Mood" }), { name: "JsonException", path: "$.kind" });
    assert.throws(() => MergeRule.fromJson({ ...failed.toJson(), name: null }), { name: "HostingFieldException", field: "$.name" });
  });
});
