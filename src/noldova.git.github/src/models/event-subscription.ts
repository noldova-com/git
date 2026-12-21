/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";

export class EventSubscription {
  public readonly id: string;
  public readonly address: string;
  public readonly types: readonly string[];
  public readonly expiresAt: number;

  public constructor(id: string, address: string, types: readonly string[], expiresAt: number) {
    this.id = id;
    this.address = address;
    this.types = types;
    this.expiresAt = expiresAt;
  }

  public static fromJson(reader: JsonReader): EventSubscription {
    return new EventSubscription(reader.readNonBlankString(Resources.idField), reader.readString(Resources.resourceUrlField),
      reader.readStringArray(Resources.eventTypesField), Date.parse(reader.readString(Resources.expiresAtField)));
  }

  public isActiveAt(now: number): boolean {
    return now < this.expiresAt;
  }

  public covers(address: string): boolean {
    return this.address.toLowerCase() === address.toLowerCase() && this.types.length === Resources.pullRequestEventTypes.length
      && Resources.pullRequestEventTypes.every(t => this.types.includes(t));
  }
}
