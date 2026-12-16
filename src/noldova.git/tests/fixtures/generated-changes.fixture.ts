/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";

import "@noldova/context.core";
import { LineKind } from "@noldova/git.protocol";

import type { CleanUps } from "./clean-ups.fixture.ts";
import { GeneratedFile } from "./generated-file.fixture.ts";
import { LinesWriting } from "./lines-writing.fixture.ts";
import type { RepositoryFixture } from "./repository.fixture.ts";

// Stages each change of a generated file alone, and unstages it again, in the files of every shape.
export class GeneratedChanges {
  private readonly template: RepositoryFixture;
  private readonly cleanUps: CleanUps;

  public constructor(template: RepositoryFixture, cleanUps: CleanUps) {
    this.template = template;
    this.cleanUps = cleanUps;
  }

  // Each file has its own repository, so the files run side by side. All end before the first failure is thrown, as the repositories go after it.
  public async checkAsync(mark: string, breaks: readonly string[], endsWithBreak: boolean): Promise<void> {
    const outcomes = await Promise.allSettled(GeneratedFile.shapes.map(t => this.checkFileAsync(new GeneratedFile(t, mark, breaks, endsWithBreak), mark)));

    for (const outcome of outcomes)
      if (outcome.status === "rejected")
        throw outcome.reason;
  }

  private async checkFileAsync(file: GeneratedFile, mark: string): Promise<void> {
    const writing = await LinesWriting.createAsync(this.template, this.cleanUps);
    await writing.repository.runGitAsync(["config", "core.autocrlf", "false"]);
    await writing.commitAsync(file.name, file.original);
    await writing.repository.writeAsync(file.name, file.modified);
    // Each change ends with the index back at the original text, so this diff stays the one to choose from.
    const hunks = await writing.shownAsync(file.name, false);

    for (const change of file.changes) {
      const { originalStart, originalEnd, modifiedStart, modifiedEnd } = file.linesOf(change, false);
      // To git, a last line that comes or goes with no break at the file's end changes the line before it too,
      // and a first one in a file with a byte order mark the line after it.
      const isOneSided = originalStart === originalEnd || modifiedStart === modifiedEnd;
      const before = Number(isOneSided && change === file.changes.at(-1));
      const after = Number(isOneSided && change === 0 && mark !== "");
      const chosen = hunks.flatMap(t => t.lines).flatMap(({ kind, oldNumber, newNumber }, index) => kind !== LineKind.Context && (
        (!Object.isNull(oldNumber) && oldNumber > originalStart - before && oldNumber <= originalEnd + after)
        || (!Object.isNull(newNumber) && newNumber > modifiedStart - before && newNumber <= modifiedEnd + after)) ? [index] : []);
      await writing.writeAsync(file.name, chosen, false, hunks);
      const staged = await writing.indexAsync(file.name);
      const shown = await writing.shownAsync(file.name, true);
      const all = shown.flatMap(t => t.lines).flatMap((t, index) => t.kind === LineKind.Added || t.kind === LineKind.Removed ? [index] : []);
      await writing.writeAsync(file.name, all, true, shown);

      assert.deepEqual([staged, await writing.indexAsync(file.name)], [file.withOnly(change), file.original], `${file.name}, change ${change}`);
    }
  }
}
