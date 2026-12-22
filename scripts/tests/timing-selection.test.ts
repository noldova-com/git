/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "vitest";

import { RepositoryModule } from "../models/repository-module.ts";
import { TimingSelection } from "../models/timing-selection.ts";

const workflow = readFileSync(".github/workflows/build-and-test.yml", "utf8");
const hosted = { GITHUB_ACTIONS: "true", HOSTED: "true" };

describe("TimingSelection", () => {
  it("requires the hosted marker before leaving the root suite to a separate job", () => {
    for (const value of [undefined, "", "false"])
      assert.throws(() => TimingSelection.from([], { GITHUB_ACTIONS: "true", HOSTED: value }, workflow), /HOSTED=true/);
  });

  it("rejects a missing, disabled or reassigned root job even if another job has the input", () => {
    const input = "      separate-test: timing-root";
    for (const replacement of ["", "      # separate-test: timing-root", "      separate-test: docs", "      separate-test: timing-root#other", "  other:\n    with:\n" + input])
      assert.throws(() => TimingSelection.from([], hosted, workflow.replace(input, replacement)), /separate-test: timing-root/);
  });

  it("checks each missing README entry in exactly the job that runs its suite", () => {
    const root = TimingSelection.from(["--root"], { GITHUB_ACTIONS: "true" }, "");
    const windows = TimingSelection.from([], hosted, workflow);
    assert.equal(root.runsRoot, true);
    assert.deepEqual(root.windows, []);
    assert.equal(windows.runsRoot, false);
    assert.deepEqual(windows.windows, RepositoryModule.all);
    for (const module of RepositoryModule.all) {
      const spec = `${module.windowFolder}/tests/missing.spec.ts`;
      assert.equal(root.includes(spec), false);
      assert.equal(windows.includes(spec), true);
      for (const folder of [module.folder, module.protocolFolder, `${module.windowFolder}-other`]) {
        const file = `${folder}/tests/missing.test.ts`;
        assert.equal(root.includes(file), true);
        assert.equal(windows.includes(file), false);
      }
    }
  });

  it("keeps every missing entry in a standalone timing check", () => {
    for (const environment of [{}, { HOSTED: "true" }]) {
      const selection = TimingSelection.from([], environment, "");
      assert.equal(selection.runsRoot, true);
      assert.deepEqual(selection.windows, RepositoryModule.all);
      assert.equal(selection.includes("scripts/tests/missing.test.ts"), true);
      assert.equal(selection.includes("src/noldova.git.window/tests/missing.spec.ts"), true);
    }
  });
});
