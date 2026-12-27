/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { FailureCode } from "@noldova/desktop.protocol";
import type { IGitHubReferences } from "@noldova/git.github.protocol";
import type { HostItem, HostReference } from "@noldova/git.hosting.protocol";

import { GitHubRepository } from "../models/github-repository.ts";
import type { SignedInAccount } from "../models/signed-in-account.ts";
import { Resources } from "../resources.ts";
import { GitHubApi } from "./github-api.ts";
import { KeyringWait } from "./keyring-wait.ts";

interface IReferenceReads {
  readReferenceAsync(reference: HostReference, signal: AbortSignal): Promise<HostItem | null>;
}

interface IReferenceAccounts {
  readonly restored: Promise<void>;
  readonly isRestoring: boolean;
  signedInOn(host: string): readonly SignedInAccount[];
}

export class GitHubReferenceReader implements IGitHubReferences {
  private readonly reads: IReferenceReads;
  private readonly accounts: IReferenceAccounts;
  private readonly patience: number;

  public constructor(reads: IReferenceReads, accounts: IReferenceAccounts, patience: number = Resources.keyringPatience) {
    this.reads = reads;
    this.accounts = accounts;
    this.patience = patience;
  }

  public async readAsync(host: string, path: string, number: number, signal: AbortSignal): Promise<HostItem | null> {
    await KeyringWait.untilAsync(this.accounts.restored, this.patience, signal);
    const repository: GitHubRepository | null = GitHubRepository.parse(host, path);
    if (Object.isNull(repository))
      return null;
    if (this.accounts.signedInOn(repository.host).length > 0)
      return await this.reads.readReferenceAsync(repository.referenceOf(number), signal);
    if (this.accounts.isRestoring)
      throw GitHubApi.failure(FailureCode.Unavailable, Resources.accessRestoringReason);
    return null;
  }
}
