/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { HostSignIn } from "@noldova/git.hosting.protocol";

import { Resources } from "../../resources.ts";

export class SignInNotice {
  public readonly title: string;
  public readonly hint: string | null;

  public constructor(title: string, hint: string | null = null) {
    this.title = title;
    this.hint = hint;
  }

  public static of(signIn: HostSignIn): SignInNotice | null {
    if (Object.isNull(signIn.failure))
      return null;
    return new SignInNotice(Resources.failureTitles[signIn.failure], signIn.failureDetail ?? Resources.failureHints[signIn.failure]);
  }
}
