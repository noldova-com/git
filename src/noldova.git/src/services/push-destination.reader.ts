/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";

import { GitPushDestination, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RemoteUrl } from "../models/remote-url.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class PushDestinationReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.configOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  // Git names every address it would push to, after pushurl, insteadOf and pushInsteadOf. They may hold a password, so only their hash and what can be shown of each leave.
  public async readAsync(top: string, remote: string, signal?: AbortSignal): Promise<GitPushDestination> {
    const addresses = await this.readAddressesAsync(top, remote, signal);
    return new GitPushDestination(PushDestinationReader.markOf(remote, addresses), undefined,
      addresses.toString(Resources.utf8Encoding).split(Resources.lineEnd).slice(0, -1).map(t => RemoteUrl.placeOf(t)));
  }

  public static markOf(remote: string, addresses: Buffer): string {
    return createHash(Resources.digestAlgorithm).update(remote).update(Resources.recordSeparator).update(addresses).digest(Resources.hexEncoding);
  }

  private async readAddressesAsync(top: string, remote: string, signal?: AbortSignal): Promise<Buffer> {
    const gitArguments = new GitArguments([...Resources.pushUrlsArguments, remote]);
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, PushDestinationReader.LIMITS, signal));
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(Resources.remoteCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return result.output;
  }
}
