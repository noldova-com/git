/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const EventsEnd = {
  Reached: "Reached",
  Missing: "Missing",
  TooMany: "TooMany"
} as const;

export type EventsEnd = (typeof EventsEnd)[keyof typeof EventsEnd];
