/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export const LineEndChange = {
  ToCrLf: "ToCrLf",
  ToLf: "ToLf",
  Mixed: "Mixed"
} as const;

export type LineEndChange = (typeof LineEndChange)[keyof typeof LineEndChange];
