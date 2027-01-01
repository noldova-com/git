/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type GitRemote, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { PushDestinationMovedException } from "../exceptions/push-destination-moved.exception.ts";
import { StatusMovedException } from "../exceptions/status-moved.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import type { RemoteAddresses } from "../models/remote-addresses.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";
import { PushDestinationReader } from "./push-destination.reader.ts";
import { RemoteReader } from "./remote.reader.ts";

/** Names the addresses a remote has now to one run of git, so a change of the remote's settings after that doesn't send the run elsewhere. */
export class RemoteBinding {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.configOutputBytes, Resources.gitReadMilliseconds);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  // The remote is the status's the write runs on: its mark is of the addresses it had then, and only those go to git.
  public async fetchAsync(top: string, remote: GitRemote, signal?: AbortSignal): Promise<Readonly<Record<string, string>>> {
    const { fetches } = await this.readAsync(top, remote, signal);
    return await this.bindAsync(top, new GitArguments([...Resources.remoteUrlArguments, remote.name]), Resources.formatUrlKey(remote.name), fetches, signal);
  }

  // The mark is of the destination the person saw, or null for a push whose destination wasn't shown.
  public async pushAsync(top: string, remote: GitRemote, mark: string | null, signal?: AbortSignal): Promise<Readonly<Record<string, string>>> {
    const { pushes } = await this.readAsync(top, remote, signal);
    if (!Object.isNull(mark) && PushDestinationReader.markOf(remote.name, pushes) !== mark)
      throw new PushDestinationMovedException();
    return await this.bindAsync(top, new GitArguments([...Resources.pushUrlsArguments, remote.name]), Resources.formatPushUrlKey(remote.name), pushes, signal);
  }

  // The remote keeps its name, which hooks, the credential helper and the branches it tracks need. An empty address first drops those of the settings' files, which
  // git knows from 2.46 on; an older git takes the addresses only where the files hold none of that kind. Git is asked whether the run would go to exactly these
  // addresses, since insteadOf can change one again. Where it answers that it wouldn't, git looks them up itself, as it always did, right after the status was
  // compared; where it doesn't answer, nothing is known and the write is refused.
  private async bindAsync(top: string, gitArguments: GitArguments, key: string, addresses: Buffer, signal?: AbortSignal): Promise<Readonly<Record<string, string>>> {
    const values = addresses.toString(Resources.utf8Encoding).split(Resources.lineEnd).slice(0, -1).map(t => t.replace(Resources.lineEndPattern, ""));
    for (const named of [["", ...values], values]) {
      const variables = Resources.formatSettingsVariables(named.map(t => [key, t] as const));
      const result = await this.runner.runAsync(ProgramRun.readGit(gitArguments, top, RemoteBinding.LIMITS, signal).withVariables(variables));
      if (result.exit.code !== 0 || result.isTruncated)
        throw new GitFailedException(Resources.remoteCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
      if (result.output.equals(addresses))
        return variables;
    }

    return {};
  }

  private async readAsync(top: string, remote: GitRemote, signal?: AbortSignal): Promise<RemoteAddresses> {
    const addresses = await new RemoteReader(this.runner).readAddressesAsync(top, remote.name, signal);
    if (Object.isNull(addresses) || addresses.location !== remote.location)
      throw new StatusMovedException();
    return addresses;
  }
}
