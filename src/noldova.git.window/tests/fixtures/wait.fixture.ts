/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class Wait {
  private static readonly LIMIT_SHARE: number = 0.9;
  private static readonly POLL_INTERVAL: number = 1;
  private static readonly CLOCK: () => number = performance.now.bind(performance);

  private static limit: number = Number.POSITIVE_INFINITY;
  private static turn: number = 0;

  // A wait in the test that begins fails a little before the test's own limit would, so the failure names what was missing.
  public static beginTest(timeout: number): void {
    Wait.turn++;
    Wait.limit = Wait.CLOCK() + timeout * Wait.LIMIT_SHARE;
  }

  // A wait the test left going polls no more, and nothing after it runs in the tests that follow.
  public static endTest(): void {
    Wait.turn++;
    Wait.limit = Number.POSITIVE_INFINITY;
  }

  public static async until(check: () => boolean): Promise<void> {
    const turn: number = Wait.turn;
    while (!check())
      await Wait.pauseAsync(turn, check);
  }

  public static drainedAsync(): Promise<void> {
    const channel: MessageChannel = new MessageChannel();
    return new Promise<void>(resolve => {
      channel.port1.onmessage = (): void => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
  }

  private static async pauseAsync(turn: number, check: () => boolean): Promise<void> {
    if (turn === Wait.turn && Wait.CLOCK() > Wait.limit)
      throw new Error(`The test's time ran out waiting for ${check.toString()}`);
    await new Promise<void>(resolve => setTimeout(resolve, Wait.POLL_INTERVAL));
    if (turn !== Wait.turn)
      await new Promise<never>(() => undefined);
  }
}
