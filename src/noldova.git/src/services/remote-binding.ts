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
import { PushDestinationMovedException } from "../exceptions/push-destination-moved.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { PushDestinationReader } from "./push-destination.reader.ts";

/** Names the addresses a remote has now to one run of git, so a change of the remote's settings after that doesn't send the run elsewhere. */
export class RemoteBinding {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.configOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async fetchAsync(top: string, remote: string, signal?: AbortSignal): Promise<Readonly<Record<string, string>>> {
    return await this.bindAsync(top, new GitArguments([...Resources.remoteUrlArguments, remote]), Resources.formatUrlKey(remote), null, signal);
  }

  // The mark is of the destination the person saw, or null for a push whose destination wasn't shown.
  public async pushAsync(top: string, remote: string, mark: string | null, signal?: AbortSignal): Promise<Readonly<Record<string, string>>> {
    return await this.bindAsync(top, new GitArguments([...Resources.pushUrlsArguments, remote]), Resources.formatPushUrlKey(remote),
      addresses => {
        if (!Object.isNull(mark) && PushDestinationReader.markOf(remote, addresses) !== mark)
          throw new PushDestinationMovedException();
      }, signal);
  }

  // The remote keeps its name, which hooks, the credential helper and the branches it tracks need. An empty address first drops those of the settings' files, which
  // git knows from 2.46 on; an older git takes the addresses only where the files hold none of that kind. Git is asked whether the run would go to exactly these
  // addresses, since insteadOf can change one again. Where it wouldn't, git looks them up itself, as it always did, after the last look at the repository.
  private async bindAsync(top: string, gitArguments: GitArguments, key: string, compare: ((addresses: Buffer) => void) | null,
    signal?: AbortSignal): Promise<Readonly<Record<string, string>>> {
    const addresses = await this.readAsync(top, gitArguments, signal);
    compare?.(addresses);
    const values = addresses.toString(Resources.utf8Encoding).split(Resources.lineEnd).slice(0, -1).map(t => t.replace(Resources.lineEndPattern, ""));
    for (const named of [["", ...values], values]) {
      const variables = Resources.formatSettingsVariables(named.map(t => [key, t] as const));
      const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, RemoteBinding.LIMITS, signal).withVariables(variables));
      if (result.exit.code === 0 && result.output.equals(addresses))
        return variables;
    }

    return {};
  }

  private async readAsync(top: string, gitArguments: GitArguments, signal?: AbortSignal): Promise<Buffer> {
    const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, RemoteBinding.LIMITS, signal));
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(Resources.remoteCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return result.output;
  }
}
