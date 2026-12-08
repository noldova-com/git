/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { FileState } from "@noldova/git.protocol";

import { GitFileGroupKind } from "../../src/app/enums/git-file-group-kind.ts";
import { GitFileItem } from "../../src/app/models/git-file-item.ts";
import { GitFileRow } from "../../src/app/models/git-file-row.ts";
import type { GitFileSegment } from "../../src/app/models/git-file-segment.ts";
import { GitFixtures } from "./git-fixtures.fixture.ts";

export class GitFileSegments {
  public static fileOf(path: string): GitFileItem {
    return new GitFileItem(path, "", path, new GitFileRow(GitFileGroupKind.Changes, GitFixtures.entry(path, FileState.Unmodified, FileState.Modified)), 1);
  }

  public static keyOf(item: GitFileItem): string {
    return item.row?.key ?? "";
  }

  // Each segment as its key, whether it is drawn only near the screen, and its lines' keys.
  public static shapeOf(segments: readonly GitFileSegment[]): readonly string[] {
    return segments.map(t => `${t.key}|${t.isVirtual}|${t.items.map(u => u.key).join(",")}`);
  }
}
