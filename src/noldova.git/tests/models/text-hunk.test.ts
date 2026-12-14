/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { TextHunk } from "../../src/models/text-hunk.ts";

describe("TextHunk", () => {
  const hunkOf = (before: string, after: string): string => TextHunk.of(before, after, "utf8").toString("utf8");

  test("holds the changed lines with every other line of the text as context, counted from 1", () => {
    assert.equal(hunkOf("1\n2\n3\n4\n5\n\u00e9\n7\n8\n9\n", "1\n2\n3\n4\nx\ny\n\u00e9\n7\n8\n9\n"),
      "@@ -1,9 +1,10 @@\n 1\n 2\n 3\n 4\n-5\n+x\n+y\n \u00e9\n 7\n 8\n 9\n");
  });

  test("counts an empty side from 0", () => {
    assert.deepEqual([hunkOf("", "a\n"), hunkOf("a\n", "")], ["@@ -0,0 +1,1 @@\n+a\n", "@@ -1,1 +0,0 @@\n-a\n"]);
  });

  test("notes a line with no break at its end, changed or context", () => {
    const note = "\\ No newline at end of file\n";

    assert.deepEqual([hunkOf("a\nb", "a\nb\n"), hunkOf("a\nb", "x\nb")], [`@@ -1,2 +1,2 @@\n a\n-b\n${note}+b\n`, `@@ -1,2 +1,2 @@\n-a\n+x\n b\n${note}`]);
  });

  test("keeps each byte of a text read as one character to a byte", () => {
    assert.deepEqual([...TextHunk.of("", "\u00e9\u00ff\n", "latin1")], [...Buffer.from("@@ -0,0 +1,1 @@\n+"), 0xe9, 0xff, 0x0a]);
  });

  test("takes a repeated line once, as a line added beside its equal", () => {
    assert.equal(hunkOf("a\na\n", "a\na\na\n"), "@@ -1,2 +1,3 @@\n a\n a\n+a\n");
  });
});
