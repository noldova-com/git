/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const ActorsCheckState = {
  Checked: "Checked",
  SignedOut: "SignedOut",
  OtherAccount: "OtherAccount",
  NotVisible: "NotVisible",
  OtherRepository: "OtherRepository"
} as const;

export type ActorsCheckState = (typeof ActorsCheckState)[keyof typeof ActorsCheckState];
