/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FileState } from "@noldova/git.protocol";
import { describe, expect, it } from "vitest";

import { GitFileGroupKind } from "../../../src/app/enums/git-file-group-kind.ts";
import { GitFileItem } from "../../../src/app/models/git-file-item.ts";
import { GitFileRow } from "../../../src/app/models/git-file-row.ts";
import { GitFileSegment } from "../../../src/app/models/git-file-segment.ts";
import { GitFixtures } from "../../fixtures/git-fixtures.fixture.ts";

describe("GitFileSegment", () => {
  const fileOf = (path: string): GitFileItem =>
    new GitFileItem(path, "", path, new GitFileRow(GitFileGroupKind.Changes, GitFixtures.entry(path, FileState.Unmodified, FileState.Modified)), 1);
  const folder: GitFileItem = new GitFileItem("src/", "src", "src", null, 0);
  const a: GitFileItem = fileOf("src/a.ts");
  const b: GitFileItem = fileOf("src/b.ts");
  const c: GitFileItem = fileOf("src/c.ts");
  const d: GitFileItem = fileOf("src/d.ts");
  const keyOf = (item: GitFileItem): string => item.row?.key ?? "";
  const shapeOf = (segments: readonly GitFileSegment[]): readonly string[] => segments.map(t => `${t.key}|${t.isVirtual}|${t.items.map(u => u.key).join(",")}`);

  it("keeps a list of at most the maximum lines in one plain run, open diffs and all, so its rows keep their elements", () => {
    expect(shapeOf(GitFileSegment.of([folder, a, b, c], new Set([keyOf(b)]), 4))).toEqual(["plain:src/|false|src/,src/a.ts,src/b.ts,src/c.ts"]);
  });

  it("draws a run of more than the maximum lines with no open diff only near the screen, and the lines around it plainly", () => {
    expect(shapeOf(GitFileSegment.of([folder, a, b, c, d], new Set(), 4))).toEqual(["run:src/|true|src/,src/a.ts,src/b.ts,src/c.ts,src/d.ts"]);
    expect(shapeOf(GitFileSegment.of([folder, a, b, c, d], new Set([keyOf(d), folder.key]), 3))).toEqual(["run:src/|true|src/,src/a.ts,src/b.ts,src/c.ts", "plain:src/d.ts|false|src/d.ts"]);
    expect(shapeOf(GitFileSegment.of([a, b, c, d], new Set([keyOf(a)]), 2))).toEqual(["plain:src/a.ts|false|src/a.ts", "run:src/b.ts|true|src/b.ts,src/c.ts,src/d.ts"]);
  });

  it("gives no segment to an empty list", () => {
    expect(GitFileSegment.of([], new Set(), 4)).toEqual([]);
  });
});
