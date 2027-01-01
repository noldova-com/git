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
import type { GitStatus } from "./git-status.ts";

export class GitSeenRepository {
  private static readonly FIELDS: readonly string[] = [Resources.repositoryField, Resources.branchField, Resources.headField, Resources.upstreamField,
    Resources.upstreamIdField, Resources.locationField];

  public readonly repository: string | null;
  public readonly branch: string | null;
  public readonly head: string | null;
  public readonly upstream: string | null;
  public readonly upstreamId: string | null;
  public readonly location: string | null;

  public constructor(repository: string | null, branch: string | null, head: string | null, upstream: string | null = null, upstreamId: string | null = null,
    location: string | null = null, reader?: JsonReader) {
    for (const [value, field] of [[repository, Resources.repositoryField], [branch, Resources.branchField], [upstream, Resources.upstreamField],
      [location, Resources.locationField]] as const)
      if (!Object.isNull(value))
        FieldCheck.requireText(value, field, reader);
    for (const [value, field] of [[head, Resources.headField], [upstreamId, Resources.upstreamIdField]] as const)
      if (!Object.isNull(value))
        FieldCheck.requireObjectId(value, field, reader);

    this.repository = repository;
    this.branch = branch;
    this.head = head;
    this.upstream = upstream;
    this.upstreamId = upstreamId;
    this.location = location;
  }

  public static of(status: GitStatus): GitSeenRepository {
    return new GitSeenRepository(status.repository, status.branch, status.head);
  }

  public static withRemoteOf(status: GitStatus): GitSeenRepository {
    return new GitSeenRepository(status.repository, status.branch, status.head, status.upstream?.name ?? null, status.upstream?.id ?? null,
      status.remote?.location ?? null);
  }

  public static fromJson(value: unknown, path?: string): GitSeenRepository {
    return GitSeenRepository.fromReader(JsonReader.fromValue(value, path));
  }

  public static fromReader(reader: JsonReader): GitSeenRepository {
    FieldCheck.refuseUnknownFields(reader, GitSeenRepository.FIELDS);
    return new GitSeenRepository(
      reader.readNullableString(Resources.repositoryField),
      reader.readNullableString(Resources.branchField),
      reader.readNullableString(Resources.headField),
      reader.readNullableString(Resources.upstreamField),
      reader.readNullableString(Resources.upstreamIdField),
      reader.readNullableString(Resources.locationField),
      reader);
  }

  public isStill(status: GitStatus): boolean {
    const now: GitSeenRepository = Object.isNull(this.upstream) ? GitSeenRepository.of(status) : GitSeenRepository.withRemoteOf(status);
    return this.repository === now.repository && this.branch === now.branch && this.head === now.head && this.upstream === now.upstream
      && this.upstreamId === now.upstreamId && this.location === now.location;
  }

  public toJson(): JsonObject {
    return {
      [Resources.repositoryField]: this.repository,
      [Resources.branchField]: this.branch,
      [Resources.headField]: this.head,
      [Resources.upstreamField]: this.upstream,
      [Resources.upstreamIdField]: this.upstreamId,
      [Resources.locationField]: this.location
    };
  }
}
