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
import { HostRepositoryEvent } from "./host-repository-event.ts";

export class HostRepositoryEvents {
  public static readonly maximumRows: number = Resources.maximumRepositoryEvents;

  private static readonly FIELDS: readonly string[] = [Resources.rowsField, Resources.untilField, Resources.isSignedInField, Resources.isVisibleField];

  public readonly rows: readonly HostRepositoryEvent[];
  public readonly until: number | null;
  public readonly isSignedIn: boolean;
  public readonly isVisible: boolean;

  public constructor(rows: readonly HostRepositoryEvent[], until: number | null, isSignedIn: boolean = true, isVisible: boolean = true, reader?: JsonReader) {
    if (rows.length > Resources.maximumRepositoryEvents || Object.isNull(until) && rows.length > 0)
      FieldCheck.fail(Resources.rowsField, Resources.repositoryEventsExpected, reader);
    if (!Object.isNull(until))
      FieldCheck.requireCount(until, Resources.untilField, reader);
    if (Object.isNull(until) === (isSignedIn && isVisible))
      FieldCheck.fail(Resources.untilField, Resources.untilExpected, reader);
    if (!isSignedIn && !isVisible)
      FieldCheck.fail(Resources.isVisibleField, Resources.visibleWhileSignedOutExpected, reader);

    this.rows = [...rows];
    this.until = until;
    this.isSignedIn = isSignedIn;
    this.isVisible = isVisible;
  }

  public static signedOut(): HostRepositoryEvents {
    return new HostRepositoryEvents([], null, false);
  }

  public static unseen(): HostRepositoryEvents {
    return new HostRepositoryEvents([], null, true, false);
  }

  public static fromJson(value: unknown, path?: string): HostRepositoryEvents {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRepositoryEvents.FIELDS);
    return new HostRepositoryEvents(reader.readObjectArray(Resources.rowsField).map(t => HostRepositoryEvent.fromJson(t.toJson(), t.path)),
      reader.readNullableInteger(Resources.untilField), reader.readBoolean(Resources.isSignedInField), reader.readBoolean(Resources.isVisibleField), reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.rowsField]: this.rows.map(t => t.toJson()),
      [Resources.untilField]: this.until,
      [Resources.isSignedInField]: this.isSignedIn,
      [Resources.isVisibleField]: this.isVisible
    };
  }
}
