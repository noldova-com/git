/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The account a repository is read with and its token, null while none is signed in, and whether that would be the account with every kept sign-in read too:
// `doubt` says why another could be, and `unread` why another could be if this one turns out not to see the repository.
// While `isOpen`, GitHub has yet to say which of the accounts sees the repository, and `doubt` is what is sure without it.
export class AccountChoice {
  public readonly account: number | null;
  public readonly token: string | null;
  public readonly doubt: string | null;
  public readonly unread: string | null;
  public readonly isOpen: boolean;

  public constructor(account: number | null, token: string | null, doubt: string | null, unread: string | null, isOpen: boolean = false) {
    this.account = account;
    this.token = token;
    this.doubt = doubt;
    this.unread = unread;
    this.isOpen = isOpen;
  }
}
