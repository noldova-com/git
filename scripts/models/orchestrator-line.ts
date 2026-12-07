/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

export class OrchestratorLine {
  public static readonly all: readonly OrchestratorLine[] = [
    new OrchestratorLine(Resources.orchestratorConnectedPattern, Resources.orchestratorConnectedEvent),
    new OrchestratorLine(Resources.orchestratorDisconnectedPattern, Resources.orchestratorDisconnectedEvent),
    new OrchestratorLine(Resources.orchestratorRefusedPattern, Resources.orchestratorRefusedEvent),
    new OrchestratorLine(Resources.orchestratorSilentPattern, Resources.orchestratorSilentEvent)
  ];

  public readonly event: string;
  private readonly pattern: RegExp;

  private constructor(pattern: RegExp, event: string) {
    this.pattern = pattern;
    this.event = event;
  }

  public sessionOf(text: string): string | null {
    const match: RegExpExecArray | null = this.pattern.exec(text);

    return Object.isNull(match) ? null : String(match[1]);
  }
}
