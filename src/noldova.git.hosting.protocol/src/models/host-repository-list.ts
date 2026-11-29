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
import { HostRepository } from "./host-repository.ts";

export class HostRepositoryList {
  public static readonly maximumRows: number = Resources.maximumRepositoryRows;

  private static readonly FIELDS: readonly string[] = [Resources.rowsField, Resources.hasMoreField, Resources.isSignedInField];

  public readonly rows: readonly HostRepository[];
  public readonly hasMore: boolean;
  public readonly isSignedIn: boolean;

  public constructor(rows: readonly HostRepository[], hasMore: boolean, isSignedIn: boolean = true, reader?: JsonReader) {
    if (rows.length > Resources.maximumRepositoryRows || (!isSignedIn && rows.length > 0))
      FieldCheck.fail(Resources.rowsField, Resources.repositoryRowsExpected, reader);
    if (hasMore && !isSignedIn)
      FieldCheck.fail(Resources.hasMoreField, Resources.repositoriesMoreExpected, reader);

    this.rows = [...rows];
    this.hasMore = hasMore;
    this.isSignedIn = isSignedIn;
  }

  public static signedOut(): HostRepositoryList {
    return new HostRepositoryList([], false, false);
  }

  public static fromJson(value: unknown, path?: string): HostRepositoryList {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRepositoryList.FIELDS);
    return new HostRepositoryList(
      reader.readObjectArray(Resources.rowsField).map(t => HostRepository.fromJson(t.toJson(), t.path)),
      reader.readBoolean(Resources.hasMoreField),
      reader.readBoolean(Resources.isSignedInField),
      reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.rowsField]: this.rows.map(t => t.toJson()),
      [Resources.hasMoreField]: this.hasMore,
      [Resources.isSignedInField]: this.isSignedIn
    };
  }
}
