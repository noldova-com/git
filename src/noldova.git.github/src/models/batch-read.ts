/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { BranchPullRequest, HostCheck, type HostItem, HostPullRequestBatchEntry, PullRequestReadFailure, ReviewDecision } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";
import { CheckRunState } from "./check-run-state.ts";
import type { GitHubRepository } from "./github-repository.ts";
import { GraphItem } from "./graph-item.ts";

export class BatchRead {
  private readonly checks: HostCheck[] = [];
  private pullRequest: HostItem | null = null;
  private decision: ReviewDecision | null = null;
  private entry: HostPullRequestBatchEntry | null = null;
  private pages: number = 0;

  public readonly repository: GitHubRepository;
  public readonly branch: string | null;
  public number: number | null;
  public headCommit: string | null = null;
  public cursor: string | null = null;

  public constructor(repository: GitHubRepository, number: number | null, branch: string | null) {
    this.repository = repository;
    this.number = number;
    this.branch = branch;
  }

  public get answer(): HostPullRequestBatchEntry {
    return this.entry ?? HostPullRequestBatchEntry.answered(new BranchPullRequest(this.pullRequest, this.checks, this.decision));
  }

  public get isPending(): boolean {
    return Object.isNull(this.entry) && (Object.isNull(this.pullRequest) || !Object.isNull(this.cursor));
  }

  public get isUnnumbered(): boolean {
    return Object.isNull(this.entry) && Object.isNull(this.number);
  }

  public fail(failure: PullRequestReadFailure, rateLimitedUntil: number | null = null): void {
    this.entry = HostPullRequestBatchEntry.failed(failure, rateLimitedUntil);
  }

  public takeNumber(repository: JsonReader): void {
    const owner: string = BatchRead.loginOf(repository.readObject(Resources.ownerField));
    const listed: JsonReader = repository.readObject(Resources.graphPullRequestsField);
    const own: JsonReader | undefined = listed.readObjectArray(Resources.graphNodesField)
      .find(t => BatchRead.isOwnedBy(t.readNullableObject(Resources.graphHeadOwnerField), owner));
    this.cursor = Object.isUndefined(own) ? BatchRead.nextOf(listed) : null;
    if (!Object.isUndefined(own))
      this.number = own.readInteger(Resources.numberField);
    else if (Object.isNull(this.cursor))
      this.entry = HostPullRequestBatchEntry.answered(new BranchPullRequest(null, []));
    else if (++this.pages === Resources.graphBranchPages)
      this.fail(PullRequestReadFailure.Unavailable);
  }

  public takePullRequest(repository: JsonReader): void {
    const pull: JsonReader = repository.readObject(Resources.graphPullRequestField);
    this.pullRequest = GraphItem.pullRequestOf(this.repository.referenceOf(pull.readInteger(Resources.numberField)), pull);
    this.decision = BatchRead.decisionOf(pull);
    this.headCommit = pull.readString(Resources.graphHeadCommitField);
    for (const last of pull.readObject(Resources.commitsField).readObjectArray(Resources.graphNodesField))
      this.takeChecks(last.readObject(Resources.commitField));
  }

  public takeMoreChecks(repository: JsonReader): void {
    this.takeChecks(repository.readObject(Resources.graphObjectField));
  }

  private takeChecks(commit: JsonReader): void {
    this.cursor = null;
    const rollup: JsonReader | null = commit.readNullableObject(Resources.graphRollupField);
    if (Object.isNull(rollup))
      return;
    const contexts: JsonReader = rollup.readObject(Resources.graphContextsField);
    for (const run of contexts.readObjectArray(Resources.graphNodesField))
      if (run.readString(Resources.graphTypeField) === Resources.graphCheckRunType)
        this.checks.push(new HostCheck(run.readNonBlankString(Resources.nameField), CheckRunState.of(run),
          run.readNullableString(Resources.graphPermalinkField)));
    this.cursor = BatchRead.nextOf(contexts);
  }

  private static nextOf(list: JsonReader): string | null {
    const page: JsonReader = list.readObject(Resources.graphPageField);
    return page.readBoolean(Resources.graphHasNextField) ? page.readString(Resources.graphCursorField) : null;
  }

  private static isOwnedBy(headOwner: JsonReader | null, owner: string): boolean {
    return !Object.isNull(headOwner) && BatchRead.loginOf(headOwner) === owner;
  }

  private static loginOf(owner: JsonReader): string {
    return owner.readString(Resources.loginField).toLowerCase();
  }

  private static decisionOf(pull: JsonReader): ReviewDecision {
    const verdicts: readonly string[] = pull.readObject(Resources.graphReviewsField).readObjectArray(Resources.graphNodesField)
      .filter(t => !Object.isNull(t.readNullableObject(Resources.authorField))
        && Resources.reviewerAssociations.includes(t.readString(Resources.graphAssociationField)))
      .map(t => t.readString(Resources.stateField));
    return verdicts.includes(Resources.changesRequestedReview) ? ReviewDecision.ChangesRequested
      : verdicts.includes(Resources.approvedReview) ? ReviewDecision.Approved : ReviewDecision.Waiting;
  }
}
