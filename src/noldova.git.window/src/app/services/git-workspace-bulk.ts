/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ErrorHandler } from "@angular/core";
import "@noldova/context.core";
import { FailureCode, type GitBranches, GitBranchParams, type GitRemote, GitSeenRepository, type GitStatus } from "@noldova/git.protocol";

import { Resources } from "../../resources.ts";
import { GitBulkOutcome } from "../models/git-bulk-outcome.ts";
import { GitBulkResult } from "../models/git-bulk-result.ts";
import type { GitBulkTarget } from "../models/git-bulk-target.ts";
import { GitRepositorySummary } from "../models/git-repository-summary.ts";
import { GitWorkspaceOverview } from "../models/git-workspace-overview.ts";
import { GitRepositorySummaries } from "./git-repository-summaries.ts";
import { GitRuntimeClient } from "./git-runtime-client.ts";
import { GitViewStateService } from "./git-view-state.service.ts";

export class GitWorkspaceBulk {
  private readonly client: GitRuntimeClient;
  private readonly errors: ErrorHandler;

  public constructor(client: GitRuntimeClient, errors: ErrorHandler) {
    this.client = client;
    this.errors = errors;
  }

  // The targets with where each push goes now, which the question shows and its push then carries. One whose addresses can't be read has none and is skipped.
  public async readDestinationsAsync(targets: readonly GitBulkTarget[]): Promise<readonly GitBulkTarget[]> {
    const read: Map<GitBulkTarget, GitBulkTarget> = new Map();
    await GitRepositorySummaries.eachAsync(targets, async target => {
      const remote: GitRemote | null = target.status?.remote ?? null;
      if (Object.isNull(target.upstream) || Object.isNull(remote))
        return;
      try {
        read.set(target, target.withDestination(await this.client.pushDestinationAsync(target.folder, remote.name)));
      }
      catch (error) {
        if (!GitRuntimeClient.isFailure(error))
          this.errors.handleError(error);
      }
    });
    return targets.map(t => read.get(t) ?? t);
  }

  public pushAsync(targets: readonly GitBulkTarget[]): Promise<GitBulkResult> {
    return this.runAsync(targets, Resources.bulkPushMoved, async (target, status) => {
      if (Object.isNull(target.upstream))
        return Resources.bulkNoUpstream;
      if (Object.isNull(target.destination))
        return Resources.bulkAddressUnread;
      await this.client.pushAsync(target.folder, status.fingerprint, target.destination.id, GitSeenRepository.withRemoteOf(status));
      return null;
    });
  }

  public pullAsync(targets: readonly GitBulkTarget[]): Promise<GitBulkResult> {
    return this.runAsync(targets, Resources.bulkPullChanged, async (target, status) => {
      await this.client.pullAsync(target.folder, status.fingerprint, GitSeenRepository.withRemoteOf(status));
      return null;
    });
  }

  public createBranchAsync(targets: readonly GitBulkTarget[], name: string): Promise<GitBulkResult> {
    const isName: boolean = GitBranchParams.isBranchName(name);
    return this.runAsync(targets, Resources.bulkBaseChanged, async (target, status) => {
      if (!isName)
        return Resources.bulkBranchNameRefused;
      const branches: GitBranches = await this.client.branchesAsync(target.folder);
      if (branches.branches.includes(name))
        return Resources.formatBulkBranchExists(name);
      await this.client.createBranchAsync(target.folder, name, status.fingerprint, GitSeenRepository.of(status));
      return null;
    });
  }

  // Runs the action in each repository, four at a time. One the runtime refuses since it isn't as its row showed it anymore is skipped with the reason moved.
  private async runAsync(targets: readonly GitBulkTarget[], moved: string, work: (target: GitBulkTarget, status: GitStatus) => Promise<string | null>): Promise<GitBulkResult> {
    const skipped: Map<GitBulkTarget, string> = new Map();
    const failed: Map<GitBulkTarget, string> = new Map();
    await GitRepositorySummaries.eachAsync(targets, async target => {
      try {
        const reason: string | null = Object.isNull(target.status) ? moved : await work(target, target.status);
        if (!Object.isNull(reason))
          skipped.set(target, reason);
      }
      catch (error) {
        if (GitRuntimeClient.failureOf(error)?.code === FailureCode.Stale) {
          skipped.set(target, moved);
          return;
        }
        if (!GitRuntimeClient.isFailure(error))
          this.errors.handleError(error);
        failed.set(target, GitViewStateService.messageOf(error));
      }
    });
    const outcomesOf = (reasons: ReadonlyMap<GitBulkTarget, string>): readonly GitBulkOutcome[] => targets.flatMap(t => {
      const reason: string | undefined = reasons.get(t);
      return Object.isUndefined(reason) ? [] : [new GitBulkOutcome(t.repository, reason)];
    });
    return new GitBulkResult(targets.filter(t => !skipped.has(t) && !failed.has(t)).map(t => t.repository), outcomesOf(skipped), outcomesOf(failed));
  }
}
