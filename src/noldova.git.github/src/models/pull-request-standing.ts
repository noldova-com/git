/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";
import { MergeMethod, MergeRule, MergeRuleKind, PullRequestActions, PullRequestBlock } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";
import { RequiredCheck } from "./required-check.ts";

export class PullRequestStanding {
  private static readonly METHODS: ReadonlyMap<MergeMethod, string> = new Map([[MergeMethod.Merge, Resources.graphMergeAllowedField],
    [MergeMethod.Squash, Resources.graphSquashAllowedField], [MergeMethod.Rebase, Resources.graphRebaseAllowedField]]);

  private readonly pages: readonly JsonReader[];
  private readonly repository: JsonReader;
  private readonly pull: JsonReader;
  private readonly rules: readonly JsonReader[];

  public constructor(repository: JsonReader, before: PullRequestStanding | null = null) {
    this.repository = repository;
    this.pull = repository.readObject(Resources.graphPullRequestField);
    this.pages = [...before?.pages ?? [], this.pull];
    const base: JsonReader | null = this.pull.readNullableObject(Resources.graphBaseField);
    this.rules = base?.readNullableObject(Resources.graphRulesField)?.readObjectArray(Resources.graphNodesField) ?? [];
  }

  public get commitId(): string {
    return this.pull.readString(Resources.graphHeadCommitField);
  }

  public get checksCursor(): string | null {
    const rollup: JsonReader | null = this.pull.readNullableObject(Resources.graphRollupField);
    return Object.isNull(rollup) ? null : PullRequestStanding.cursorOf(rollup.readObject(Resources.graphContextsField));
  }

  public get threadsCursor(): string | null {
    return PullRequestStanding.cursorOf(this.pull.readObject(Resources.graphThreadsField));
  }

  public get mayHideBehind(): boolean {
    return this.isBlocked && (this.parametersOf(Resources.graphChecksRule).some(t => t.readBoolean(Resources.graphStrictField))
      || (this.classicRule(Resources.graphProtectionField)?.readBoolean(Resources.graphClassicStrictField) ?? false));
  }

  public actionsOf(isBehind: boolean): PullRequestActions {
    const mergeBlock: PullRequestBlock | null = this.mergeBlock;
    return new PullRequestActions(this.commitId, this.reviewBlock, mergeBlock, Object.isNull(mergeBlock) ? this.methods : [],
      Object.isNull(mergeBlock) ? this.unmetRules(isBehind) : [], this.pull.readBoolean(Resources.graphAdminMergeField),
      this.isOpen && this.pull.readBoolean(Resources.graphCanCloseField),
      this.pull.readNullableObject(Resources.graphOwnReviewField)?.readString(Resources.idField) ?? null);
  }

  private get isOpen(): boolean {
    return this.pull.readString(Resources.stateField) === Resources.graphOpenState;
  }

  private get canWrite(): boolean {
    return !this.repository.readBoolean(Resources.graphArchivedField)
      && Resources.graphWritePermissions.includes(this.repository.readNullableString(Resources.graphPermissionField) ?? "");
  }

  private get status(): string {
    return this.pull.readString(Resources.graphMergeStateField);
  }

  private get isBlocked(): boolean {
    return !Resources.graphMergeableStates.includes(this.status) && Object.isNull(this.mergeBlock);
  }

  private get reviewBlock(): PullRequestBlock | null {
    if (!this.isOpen)
      return PullRequestBlock.NotOpen;
    if (!this.canWrite)
      return PullRequestBlock.NoRight;
    return this.pull.readBoolean(Resources.graphOwnField) ? PullRequestBlock.Own : null;
  }

  private get mergeBlock(): PullRequestBlock | null {
    const mergeable: string = this.pull.readString(Resources.graphMergeableField);
    if (!this.isOpen)
      return PullRequestBlock.NotOpen;
    if (!this.canWrite || this.methods.length === 0)
      return PullRequestBlock.NoRight;
    if (this.pull.readBoolean(Resources.graphDraftField))
      return PullRequestBlock.Draft;
    if (this.pull.readBoolean(Resources.graphQueueField))
      return PullRequestBlock.Queue;
    if (mergeable === Resources.graphConflictingState || this.status === Resources.graphDirtyState)
      return PullRequestBlock.Conflict;
    const isSteady: boolean = this.pages.every(t => t.readString(Resources.graphHeadCommitField) === this.commitId);
    return !isSteady || mergeable === Resources.graphUnknownState || this.status === Resources.graphUnknownState ? PullRequestBlock.NotKnown : null;
  }

