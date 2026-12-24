/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { HostStepLog, StepLogOutcome } from "@noldova/git.hosting.protocol";
import { describe, it } from "vitest";

import { StepLogText } from "../../src/models/step-log-text.ts";

const time = "2026-12-24T16:05:00.7653278Z";

describe("StepLogText", () => {
  it("reads a log's lines without GitHub's times and marks, and numbers the ones GitHub marks as errors", () => {
    const raw = [`${time} ##[group]Run npm test`, `${time} shell: bash`, `${time} ##[endgroup]`, `${time} `, `${time} ##[warning]Slow.`, `${time} ##[error]Exit code 1.`,
      `${time} ##[command]git version`, ""].join("\n");

    assert.deepEqual(StepLogText.of(raw), new HostStepLog(StepLogOutcome.Read, "Run npm test\nshell: bash\n\nSlow.\nExit code 1.\ngit version", [5]));
  });

  it("keeps what only looks like a time or a mark: later in the line, of another kind, or a time without its zone", () => {
    const lines = [`at ${time} it failed`, "Use ##[error] for errors.", "##[other]x", "2026-12-24 16:05"];

    assert.deepEqual(StepLogText.of(lines.join("\n")), new HostStepLog(StepLogOutcome.Read, lines.join("\n")));
  });

  it("starts a new line at each kind of line break, so a carriage return hides nothing, and drops only the last, empty one", () => {
    assert.equal(StepLogText.of("a\r\nb\rc\n\nd\n").text, "a\nb\nc\n\nd");
    assert.deepEqual([StepLogText.of("").text, StepLogText.of("\n").text, StepLogText.of("a").text], ["", "", "a"]);
  });

  it("takes out escape sequences: colors, cursor moves, a title or link with either end or none, and short ones", () => {
    const escapes = ["\u001b[36;1mnpm\u001b[0m", "\u001b[2Jnpm", "\u001b]0;title\u0007npm", "\u001b]8;;https://example.com\u001b\\npm\u001b]8;;\u001b\\", "npm\u001b]0;open",
      "\u001b(Bnpm", "\u001b=npm", "npm\u001b", "\u001b\u001b[31mnpm", "np\u001b[31\u001b[0mm"];

    assert.deepEqual(escapes.map(t => StepLogText.of(t).text), ["npm", "npm", "npm", "npm", "npm", "npm", "npm", "npm", "npm", "np31m"]);
  });

  it("takes out the other control characters and the ones that reorder text, and keeps tabs and any script's letters", () => {
    const read = StepLogText.of("a\u0000b\u0008c\u007fd\u009be\u202ef\u2066g\u200fh\u061ci\u2028j\tk \u0219\u05d0\u4e2d\u{1f600}").text;

    assert.equal(read, "abcdefghij\tk \u0219\u05d0\u4e2d\u{1f600}");
  });
});
