/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { GitHostCardState } from "../enums/git-host-card-state.ts";
import { GitHostFeature } from "../enums/git-host-feature.ts";
import type { IProvidedGitHostAccount } from "../interfaces/i-provided-git-host-account.ts";
import { GitCloneSource } from "../models/git-clone-source.ts";

export class GitCloneSources {
  public static of(accounts: readonly IProvidedGitHostAccount[]): readonly GitCloneSource[] {
    return accounts.filter(t => t.account.features.includes(GitHostFeature.CloneList)).flatMap(provided => provided.account.cards().flatMap(card => {
      const account: number = Number(card.account);
      return card.state === GitHostCardState.SignedIn && Number.isSafeInteger(account) && account > 0
        ? [new GitCloneSource(provided, account, card.person?.login ?? card.title)] : [];
    }));
  }
}
