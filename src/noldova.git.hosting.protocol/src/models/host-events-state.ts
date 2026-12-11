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

export class HostEventsState {
  private static readonly FIELDS: readonly string[] = [Resources.hostField, Resources.coveredField, Resources.connectionsField];

  public readonly host: string;
  public readonly covered: readonly string[];
  public readonly connections: number;

  public constructor(host: string, covered: readonly string[], connections: number, reader?: JsonReader) {
    FieldCheck.requireText(host, Resources.hostField, reader);
    for (const path of covered)
      FieldCheck.requirePath(path, Resources.coveredField, reader);
    if (new Set(covered).size !== covered.length)
      FieldCheck.fail(Resources.coveredField, Resources.eachPathOnceExpected, reader);
    FieldCheck.requireCount(connections, Resources.connectionsField, reader);

    this.host = host;
    this.covered = [...covered];
    this.connections = connections;
  }

  public static fromJson(value: unknown, path?: string): HostEventsState {
    const reader = JsonReader.fromValue(value, path);
    FieldCheck.refuseUnknownFields(reader, HostEventsState.FIELDS);
    return new HostEventsState(reader.readString(Resources.hostField), reader.readStringArray(Resources.coveredField),
      reader.readInteger(Resources.connectionsField), reader);
  }

  public covers(path: string): boolean {
    return this.covered.includes(path);
  }

  public toJson(): JsonObject {
    return { [Resources.hostField]: this.host, [Resources.coveredField]: [...this.covered], [Resources.connectionsField]: this.connections };
  }
}
