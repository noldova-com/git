/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";
import { GitBranchTip } from "./git-branch-tip.ts";
import { GitBranchTrack } from "./git-branch-track.ts";

export class GitBranches {
  private static readonly FIELDS: readonly string[] = [Resources.currentField, Resources.branchesField, Resources.remotesField, Resources.remoteBranchesField, Resources.tracksField,
    Resources.tipsField, Resources.remoteTipsField];

  public readonly current: string | null;
  public readonly branches: readonly string[];
  public readonly remotes: readonly string[];
  public readonly remoteBranches: readonly string[];
  public readonly tracks: readonly GitBranchTrack[];
  public readonly tips: readonly GitBranchTip[];
  public readonly remoteTips: readonly GitBranchTip[];

  public constructor(current: string | null, branches: readonly string[], remotes: readonly string[], remoteBranches: readonly string[],
    tracks: readonly GitBranchTrack[] = [], tips: readonly GitBranchTip[] = [], reader?: JsonReader, remoteTips: readonly GitBranchTip[] = []) {
    if (!Object.isNull(current))
      FieldCheck.requireText(current, Resources.currentField, reader);
    for (const [names, field] of [[branches, Resources.branchesField], [remotes, Resources.remotesField]] as const)
      names.forEach((name, index) => FieldCheck.requireText(name, field, reader, index));
    remoteBranches.forEach((name, index) => FieldCheck.requireBranchName(name, Resources.remoteBranchesField, reader, index));
    tracks.forEach((track, index) => {
      if (!branches.includes(track.branch))
        FieldCheck.fail(Resources.tracksField, Resources.trackedBranchExpected, reader, index);
    });
    GitBranches.requireTips(tips, branches, Resources.tipsField, Resources.tippedBranchExpected, reader);
    GitBranches.requireTips(remoteTips, remoteBranches, Resources.remoteTipsField, Resources.tippedRemoteBranchExpected, reader);

    this.current = current;
    this.branches = branches;
    this.remotes = remotes;
    this.remoteBranches = remoteBranches;
    this.tracks = tracks;
    this.tips = tips;
    this.remoteTips = remoteTips;
  }

  public static fromJson(value: unknown, path?: string): GitBranches {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitBranches.FIELDS);
    return new GitBranches(
      reader.readNullableString(Resources.currentField),
      reader.readStringArray(Resources.branchesField),
      reader.readStringArray(Resources.remotesField),
      reader.readStringArray(Resources.remoteBranchesField),
      FieldCheck.readModels(reader, Resources.tracksField, GitBranchTrack.fromReader),
      FieldCheck.readModels(reader, Resources.tipsField, GitBranchTip.fromReader),
      reader,
      reader.hasField(Resources.remoteTipsField) ? FieldCheck.readModels(reader, Resources.remoteTipsField, GitBranchTip.fromReader) : []);
  }

  public toJson(): JsonObject {
    return {
      [Resources.currentField]: this.current,
      [Resources.branchesField]: [...this.branches],
      [Resources.remotesField]: [...this.remotes],
      [Resources.remoteBranchesField]: [...this.remoteBranches],
      [Resources.tracksField]: this.tracks.map(t => t.toJson()),
      [Resources.tipsField]: this.tips.map(t => t.toJson()),
      ...this.remoteTips.length === 0 ? {} : { [Resources.remoteTipsField]: this.remoteTips.map(t => t.toJson()) }
    };
  }

  // Each tip names one of the branches, and no two the same one.
  private static requireTips(tips: readonly GitBranchTip[], branches: readonly string[], field: string, expected: string, reader?: JsonReader): void {
    const left: Set<string> = new Set(branches);
    tips.forEach((tip, index) => {
      if (!left.delete(tip.branch))
        FieldCheck.fail(field, expected, reader, index);
    });
  }
}
