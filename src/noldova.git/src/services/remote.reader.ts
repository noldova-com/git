/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { createHash } from "node:crypto";

import "@noldova/context.core";
import { type GitRemote, UntrustedSource } from "@noldova/git.protocol";

import { GitFailedException } from "../exceptions/git-failed.exception.ts";
import { GitArguments } from "../models/git-arguments.ts";
import { ProgramLimits } from "../models/program-limits.ts";
import { ProgramRun } from "../models/program-run.ts";
import { RemoteAddresses } from "../models/remote-addresses.ts";
import { RemoteUrl } from "../models/remote-url.ts";
import { Resources } from "../resources.ts";
import type { ProgramRunner } from "./program-runner.ts";

export class RemoteReader {
  private static readonly LIMITS: ProgramLimits = new ProgramLimits(Resources.configOutputBytes, Resources.gitReadMilliseconds);
  private static readonly ARGUMENTS: GitArguments = new GitArguments(Resources.remoteConfigArguments);
  private readonly runner: ProgramRunner;

  public constructor(runner: ProgramRunner) {
    this.runner = runner;
  }

  public async readAsync(top: string, branch: string | null, signal?: AbortSignal): Promise<GitRemote | null> {
    const output: string | null = await this.readConfigAsync(top, signal);
    return Object.isNull(output) ? null : this.readChosenAsync(top, output, RemoteReader.choose(output, branch), signal);
  }

  public async readNamedAsync(top: string, name: string, signal?: AbortSignal): Promise<GitRemote | null> {
    const output: string | null = await this.readConfigAsync(top, signal);
    return Object.isNull(output) ? null : this.readChosenAsync(top, output, name, signal);
  }

  public async readNamedUserAsync(top: string, name: string, signal?: AbortSignal): Promise<string | null> {
    const output: string | null = await this.readConfigAsync(top, signal);
    const configured: string | undefined = Object.isNull(output) ? undefined : RemoteReader.urlsOf(output).get(name);
    return Object.isUndefined(configured) ? null : RemoteUrl.userOf(RemoteReader.firstOf(await this.readUrlsAsync(top, name, configured, signal)));
  }

  // The addresses a fetch and a push go to, with the mark a status has of the same ones, or null when the name has none. A failed read fails here, since a command gets them.
  public async readAddressesAsync(top: string, name: string, signal?: AbortSignal): Promise<RemoteAddresses | null> {
    const output: string | null = await this.readConfigAsync(top, signal);
    if (Object.isNull(output) || !RemoteReader.urlsOf(output).has(name))
      return null;
    const readAsync = async (values: readonly string[]): Promise<Buffer> => {
      const result = await this.runner.runAsync(ProgramRun.readGit(new GitArguments([...values, name]), top, RemoteReader.LIMITS, signal));
      if (result.exit.code !== 0 || result.isTruncated)
        throw new GitFailedException(Resources.remoteCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
      return result.output;
    };
    const fetches: Buffer = await readAsync(Resources.remoteUrlArguments);
    const pushes: Buffer = RemoteReader.pushSettingsOf(name, output).length === 0 ? fetches : await readAsync(Resources.pushUrlsArguments);
    return new RemoteAddresses(fetches, pushes,
      RemoteReader.locationOf(name, fetches.toString(Resources.utf8Encoding), pushes.toString(Resources.utf8Encoding), output));
  }

  private async readChosenAsync(top: string, output: string, name: string | null, signal?: AbortSignal): Promise<GitRemote | null> {
    const configured: string | undefined = Object.isNull(name) ? undefined : RemoteReader.urlsOf(output).get(name);
    if (Object.isNull(name) || Object.isUndefined(configured))
      return null;
    const urls: string = await this.readUrlsAsync(top, name, configured, signal);
    const pushes: string = RemoteReader.pushSettingsOf(name, output).length === 0 ? urls
      : await this.readUrlsAsync(top, name, configured, signal, Resources.pushUrlsArguments);
    return RemoteUrl.toRemote(name, RemoteReader.firstOf(urls), RemoteReader.locationOf(name, urls, pushes, output));
  }

  private async readConfigAsync(top: string, signal?: AbortSignal): Promise<string | null> {
    const result = await this.runner.runAsync(ProgramRun.readGit(RemoteReader.ARGUMENTS, top, RemoteReader.LIMITS, signal));
    if (result.exit.code === Resources.configNotFoundExitCode)
      return null;
    if (result.exit.code !== 0 || result.isTruncated)
      throw new GitFailedException(Resources.configCommand, { text: result.errors.toString(Resources.utf8Encoding), source: UntrustedSource.Repository });
    return result.output.toString(Resources.utf8Encoding);
  }

  // Every address git has for the remote after insteadOf, a line each; a fetch takes the first.
  private async readUrlsAsync(top: string, name: string, configured: string, signal?: AbortSignal,
    values: readonly string[] = Resources.remoteUrlArguments): Promise<string> {
    const result = await this.runner.runAsync(ProgramRun.readGit(new GitArguments([...values, name]), top, RemoteReader.LIMITS, signal));
    return result.exit.code !== 0 || result.isTruncated ? configured : result.output.toString(Resources.utf8Encoding);
  }

  // Where a fetch and a push go, and the settings that send a push elsewhere. They may hold a password, so only their hash leaves.
  private static locationOf(name: string, urls: string, pushes: string, output: string): string {
    return createHash(Resources.digestAlgorithm).update(JSON.stringify([name, urls, pushes, RemoteReader.pushSettingsOf(name, output)])).digest(Resources.hexEncoding);
  }

  // Without any of these a push goes where a fetch does.
  private static pushSettingsOf(name: string, output: string): readonly string[] {
    return output.split(Resources.recordSeparator).filter(t => {
      const key: string = RemoteReader.keyOf(t);
      return key === Resources.formatPushUrlKey(name) || key.startsWith(Resources.urlKeyPrefix);
    });
  }

  private static firstOf(urls: string): string {
    return urls.split(Resources.lineEnd, 1).join("").replace(Resources.lineEndPattern, "");
  }

  private static choose(output: string, branch: string | null): string | null {
    const names: readonly string[] = [...RemoteReader.urlsOf(output).keys()];
    const named: string | null = Object.isNull(branch) ? null : RemoteReader.valueOf(output, Resources.formatBranchRemoteKey(branch));
    const chosen: string | undefined = names.find(t => t === named) ?? (names.length === 1 ? names[0] : undefined);
    return chosen ?? null;
  }

  private static urlsOf(output: string): ReadonlyMap<string, string> {
    const urls = new Map<string, string>();
    for (const record of output.split(Resources.recordSeparator)) {
      const key: string = RemoteReader.keyOf(record);
      const name: string = key.slice(Resources.remoteKeyPrefix.length, -Resources.urlKeySuffix.length);
      if (key.startsWith(Resources.remoteKeyPrefix) && key.endsWith(Resources.urlKeySuffix) && !urls.has(name))
        urls.set(name, record.slice(key.length + 1));
    }
    return urls;
  }

  private static valueOf(output: string, key: string): string | null {
    const record: string | undefined = output.split(Resources.recordSeparator).findLast(t => RemoteReader.keyOf(t) === key);
    return Object.isUndefined(record) ? null : record.slice(key.length + 1);
  }

  private static keyOf(record: string): string {
    const line: number = record.indexOf(Resources.lineEnd);
    return line < 0 ? "" : record.slice(0, line);
  }
}
