/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { TokenRenewal } from "./token-renewal.ts";

export class TokenGrant {
  public readonly token: string;
  public readonly renewal: TokenRenewal | null;

  public constructor(token: string, renewal: TokenRenewal | null) {
    this.token = token;
    this.renewal = renewal;
  }
}
