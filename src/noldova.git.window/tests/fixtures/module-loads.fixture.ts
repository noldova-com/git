/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { commands } from "vitest/browser";

export class ModuleLoads {
  private static readonly FAILURE_PREFIX: string = "Failed module ";

  public static refusedAt(name: string): string {
    return `http://localhost:1/${name}-${crypto.randomUUID()}.js`;
  }

  public static async failedLoadAsync(url: string): Promise<string> {
    const script: HTMLScriptElement = document.createElement("script");
    script.type = "module";
    script.src = url;
    const ended: Promise<string> = new Promise<string>(resolve => script.addEventListener("error", t => resolve(t.type), { once: true }));
    document.head.append(script);
    const type: string = await ended;
    script.remove();

    return type;
  }

  public static async failureLinesAsync(): Promise<readonly string[]> {
    return (await commands.watchFailedModuleRequests()).filter(t => t.startsWith(ModuleLoads.FAILURE_PREFIX));
  }

  public static async printedForAsync(url: string): Promise<readonly string[]> {
    return (await ModuleLoads.failureLinesAsync()).filter(t => t.endsWith(` ${url}`));
  }
}
