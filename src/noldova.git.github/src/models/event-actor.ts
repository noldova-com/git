/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";

export class EventActor {
  public readonly id: number;
  public readonly login: string;
  // What GitHub says the account is, such as a user, a bot or an organization, or null when it doesn't say.
  public readonly type: string | null;

  public constructor(id: number, login: string, type: string | null) {
    this.id = id;
    this.login = login;
    this.type = type;
  }

  public get isPerson(): boolean {
    return this.type === Resources.personType;
  }

  public static of(user: JsonReader): EventActor {
    return new EventActor(user.readInteger(Resources.idField), user.readNonBlankString(Resources.loginField),
      user.hasField(Resources.typeField) ? user.readNullableString(Resources.typeField) : null);
  }

  // The person a row names as its user, or null for one GitHub no longer names.
  public static userOf(row: JsonReader): EventActor | null {
    const user: JsonReader | null = row.readNullableObject(Resources.userField);
    return Object.isNull(user) ? null : EventActor.of(user);
  }
}
