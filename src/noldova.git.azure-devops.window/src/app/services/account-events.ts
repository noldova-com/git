/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { JsonException } from "@noldova/context.json";
import type { IWindowPartContext } from "@noldova/desktop.window";
import { AzureDevOpsNames } from "@noldova/git.azure-devops.protocol";
import { HostAccountList, HostingProtocolException, type HostSignIn, SignInState } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";
import { AzureDevOpsAccountList } from "./azure-devops-account-list.ts";

export class AccountEvents {
  public static follow(context: IWindowPartContext, changed: (accounts: HostAccountList) => void): () => void {
    return context.onEvent(AzureDevOpsNames.accountsChangedEvent, payload => {
      let accounts: HostAccountList;
      try {
        accounts = HostAccountList.fromJson(payload);
      }
      catch (error) {
        if (!(error instanceof JsonException || error instanceof HostingProtocolException))
          throw error;
        context.log(Resources.formatEventUnread(AzureDevOpsNames.accountsChangedEvent, String(error)));
        return;
      }
      changed(accounts);
    });
  }

  public static followOthers(context: IWindowPartContext, changed: () => void): () => void {
    return AzureDevOpsAccountList.follow(context, (before, now) => {
      const signIns: ReadonlyMap<number, HostSignIn> = AccountEvents.signInsOf(now);
      const known: ReadonlyMap<number, HostSignIn> | null = Object.isNull(before) ? null : AccountEvents.signInsOf(before);
      if (Object.isNull(known) || [...new Set([...signIns.keys(), ...known.keys()])]
        .some(t => t !== Resources.firstAccount && AccountEvents.isMoved(known.get(t), signIns.get(t))))
        changed();
    });
  }

  private static signInsOf(list: HostAccountList): ReadonlyMap<number, HostSignIn> {
    return new Map(list.accounts.map(t => [t.id, t.signIn]));
  }

  // An account whose login the server renamed is still signed in, but what was read before was read with the old one.
  private static isMoved(before: HostSignIn | undefined, now: HostSignIn | undefined): boolean {
    return now?.state !== SignInState.Waiting && (before?.state !== now?.state || before?.account?.login !== now?.account?.login);
  }
}
