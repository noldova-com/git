/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { IEventsToken } from "../interfaces/i-events-token.ts";
import type { GitHubSignIn } from "./github-sign-in.ts";

export class SignInEventsToken implements IEventsToken {
  private readonly signIn: GitHubSignIn;

  public constructor(signIn: GitHubSignIn) {
    this.signIn = signIn;
  }

  public readAsync(_signal: AbortSignal): Promise<string | null> {
    return this.signIn.freshTokenAsync();
  }

  public recheck(token: string): void {
    this.signIn.recheck(token);
  }
}
