/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RelayLink } from "../models/relay-link.ts";

export interface IRelayLinkOwner {
  opened(link: RelayLink): void;
  message(link: RelayLink, text: string): void;
  closed(link: RelayLink, code: number): void;
}
