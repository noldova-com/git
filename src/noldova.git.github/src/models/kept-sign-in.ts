/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { type JsonObject, JsonReader } from "@noldova/context.json";
import { HostAccount } from "@noldova/git.hosting.protocol";

import { Resources } from "../resources.ts";
import { TokenRenewal } from "./token-renewal.ts";

export class KeptSignIn {
  public readonly token: string;
  public readonly account: HostAccount;
  public readonly renewal: TokenRenewal | null;

  public constructor(token: string, account: HostAccount, renewal: TokenRenewal | null = null) {
    this.token = token;
    this.account = account;
    this.renewal = renewal;
  }

  public static fromJson(value: unknown): KeptSignIn {
    const reader: JsonReader = JsonReader.fromValue(value);
    const account: JsonReader = reader.readObject(Resources.accountField);
    return new KeptSignIn(reader.readNonBlankString(Resources.tokenField), new HostAccount(account.readNonBlankString(Resources.loginField),
      account.readNullableString(Resources.nameField), null, account.readStringArray(Resources.scopesField)),
      reader.hasField(Resources.renewalField) ? TokenRenewal.fromJson(reader.readValue(Resources.renewalField), Resources.renewalPath) : null);
  }

  public toJson(): JsonObject {
    const json: JsonObject = { [Resources.tokenField]: this.token, [Resources.accountField]: this.account.toJson() };
    return Object.isNull(this.renewal) ? json : { ...json, [Resources.renewalField]: this.renewal.toJson() };
  }
}
