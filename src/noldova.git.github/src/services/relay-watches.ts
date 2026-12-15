/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

export class RelayWatches {
  private readonly clients: Map<string, string[]> = new Map<string, string[]>();

  public add(connection: number, window: number | null, path: string): void {
    const key: string = Resources.formatClientKey(connection, window);
    this.clients.set(key, [...this.clients.get(key) ?? [], path]);
  }

  public remove(connection: number, window: number | null, path: string): boolean {
    const key: string = Resources.formatClientKey(connection, window);
    const paths: string[] | undefined = this.clients.get(key);
    const index: number = Object.isUndefined(paths) ? -1 : paths.indexOf(path);
    if (Object.isUndefined(paths) || index === -1)
      return false;
    paths.splice(index, 1);
    if (paths.length === 0)
      this.clients.delete(key);
    return true;
  }

  public removeClient(connection: number, window: number | null): readonly string[] {
    const key: string = Resources.formatClientKey(connection, window);
    const paths: readonly string[] = this.clients.get(key) ?? [];
    this.clients.delete(key);
    return paths;
  }
}
