/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../../resources.ts";

export class SignInWait {
  public readonly label: string;
  public readonly note: string | null;
  public readonly row: string;

  public constructor(label: string, note: string | null, row: string) {
    this.label = label;
    this.note = note;
    this.row = row;
  }

  public get detail(): string {
    return this.note ?? this.row;
  }

  public static now(): SignInWait {
    return SignInWait.on(navigator.userAgent);
  }

  public static on(userAgent: string): SignInWait {
    if (userAgent.includes(Resources.windowsPlatform))
      return new SignInWait(Resources.signInReading, null, Resources.hostRowReading);
    if (userAgent.includes(Resources.macPlatform))
      return new SignInWait(Resources.keychainWaiting, Resources.keychainNote, Resources.hostRowKeychain);
    return new SignInWait(Resources.keyringWaiting, Resources.keyringNote, Resources.hostRowKeyring);
  }
}
