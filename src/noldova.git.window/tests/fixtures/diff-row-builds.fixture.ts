/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type MockInstance, vi } from "vitest";

import { GitDiffRow } from "../../src/app/models/git-diff-row.ts";

export class DiffRowBuilds {
  private readonly builds: MockInstance<typeof GitDiffRow.rowsOf>;
  private built: () => void = () => undefined;

  public constructor() {
    const rowsOf: typeof GitDiffRow.rowsOf = GitDiffRow.rowsOf.bind(GitDiffRow);
    this.builds = vi.spyOn(GitDiffRow, "rowsOf").mockImplementation(file => {
      const rows: readonly GitDiffRow[] = rowsOf(file);
      this.built();
      return rows;
    });
  }

  public nextAsync(): Promise<void> {
    return new Promise(resolve => {
      this.built = resolve;
    });
  }

  public restore(): void {
    this.builds.mockRestore();
  }
}
