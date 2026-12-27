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
import type { HostItem, HostReference, HostSignIn } from "@noldova/git.hosting.protocol";

import { GitHubRepository } from "../models/github-repository.ts";
import type { SignedInAccount } from "../models/signed-in-account.ts";
import { Resources } from "../resources.ts";
import { GitHubAccess } from "./github-access.ts";
import { GitHubApi } from "./github-api.ts";
import { KeyringWait } from "./keyring-wait.ts";

interface IReferenceReads {
  readReferenceAsync(reference: HostReference, signal: AbortSignal): Promise<HostItem | null>;
}

interface IReferenceSignIn {
  readonly current: HostSignIn;
  readonly keptUnreadable: boolean;
}

interface IReferenceAccounts {
  readonly first: IReferenceSignIn;
  readonly restored: Promise<void>;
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
    const isRestored: boolean = await KeyringWait.untilAsync(this.accounts.restored, this.patience, signal);
    const repository: GitHubRepository | null = GitHubRepository.parse(host, path);
    if (Object.isNull(repository))
      throw GitHubApi.failure(FailureCode.InvalidParams, Resources.referencePathMessage);
    const item: HostItem | null = this.isSignedInOn(repository.host) ? await this.reads.readReferenceAsync(repository.referenceOf(number), signal) : null;
    if (!Object.isNull(item))
      return item;
    if (!isRestored)
      throw GitHubApi.failure(FailureCode.Unavailable, Resources.accessRestoringReason);
    if (!this.isSignedInOn(repository.host))
      throw GitHubApi.failure(FailureCode.Unauthorized, repository.host === Resources.host
        ? GitHubAccess.reasonOf(this.accounts.first.current.state, this.accounts.first.keptUnreadable) : Resources.referenceServerSignedOutReason);
    return null;
  }

  private isSignedInOn(host: string): boolean {
    return this.accounts.signedInOn(host).length > 0;
  }
}