  private get methods(): readonly MergeMethod[] {
    const usual: string = this.repository.readString(Resources.graphUsualMethodField);
    const allowed: readonly MergeMethod[] = [...PullRequestStanding.METHODS].filter(([, field]) => this.repository.readBoolean(field)).map(([method]) => method);
    const isLinear: boolean = this.rules.some(t => t.readString(Resources.typeField) === Resources.graphLinearRule)
      || (this.classicRule(Resources.graphUpdateRuleField)?.readBoolean(Resources.graphClassicLinearField) ?? false);
    const byRules: readonly (readonly string[])[] = this.parametersOf(Resources.graphPullRequestRule)
      .filter(t => !Object.isNull(t.readValue(Resources.graphRuleMethodsField))).map(t => t.readStringArray(Resources.graphRuleMethodsField));
    return allowed.filter(t => !(isLinear && t === MergeMethod.Merge) && byRules.every(own => own.includes(t.toUpperCase())))
      .toSorted((a, b) => Number(b.toUpperCase() === usual) - Number(a.toUpperCase() === usual));
  }

  private unmetRules(isBehind: boolean): readonly MergeRule[] {
    if (!this.isBlocked)
      return [];
    const decision: string | null = this.pull.readNullableString(Resources.graphDecisionField);
    const found: readonly MergeRule[] = [
      ...this.unmetChecks(),
      ...decision === Resources.graphReviewRequired ? [new MergeRule(MergeRuleKind.MissingReview)] : [],
      ...decision === Resources.graphChangesRequested ? [new MergeRule(MergeRuleKind.ChangesRequested)] : [],
      ...this.needsThreads && this.hasOpenThread ? [new MergeRule(MergeRuleKind.OpenThreads)] : [],
      ...isBehind || this.status === Resources.graphBehindState ? [new MergeRule(MergeRuleKind.Behind)] : []
    ];
    return found.length === 0 || this.hasUnreadRule ? [...found, new MergeRule(MergeRuleKind.Other)] : found;
  }

  private unmetChecks(): readonly MergeRule[] {
    const names: ReadonlySet<string> = new Set([
      ...this.parametersOf(Resources.graphChecksRule).flatMap(t => t.readObjectArray(Resources.graphRuleChecksField).map(check => check.readString(Resources.graphContextField))),
      ...this.classicChecks
    ]);
    const latest: Map<string, RequiredCheck> = new Map();
    for (const check of this.pages.flatMap(t => t.readNullableObject(Resources.graphRollupField)?.readObject(Resources.graphContextsField)
      .readObjectArray(Resources.graphNodesField) ?? []).map(t => RequiredCheck.of(t))) {
      const known: RequiredCheck | undefined = latest.get(check.name);
      if ((check.isRequired || names.has(check.name)) && (Object.isUndefined(known) || check.startedAt >= known.startedAt))
        latest.set(check.name, check);
    }
    const missing: readonly string[] = [...names].filter(t => !latest.has(t));
    const reported: readonly MergeRule[] = [...latest.values()].flatMap(t => Object.isNull(t.unmet) ? [] : [new MergeRule(t.unmet, t.name)]);
    return [...reported, ...missing.map(t => new MergeRule(MergeRuleKind.MissingCheck, t))];
  }

  private get classicChecks(): readonly string[] {
    const rule: JsonReader | null = this.classicRule(Resources.graphUpdateRuleField);
    return Object.isNull(rule) || Object.isNull(rule.readValue(Resources.graphClassicChecksField)) ? [] : rule.readStringArray(Resources.graphClassicChecksField);
  }

  private get needsThreads(): boolean {
    return this.parametersOf(Resources.graphPullRequestRule).some(t => t.readBoolean(Resources.graphRuleThreadsField))
      || (this.classicRule(Resources.graphUpdateRuleField)?.readBoolean(Resources.graphClassicThreadsField) ?? false);
  }

  private get hasOpenThread(): boolean {
    return this.pages.some(t => t.readObject(Resources.graphThreadsField).readObjectArray(Resources.graphNodesField)
      .some(thread => !thread.readBoolean(Resources.graphResolvedField)));
  }

  private get hasUnreadRule(): boolean {
    return this.rules.some(t => Resources.graphUnreadRules.includes(t.readString(Resources.typeField)))
      || (this.classicRule(Resources.graphUpdateRuleField)?.readBoolean(Resources.graphClassicSignaturesField) ?? false);
  }

  private parametersOf(type: string): readonly JsonReader[] {
    return this.rules.filter(t => t.readString(Resources.typeField) === type).map(t => t.readObject(Resources.graphParametersField));
  }

  private classicRule(field: string): JsonReader | null {
    return this.pull.readNullableObject(Resources.graphBaseField)?.readNullableObject(field) ?? null;
  }

  private static cursorOf(connection: JsonReader): string | null {
    const page: JsonReader = connection.readObject(Resources.graphPageField);
    return page.readBoolean(Resources.graphHasNextField) ? page.readString(Resources.graphCursorField) : null;
  }
}
