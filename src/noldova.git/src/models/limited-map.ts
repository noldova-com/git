/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class LimitedMap {

  public static async mapAsync<T, TResult>(items: readonly T[], limit: number, map: (item: T) => Promise<TResult>): Promise<TResult[]> {
    const results: TResult[] = [];
    const queue = items.entries();
    const work = async (): Promise<void> => {
      for (const [index, item] of queue)
        results[index] = await map(item);
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, work));
    return results;
  }
}
