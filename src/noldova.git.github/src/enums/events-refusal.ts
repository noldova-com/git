/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const EventsRefusal = {
  NotEnabled: "NotEnabled",
  Missing: "Missing",
  Full: "Full",
  SignedOut: "SignedOut",
  Unavailable: "Unavailable"
} as const;

export type EventsRefusal = (typeof EventsRefusal)[keyof typeof EventsRefusal];
