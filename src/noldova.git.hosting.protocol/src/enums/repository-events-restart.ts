/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const RepositoryEventsRestart = {
  OtherRepository: "OtherRepository",
  OtherAccount: "OtherAccount",
  TooManyEvents: "TooManyEvents",
  PlaceTooLong: "PlaceTooLong",
  UnknownPlace: "UnknownPlace"
} as const;

export type RepositoryEventsRestart = (typeof RepositoryEventsRestart)[keyof typeof RepositoryEventsRestart];
