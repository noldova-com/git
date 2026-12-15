/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { GitHubNames } from "@noldova/git.github.protocol";

export class EventsOptions {
  public static readonly shipped: EventsOptions = new EventsOptions(GitHubNames.eventsClientId, GitHubNames.eventsRelayAddress);

  public readonly clientId: string;
  public readonly relayAddress: string;

  public constructor(clientId: string, relayAddress: string) {
    this.clientId = clientId;
    this.relayAddress = relayAddress;
  }

  public get isOn(): boolean {
    return this.clientId.length > 0 && this.relayAddress.length > 0;
  }
}
