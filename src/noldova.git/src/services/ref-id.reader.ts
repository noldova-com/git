/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RefTarget } from "../models/ref-target.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

// What a ref names now, or null when there is no such ref, which an answer git couldn't give never passes for.
export class RefIdReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.lineOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, ref: string, signal?: AbortSignal): Promise<RefTarget | null> {
    const gitArguments = new GitArguments([...Resources.refIdArguments, ref]);
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, RefIdReader.LIMITS, signal));
    const errors = result.errors.toString(Resources.utf8Encoding);
    // Git only warns of a ref it can't read, and leaves it out.
    if (result.exit.code !== 0 || result.isTruncated || (result.output.length === 0 && errors.length > 0))
      throw new GitFailedException(Resources.forEachRefCommand, { text: errors, source: UntrustedSource.Repository });
    for (const line of result.output.toString(Resources.utf8Encoding).split(Resources.lineEnd)) {
      const [name, id = "", peeled = ""] = line.split(Resources.nulCharacter);
      if (name === ref)
        return new RefTarget(ref, id, peeled.length === 0 ? null : peeled);
    }
    return null;
  }
}
