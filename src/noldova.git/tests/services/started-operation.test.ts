/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, test } from "vitest";

import "@noldova/context.core";
import { ProcessExit } from "@noldova/desktop.runtime";
import { OperationKind, UntrustedSource } from "@noldova/git.protocol";

import { OperationLeftException } from "../../src/exceptions/operation-left.exception.ts";
import { RepositoryMovedException } from "../../src/exceptions/repository-moved.exception.ts";
import { ProgramLimits } from "../../src/models/program-limits.ts";
import { ProgramResult } from "../../src/models/program-result.ts";
import type { ProgramRun } from "../../src/models/program-run.ts";
import { RepositoryFolders } from "../../src/models/repository-folders.ts";
import { Resources } from "../../src/resources.ts";
import { ProgramRunner } from "../../src/services/program-runner.ts";
import { StartedOperation } from "../../src/services/started-operation.ts";

class AbortRunner extends ProgramRunner {
  private readonly onAbort: () => Promise<unknown>;
  public readonly started: string[] = [];

  public constructor(onAbort: () => Promise<unknown>) {
    super({ startProcessAsync: () => Promise.reject(new Error("No program runs here.")) });
    this.onAbort = onAbort;
  }

  public override async runAsync(run: ProgramRun): Promise<ProgramResult> {
    await run.compare?.();
    this.started.push(run.arguments.join(" "));
    await this.onAbort();
    return new ProgramResult(new ProcessExit(0, null), Buffer.alloc(0), Buffer.alloc(0), false);
  }
}

describe("StartedOperation", () => {
  const output = { text: "Not committing merge; use 'git commit' to complete the merge.\n", source: UntrustedSource.Repository };
  let gitFolder: string;
  let mergeHead: string;

  beforeEach(async () => {
    gitFolder = await mkdtemp(path.join(tmpdir(), "noldova-git-test-"));
    mergeHead = path.join(gitFolder, "MERGE_HEAD");
  });

  afterEach(async () => {
    await rm(gitFolder, { recursive: true, force: true });
  });

  const removeAsync = async (): Promise<void> => await rm(mergeHead);
  const endAsync = async (onAbort: () => Promise<unknown>, isOwn: boolean = true, signal?: AbortSignal): Promise<readonly [unknown, readonly string[]]> => {
    const runner = new AbortRunner(onAbort);
    const operation = new StartedOperation(runner, new RepositoryFolders(gitFolder, gitFolder, gitFolder), "merge", new ProgramLimits(1024, 1000), Resources.mergeStart,
      () => Promise.resolve(isOwn));
    const failure = await operation.endAsync(output, Number.MAX_SAFE_INTEGER, signal).then(() => null, (error: unknown) => error);
    return [failure instanceof OperationLeftException ? failure.message : failure, runner.started];
  };

  test("starts nothing when the command left nothing, and aborts what it left when that is its own", async () => {
    const none = await endAsync(removeAsync);
    await writeFile(mergeHead, "0123\n");

    assert.deepEqual([none, await endAsync(removeAsync)], [[null, []], [null, ["merge --abort"]]]);
  });

  test("leaves another program's operation as it is and names it, as it does one that is there after the abort", async () => {
    await writeFile(mergeHead, "0123\n");
    const text = Resources.formatOperationLeft("merge", OperationKind.Merge);

    assert.deepEqual([await endAsync(removeAsync, false), await endAsync(() => Promise.resolve())], [[text, []], [text, ["merge --abort"]]]);
  });

  test("says that it can't tell what is left when that can't be read, before the abort or after it, or when the abort can't run", async () => {
    const text = Resources.formatOperationLeft("merge", null);
    await writeFile(mergeHead, "0123\n");
    const failed = await endAsync(() => Promise.reject(new Error("git didn't start")));
    const after = await endAsync(async () => {
      await removeAsync();
      await mkdir(mergeHead);
    });

    assert.deepEqual([failed, after, await endAsync(removeAsync)], [[text, ["merge --abort"]], [text, ["merge --abort"]], [text, []]]);
  });

  test("passes on that the repository is another one by then, and a cancel", async () => {
    await writeFile(mergeHead, "0123\n");
    const [moved, cancelled] = [new RepositoryMovedException(gitFolder, true), new DOMException("cancelled", "AbortError")];

    const outcomes = [await endAsync(() => Promise.reject(moved)), await endAsync(() => Promise.reject(cancelled), true, AbortSignal.abort())];

    assert.deepEqual(outcomes.map(([failure]) => failure), [moved, cancelled]);
  });
});
