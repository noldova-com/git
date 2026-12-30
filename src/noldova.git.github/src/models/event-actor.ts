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

  public constructor(id: number, login: string) {
    this.id = id;
    this.login = login;
  }

  public static of(user: JsonReader): EventActor {
    return new EventActor(user.readInteger(Resources.idField), user.readNonBlankString(Resources.loginField));
  }

  // The person a row names as its user, or null for one GitHub no longer names.
  public static userOf(row: JsonReader): EventActor | null {
    const user: JsonReader | null = row.readNullableObject(Resources.userField);
    return Object.isNull(user) ? null : EventActor.of(user);
  }
}
