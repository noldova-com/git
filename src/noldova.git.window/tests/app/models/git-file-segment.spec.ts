/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from "vitest";

import { GitFileItem } from "../../../src/app/models/git-file-item.ts";
import { GitFileSegment } from "../../../src/app/models/git-file-segment.ts";
import { GitFileSegments } from "../../fixtures/git-file-segments.fixture.ts";

describe("GitFileSegment", () => {
  const folder: GitFileItem = new GitFileItem("src/", "src", "src", null, 0);
  const a: GitFileItem = GitFileSegments.fileOf("src/a.ts");
  const b: GitFileItem = GitFileSegments.fileOf("src/b.ts");
  const c: GitFileItem = GitFileSegments.fileOf("src/c.ts");
  const d: GitFileItem = GitFileSegments.fileOf("src/d.ts");

  it("keeps a list of at most the maximum lines in one plain run, open diffs and all, so its rows keep their elements", () => {
    expect(GitFileSegments.shapeOf(GitFileSegment.of([folder, a, b, c], new Set([GitFileSegments.keyOf(b)]), 4))).toEqual(["plain:src/|false|src/,src/a.ts,src/b.ts,src/c.ts"]);
  });

  it("draws a run of more than the maximum lines with no open diff only near the screen, and the lines around it plainly", () => {
    expect(GitFileSegments.shapeOf(GitFileSegment.of([folder, a, b, c, d], new Set(), 4))).toEqual(["run:src/|true|src/,src/a.ts,src/b.ts,src/c.ts,src/d.ts"]);
    expect(GitFileSegments.shapeOf(GitFileSegment.of([folder, a, b, c, d], new Set([GitFileSegments.keyOf(d), folder.key]), 3))).toEqual(["run:src/|true|src/,src/a.ts,src/b.ts,src/c.ts", "plain:src/d.ts|false|src/d.ts"]);
    expect(GitFileSegments.shapeOf(GitFileSegment.of([a, b, c, d], new Set([GitFileSegments.keyOf(a)]), 2))).toEqual(["plain:src/a.ts|false|src/a.ts", "run:src/b.ts|true|src/b.ts,src/c.ts,src/d.ts"]);
  });

  it("gives no segment to an empty list", () => {
    expect(GitFileSegment.of([], new Set(), 4)).toEqual([]);
  });
});
