/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RemoteUser } from "../models/remote-user.ts";
import type { SignedInAccount } from "../models/signed-in-account.ts";
import type { MayAsk } from "../types/may-ask.ts";

export interface IGitHubTokens {
  readonly isRestoring: boolean;
  readonly signedIn: readonly SignedInAccount[];
  signedInOn(host: string): readonly SignedInAccount[];
  hostOf(account: number): string | null;
  serves(host: string): boolean;
  tokenForAsync(host: string, path: string, signal: AbortSignal, user?: RemoteUser | null, mayAsk?: MayAsk): Promise<string | null>;
  holds(token: string): boolean;
  refusedAsync(token: string): Promise<void>;
}
