/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IGitHubTokens } from "./i-github-tokens.ts";

export interface IGitHubEventTokens extends IGitHubTokens {
  readonly restored: Promise<void>;
  unreadReasonOf(host: string): string | null;
  unreadChoiceOf(host: string, path: string): string | null;
}
