/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { UntrustedSource } from "@noldova/git.protocol";

import { CommandRun } from "../../src/models/command-run.ts";
import { GitArguments } from "../../src/models/git-arguments.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramRun } from "../../src/models/program-run.ts";
import { RunText } from "../../src/models/run-text.ts";
import { UntrustedText } from "../../src/models/untrusted-text.ts";

describe("UntrustedText", () => {
  test("keeps the text as it came, with where it came from", () => {
    const text = new UntrustedText("a\u0007b\n", UntrustedSource.Repository);

    assert.deepEqual([text.text, text.source], ["a\u0007b\n", UntrustedSource.Repository]);
    assert.deepEqual(text.runs, []);
  });

  test("joins the texts of several runs, each run still with its own", () => {
    const runs = ["one\n", "two\n"].map(t => new RunText(new CommandRun(ProgramRun.readGit(new GitArguments([t.trim()]), "/work", new ProgramLimits(1_000, 1_000)), new Date(0), 0, 1), t));
    const joined = UntrustedText.join(runs.map(t => new UntrustedText(t.text, UntrustedSource.Repository, [t])));

    assert.deepEqual([joined.text, joined.source, joined.runs], ["one\ntwo\n", UntrustedSource.Repository, runs]);
  });
});
