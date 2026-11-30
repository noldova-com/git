/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

export class CloneAddress {
  public readonly url: string;
  public readonly heldSecret: boolean;

  private constructor(url: string, heldSecret: boolean) {
    this.url = url;
    this.heldSecret = heldSecret;
  }

  public static of(typed: string): CloneAddress {
    const match = Resources.cloneUserinfoPattern.exec(typed);
    if (Object.isNull(match))
      return new CloneAddress(typed, false);
    const scheme = match[0].indexOf(Resources.cloneSchemeEnd) + Resources.cloneSchemeEnd.length;
    const userinfo = match[0].slice(scheme, -1);
    const separator = userinfo.indexOf(Resources.clonePasswordSeparator);
    const user = separator < 0 ? userinfo : userinfo.slice(0, separator);
    const token = Resources.cloneTokenUserPattern.test(user);
    if (separator < 0 && !token)
      return new CloneAddress(typed, false);
    const kept = token || user.length === 0 ? "" : `${user}@`;
    return new CloneAddress(`${match[0].slice(0, scheme)}${kept}${typed.slice(match[0].length)}`, true);
  }
}
