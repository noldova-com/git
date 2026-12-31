/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// A kept sign-in that isn't read: its account's place in the list, from 1, its login when that is known, and whether the system's keyring may still answer.
export class UnreadSignIn {
  public readonly account: number;
  public readonly place: number;
  public readonly login: string | null;
  public readonly isPending: boolean;

  public constructor(account: number, place: number, login: string | null, isPending: boolean) {
    this.account = account;
    this.place = place;
    this.login = login;
    this.isPending = isPending;
  }
}
