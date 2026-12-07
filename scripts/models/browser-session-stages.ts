/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import type { ProcessRunner } from "../services/process-runner.ts";
import { OrchestratorLine } from "./orchestrator-line.ts";

export class BrowserSessionStages {
  private readonly sessions: Map<string, string> = new Map();
  private readonly orchestrators: Map<string, string[]> = new Map();
  private browser: string = Resources.noProviderLine;
  private isFailed: boolean = false;

  public static debugOf(current: string | undefined): string {
    return [...Object.isUndefined(current) || current.length === 0 ? [] : [current], ...Resources.browserDebugNamespaces].join(Resources.debugSeparator);
  }

  public async runAsync(runner: ProcessRunner, program: string, parameters: readonly string[], folder: string,
    environment: NodeJS.ProcessEnv = process.env): Promise<number> {
    const debug: string = BrowserSessionStages.debugOf(environment[Resources.debugVariable]);

    return await runner.runReadingLinesAsync(program, parameters, folder, { ...environment, [Resources.debugVariable]: debug }, t => this.read(t));
  }

  public read(line: string): boolean {
    const text: string = line.replace(Resources.colorCodePattern, "").trimEnd();
    if (text.includes(Resources.browserConnectFailure))
      this.isFailed = true;
    if (Resources.browserCommandLinePattern.test(text))
      return false;
    const session: RegExpExecArray | null = Resources.browserSessionLinePattern.exec(text);
    if (!Object.isNull(session)) {
      this.sessions.set(String(session[1]), String(session[2]));

      return true;
    }
    const browser: RegExpExecArray | null = Resources.browserLinePattern.exec(text);
    if (!Object.isNull(browser)) {
      this.browser = String(browser[1]);

      return true;
    }
    for (const orchestrator of OrchestratorLine.all) {
      const id: string | null = orchestrator.sessionOf(text);
      if (!Object.isNull(id))
        this.orchestrators.set(id, [...this.orchestrators.get(id) ?? [], orchestrator.event]);
    }

    return true;
  }

  public report(): readonly string[] {
    if (!this.isFailed)
      return [];
    const ids: readonly string[] = [...new Set([...this.sessions.keys(), ...this.orchestrators.keys()])];

    return [
      Resources.formatBrowserNotConnected(this.browser),
      ...ids.length === 0 ? [Resources.noSessionReachedProvider] : ids.map(t => Resources.formatSessionStage(t, this.stageOf(t), this.orchestratorOf(t)))
    ];
  }

  private stageOf(id: string): string {
    const stage: string | undefined = this.sessions.get(id);

    return Object.isUndefined(stage) ? Resources.noProviderStage : Resources.formatProviderStage(stage);
  }

  private orchestratorOf(id: string): string {
    const events: readonly string[] | undefined = this.orchestrators.get(id);

    return Object.isUndefined(events) ? Resources.orchestratorNeverConnected : Resources.formatOrchestratorEvents(events);
  }
}
