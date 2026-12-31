/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { AccountChoice } from "../models/account-choice.ts";
import type { MayAsk } from "../types/may-ask.ts";
import type { IGitHubTokens } from "./i-github-tokens.ts";

export interface IGitHubEventTokens extends IGitHubTokens {
  readonly restored: Promise<void>;
  settledAsync(signal: AbortSignal): Promise<void>;
  chooseAsync(host: string, path: string, signal: AbortSignal, mayAsk?: MayAsk): Promise<AccountChoice>;
}
