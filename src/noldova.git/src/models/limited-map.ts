/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class LimitedMap<T, TResult> {
  private readonly queue: Iterator<[number, T]>;
  private readonly map: (item: T) => Promise<TResult>;
  private readonly results: TResult[] = [];
  private hasFailed: boolean = false;

  private constructor(items: readonly T[], map: (item: T) => Promise<TResult>) {
    this.queue = items.entries();
    this.map = map;
  }

  // Maps the items, at most the limit at once, keeping their order; once one fails, no worker takes another item, and the first failure comes back.
  public static async mapAsync<T, TResult>(items: readonly T[], limit: number, map: (item: T) => Promise<TResult>): Promise<TResult[]> {
    const mapping = new LimitedMap(items, map);
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => mapping.workAsync()));

    return mapping.results;
  }

  private async workAsync(): Promise<void> {
    for (let next = this.queue.next(); !this.hasFailed && next.done !== true; next = this.queue.next()) {
      const [index, item] = next.value;
      try {
        this.results[index] = await this.map(item);
      } catch (error) {
        this.hasFailed = true;
        throw error;
      }
    }
  }
}
