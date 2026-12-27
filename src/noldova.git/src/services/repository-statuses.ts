/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { GitBranchParams, GitCommitDetailParams, GitFolderParams, type GitRemote, GitRepositories, type GitStatus } from "@noldova/git.protocol";

import type { RepositoryFolders } from "../models/repository-folders.ts";
import type { KeyQueue } from "./key-queue.ts";
import { MethodFailures } from "./method-failures.ts";
import type { PushedMessagesReader } from "./pushed-messages.reader.ts";
import type { RemoteReader } from "./remote.reader.ts";
import type { RepositoryReader } from "./repository.reader.ts";
import type { StatusReader } from "./status.reader.ts";

export class RepositoryStatuses extends GitRepositories {
  private readonly repositories: RepositoryReader;
  private readonly statuses: StatusReader;
  private readonly remotes: RemoteReader;
  private readonly messages: PushedMessagesReader;
  private readonly reads: KeyQueue;

  public constructor(repositories: RepositoryReader, statuses: StatusReader, remotes: RemoteReader, messages: PushedMessagesReader, reads: KeyQueue) {
    super();
    this.repositories = repositories;
    this.statuses = statuses;
    this.remotes = remotes;
    this.messages = messages;
    this.reads = reads;
  }

  public async readStatusAsync(folder: string, signal: AbortSignal): Promise<GitStatus> {
    try {
      const params = new GitFolderParams(folder);
      const folders: RepositoryFolders = await this.repositories.readAsync(params.folder);
      return await this.reads.runAsync(folders.top, () => this.statuses.readAsync(folders, signal));
    } catch (error) {
      throw MethodFailures.toMethodFailure(error);
    }
  }

  public async readRemoteAsync(folder: string, name: string, signal: AbortSignal): Promise<GitRemote | null> {
    try {
      const params = new GitFolderParams(folder);
      const folders: RepositoryFolders = await this.repositories.readAsync(params.folder);
      return await this.reads.runAsync(folders.top, () => this.remotes.readNamedAsync(folders.top, name, signal));
    } catch (error) {
      throw MethodFailures.toMethodFailure(error);
    }
  }

  public async readRemoteUserAsync(folder: string, name: string, signal: AbortSignal): Promise<string | null> {
    try {
      const params = new GitFolderParams(folder);
      const folders: RepositoryFolders = await this.repositories.readAsync(params.folder);
      return await this.reads.runAsync(folders.top, () => this.remotes.readNamedUserAsync(folders.top, name, signal));
    } catch (error) {
      throw MethodFailures.toMethodFailure(error);
    }
  }

  public async readPushedMessagesAsync(folder: string, remote: string, branch: string, commit: string, signal: AbortSignal,
    previous: string | null = null): Promise<readonly string[] | null> {
    try {
      const { id } = new GitCommitDetailParams(folder, commit);
      const before = previous === null ? null : new GitCommitDetailParams(folder, previous).id;
      const { name: source } = new GitBranchParams(folder, remote, id);
      const { name } = new GitBranchParams(folder, branch, id);
      const folders: RepositoryFolders = await this.repositories.readAsync(folder);
      return await this.reads.runAsync(folders.top, () => this.messages.readAsync(folders.top, source, name, id, before, signal));
    } catch (error) {
      throw MethodFailures.toMethodFailure(error);
    }
  }
}
