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

export class HostPullRequestCommitIds {
  public static readonly maximumCount: number = Resources.maximumPullRequestCommitIds;

  private static readonly FIELDS: readonly string[] = [Resources.idsField, Resources.isKnownField];

  public readonly ids: readonly string[];
  public readonly isKnown: boolean;

  public constructor(ids: readonly string[], isKnown: boolean = true, reader?: JsonReader) {
    if (ids.length > Resources.maximumPullRequestCommitIds || (!isKnown && ids.length > 0))
      FieldCheck.fail(Resources.idsField, Resources.pullRequestCommitIdsExpected, reader);
    for (const id of ids)
      FieldCheck.requireCommit(id, Resources.idsField, reader);

    this.ids = [...ids];
    this.isKnown = isKnown;
  }

  public static unknown(): HostPullRequestCommitIds {
    return new HostPullRequestCommitIds([], false);
  }

  public static fromJson(value: unknown, path?: string): HostPullRequestCommitIds {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostPullRequestCommitIds.FIELDS);
    return new HostPullRequestCommitIds(reader.readStringArray(Resources.idsField), reader.readBoolean(Resources.isKnownField), reader);
  }

  public toJson(): JsonObject {
    return { [Resources.idsField]: [...this.ids], [Resources.isKnownField]: this.isKnown };
  }
}
