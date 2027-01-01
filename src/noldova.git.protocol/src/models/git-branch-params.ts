/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type JsonObject, JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";
import { GitSeenRepository } from "./git-seen-repository.ts";

export class GitBranchParams {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.nameField, Resources.basedOnField, Resources.commitField, Resources.seenField,
    Resources.remoteBranchField];

  public readonly folder: string;
  public readonly name: string;
  public readonly basedOn: string;
  public readonly commit: string | null;
  public readonly seen: GitSeenRepository | null;
  public readonly remoteBranch: string | null;

  public constructor(folder: string, name: string, basedOn: string, reader?: JsonReader, commit: string | null = null,
    seen: GitSeenRepository | null = null, remoteBranch: string | null = null) {
    FieldCheck.requireFolder(folder, Resources.folderField, reader);
    FieldCheck.requireBranchName(name, Resources.nameField, reader);
    FieldCheck.requireText(basedOn, Resources.basedOnField, reader);
    if (!Object.isNull(commit))
      FieldCheck.requireObjectId(commit, Resources.commitField, reader);
    if (!Object.isNull(remoteBranch)) {
      FieldCheck.requireBranchName(remoteBranch, Resources.remoteBranchField, reader);
      if (!remoteBranch.endsWith(`/${name}`))
        FieldCheck.fail(Resources.remoteBranchField, Resources.remoteBranchExpected, reader);
    }

    this.folder = folder;
    this.name = name;
    this.basedOn = basedOn;
    this.commit = commit;
    this.seen = seen;
    this.remoteBranch = remoteBranch;
  }

  public static isBranchName(name: string): boolean {
    return FieldCheck.isBranchName(name);
  }

  public static fromJson(value: unknown, path?: string): GitBranchParams {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, GitBranchParams.FIELDS);
    return new GitBranchParams(
      reader.readString(Resources.folderField),
      reader.readString(Resources.nameField),
      reader.readString(Resources.basedOnField),
      reader,
      reader.readOptionalString(Resources.commitField) ?? null,
      FieldCheck.readOptionalModel(reader, Resources.seenField, GitSeenRepository.fromReader),
      reader.readOptionalString(Resources.remoteBranchField) ?? null);
  }

  public toJson(): JsonObject {
    return {
      [Resources.folderField]: this.folder,
      [Resources.nameField]: this.name,
      [Resources.basedOnField]: this.basedOn,
      ...Object.isNull(this.commit) ? {} : { [Resources.commitField]: this.commit },
      ...Object.isNull(this.seen) ? {} : { [Resources.seenField]: this.seen.toJson() },
      ...Object.isNull(this.remoteBranch) ? {} : { [Resources.remoteBranchField]: this.remoteBranch }
    };
  }
}
