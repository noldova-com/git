/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import { UntrustedSource } from "@noldova/git.protocol";

import { ContentMissingException } from "../exceptions/content-missing.exception.ts";
import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { FileText } from "../models/file-text.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class BlobReader {
  private static readonly SETTING_LIMITS: ProgramLimits = new ProgramLimits(Resources.configOutputBytes, Resources.gitReadMilliseconds);
  private static readonly PARTIAL_CLONE: GitArguments = new GitArguments(Resources.partialCloneArguments);
  private readonly runner: ProgramRunner;
  private readonly limits: ProgramLimits;

  public constructor(runner: ProgramRunner, limits: ProgramLimits) {
    this.runner = runner;
    this.limits = limits;
  }

  // Reads a blob's text, or null for one past the limit or that isn't text.
  public async readTextAsync(top: string, id: string, signal?: AbortSignal): Promise<string | null> {
    const result = await this.runner.runAsync(ProgramRun.readGit(new GitArguments(Resources.blobArguments).withRevisions([id]), top, this.limits, signal));
    if (result.isTruncated)
      return null;
    if (result.exit.code === 0)
      return FileText.decode(result.output);
    const output = { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository };
    // git says the same of a blob a partial clone left out and of one a damaged repository lost, so the repository's settings tell which.
    if (Resources.blobUnreadablePattern.test(output.text) && await this.isPartialCloneAsync(top, signal))
      throw new ContentMissingException(output);
    throw new GitFailedException(Resources.catFileCommand, output);
  }

  private async isPartialCloneAsync(top: string, signal?: AbortSignal): Promise<boolean> {
    const result = await this.runner.runAsync(ProgramRun.readGit(BlobReader.PARTIAL_CLONE, top, BlobReader.SETTING_LIMITS, signal));
    return result.exit.code === 0 && result.output.toString(Resources.utf8Encoding).split(Resources.nulCharacter).some(t => BlobReader.namesPromisor(t));
  }

  // A remote's promisor setting counts unless git reads it as false, and the extension and a remote's filter count as they are.
  private static namesPromisor(record: string): boolean {
    const [key = "", value] = record.split(Resources.lineEnd, 2);
    return key.length > 0 && !(key.endsWith(Resources.promisorSuffix) && value === Resources.configFalse);
  }
}
