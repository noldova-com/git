/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import { GitCommand } from "@noldova/git.protocol";
import { describe, test } from "vitest";

import { LoggedCommand } from "../../src/models/logged-command.ts";

describe("LoggedCommand", () => {
  test("keeps its command as it ran, and says with the output that there is one to read", () => {
    const logged = new LoggedCommand(new GitCommand("7", "2027-01-01T09:30:00Z", "git fetch", 128, 5));
    const failed = logged.withOutput("fatal: no");

    assert.deepEqual([logged.command.hasOutput, logged.output], [false, null]);
    assert.deepEqual([failed.command.toJson(), failed.output], [{ ...logged.command.toJson(), hasOutput: true }, "fatal: no"]);
  });
});
