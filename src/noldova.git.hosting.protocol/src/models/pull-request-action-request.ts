/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { MergeMethod } from "../enums/merge-method.ts";
import { PullRequestAction } from "../enums/pull-request-action.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";
import { HostReference } from "./host-reference.ts";
import { MergeRule } from "./merge-rule.ts";

export class PullRequestActionRequest {
  private static readonly FIELDS: readonly string[] = [
    Resources.pullRequestField, Resources.commitIdField, Resources.baseBranchField, Resources.actionField, Resources.commentField, Resources.mergeMethodField,
    Resources.skippedRulesField, Resources.accountIdField];
  private static readonly ACTIONS: readonly PullRequestAction[] = Object.values(PullRequestAction);
  private static readonly METHODS: readonly MergeMethod[] = Object.values(MergeMethod);

  public readonly pullRequest: HostReference;
  public readonly commitId: string;
  public readonly baseBranch: string;
  public readonly action: PullRequestAction;
  public readonly comment: string | null;
  public readonly mergeMethod: MergeMethod | null;
  public readonly skippedRules: readonly MergeRule[];
  public readonly accountId: string | null;

  public constructor(pullRequest: HostReference, commitId: string, baseBranch: string, action: PullRequestAction, comment: string | null = null,
    mergeMethod: MergeMethod | null = null, skippedRules: readonly MergeRule[] = [], reader?: JsonReader, accountId: string | null = null) {
    FieldCheck.requireCommit(commitId, Resources.commitIdField, reader);
    FieldCheck.requireText(baseBranch, Resources.baseBranchField, reader);
    if ((action === PullRequestAction.RequestChanges) === Object.isNull(comment))
      FieldCheck.fail(Resources.commentField, Resources.actionCommentExpected, reader);
    if (!Object.isNull(comment)) {
      FieldCheck.requireText(comment, Resources.commentField, reader);
      if (comment.length > Resources.maximumCommentLength)
        FieldCheck.fail(Resources.commentField, Resources.commentLengthExpected, reader);
    }
    if ((action === PullRequestAction.Merge) === Object.isNull(mergeMethod))
      FieldCheck.fail(Resources.mergeMethodField, Resources.actionMergeMethodExpected, reader);
    if (action !== PullRequestAction.Merge && skippedRules.length > 0)
      FieldCheck.fail(Resources.skippedRulesField, Resources.skippedRulesExpected, reader);
    MergeRule.requireEachOnce(skippedRules, Resources.skippedRulesField, reader);
    if (!Object.isNull(accountId))
      FieldCheck.requireText(accountId, Resources.accountIdField, reader);

    this.pullRequest = pullRequest;
    this.commitId = commitId;
    this.baseBranch = baseBranch;
    this.action = action;
    this.comment = comment;
    this.mergeMethod = mergeMethod;
    this.skippedRules = [...skippedRules];
    this.accountId = accountId;
  }

  public static fromJson(value: unknown, path?: string): PullRequestActionRequest {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, PullRequestActionRequest.FIELDS);
    const pullRequest = reader.readObject(Resources.pullRequestField);
    return new PullRequestActionRequest(HostReference.fromJson(pullRequest.toJson(), pullRequest.path), reader.readString(Resources.commitIdField),
      reader.readString(Resources.baseBranchField), reader.readOneOf(Resources.actionField, PullRequestActionRequest.ACTIONS), reader.readNullableString(Resources.commentField),
      FieldCheck.readNullableMember(reader, Resources.mergeMethodField, PullRequestActionRequest.METHODS),
      reader.readObjectArray(Resources.skippedRulesField).map(t => MergeRule.fromJson(t.toJson(), t.path)), reader,
      reader.hasField(Resources.accountIdField) ? reader.readNullableString(Resources.accountIdField) : null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.pullRequestField]: this.pullRequest.toJson(), [Resources.commitIdField]: this.commitId, [Resources.baseBranchField]: this.baseBranch,
      [Resources.actionField]: this.action, [Resources.commentField]: this.comment, [Resources.mergeMethodField]: this.mergeMethod,
      [Resources.skippedRulesField]: this.skippedRules.map(t => t.toJson()),
      ...Object.isNull(this.accountId) ? {} : { [Resources.accountIdField]: this.accountId }
    };
  }
}
