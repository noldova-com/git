/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type JsonObject, JsonReader } from "@noldova/context.json";

import { Resources } from "../resources.ts";

export class TokenRenewal {
  public readonly token: string;
  public readonly expiresAt: number;

  public constructor(token: string, expiresAt: number) {
    this.token = token;
    this.expiresAt = expiresAt;
  }

  public static fromJson(value: unknown, path?: string): TokenRenewal {
    const reader: JsonReader = JsonReader.fromValue(value, path);
    return new TokenRenewal(reader.readNonBlankString(Resources.tokenField), reader.readInteger(Resources.expiresAtField));
  }

  public isDue(now: number): boolean {
    return now >= this.expiresAt - Resources.renewalMargin;
  }

  public toJson(): JsonObject {
    return { [Resources.tokenField]: this.token, [Resources.expiresAtField]: this.expiresAt };
  }
}
