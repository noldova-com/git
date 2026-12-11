/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";

import { HostEventKind } from "../enums/host-event-kind.ts";
import { Resources } from "../resources.ts";
import { FieldCheck } from "./field-check.ts";

export class HostEventKey {
  private static readonly FIELDS: readonly string[] = [Resources.hostField, Resources.pathField, Resources.kindField, Resources.pullRequestField,
    Resources.commitField];
  private static readonly KINDS: readonly HostEventKind[] = Object.values(HostEventKind);

  public readonly host: string;
  public readonly path: string;
  public readonly kind: HostEventKind;
  public readonly pullRequest: number | null;
  public readonly commit: string | null;

  public constructor(host: string, path: string, kind: HostEventKind, pullRequest: number | null, commit: string | null, reader?: JsonReader) {
    FieldCheck.requireText(host, Resources.hostField, reader);
    FieldCheck.requirePath(path, Resources.pathField, reader);
    if (!Object.isNull(pullRequest))
      FieldCheck.requirePositive(pullRequest, Resources.pullRequestField, reader);
    else if (kind === HostEventKind.PullRequest)
      FieldCheck.fail(Resources.pullRequestField, Resources.pullRequestExpected, reader);
    if (!Object.isNull(commit))
      FieldCheck.requireCommit(commit, Resources.commitField, reader);

    this.host = host;
    this.path = path;
    this.kind = kind;
    this.pullRequest = pullRequest;
    this.commit = commit;
  }

  public static fromJson(value: unknown, path?: string): HostEventKey {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostEventKey.FIELDS);
    return new HostEventKey(
      reader.readString(Resources.hostField),
      reader.readString(Resources.pathField),
      reader.readOneOf(Resources.kindField, HostEventKey.KINDS),
      reader.readNullableInteger(Resources.pullRequestField),
      reader.readNullableString(Resources.commitField),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.hostField]: this.host,
      [Resources.pathField]: this.path,
      [Resources.kindField]: this.kind,
      [Resources.pullRequestField]: this.pullRequest,
      [Resources.commitField]: this.commit
    };
  }
}
