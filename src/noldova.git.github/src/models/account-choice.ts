/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The account a repository is read with and its token, null while none is signed in, and whether that would be the account with every kept sign-in read too:
// `doubt` says why another could be, and `unread` why one is missing at all, which matters to an answer that no account signed in could give.
export class AccountChoice {
  public static readonly none: AccountChoice = new AccountChoice(null, null, null, null);

  public readonly account: number | null;
  public readonly token: string | null;
  public readonly doubt: string | null;
  public readonly unread: string | null;

  public constructor(account: number | null, token: string | null, doubt: string | null, unread: string | null) {
    this.account = account;
    this.token = token;
    this.doubt = doubt;
    this.unread = unread;
  }
}
