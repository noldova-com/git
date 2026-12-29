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
  public static readonly maximumUntilLength: number = Resources.maximumUntilLength;

  private static readonly FIELDS: readonly string[] = [Resources.rowsField, Resources.untilField, Resources.isRestartedField, Resources.isSignedInField, Resources.isVisibleField];

  public readonly rows: readonly HostRepositoryEvent[];
  public readonly until: string | null;
  public readonly isRestarted: boolean;
  public readonly isSignedIn: boolean;
  public readonly isVisible: boolean;

  public constructor(rows: readonly HostRepositoryEvent[], until: string | null, isRestarted: boolean = false, isSignedIn: boolean = true, isVisible: boolean = true,
    reader?: JsonReader) {
    if (rows.length > Resources.maximumRepositoryEvents || Object.isNull(until) && rows.length > 0)
      FieldCheck.fail(Resources.rowsField, Resources.repositoryEventsExpected, reader);
    if (!Object.isNull(until) && (until.trim().length === 0 || until.length > Resources.maximumUntilLength))
      FieldCheck.fail(Resources.untilField, Resources.untilTextExpected, reader);
    if (Object.isNull(until) === (isSignedIn && isVisible))
      FieldCheck.fail(Resources.untilField, Resources.untilExpected, reader);
    if (isRestarted && (Object.isNull(until) || rows.length > 0))
      FieldCheck.fail(Resources.isRestartedField, Resources.restartedExpected, reader);
    if (!isSignedIn && !isVisible)
      FieldCheck.fail(Resources.isVisibleField, Resources.visibleWhileSignedOutExpected, reader);

    this.rows = [...rows];
    this.until = until;
    this.isRestarted = isRestarted;
    this.isSignedIn = isSignedIn;
    this.isVisible = isVisible;
  }

  public static signedOut(): HostRepositoryEvents {
    return new HostRepositoryEvents([], null, false, false);
  }

  public static unseen(): HostRepositoryEvents {
    return new HostRepositoryEvents([], null, false, true, false);
  }

  public static fromJson(value: unknown, path?: string): HostRepositoryEvents {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostRepositoryEvents.FIELDS);
    return new HostRepositoryEvents(reader.readObjectArray(Resources.rowsField).map(t => HostRepositoryEvent.fromJson(t.toJson(), t.path)),
      reader.readNullableString(Resources.untilField), reader.readBoolean(Resources.isRestartedField), reader.readBoolean(Resources.isSignedInField), reader.readBoolean(Resources.isVisibleField), reader);
  }

  public toJson(): JsonObject {
    return {
      [Resources.rowsField]: this.rows.map(t => t.toJson()),
      [Resources.untilField]: this.until,
      [Resources.isRestartedField]: this.isRestarted,
      [Resources.isSignedInField]: this.isSignedIn,
      [Resources.isVisibleField]: this.isVisible
    };
  }
}
