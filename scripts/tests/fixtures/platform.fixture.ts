/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class PlatformFixture {
  private static readonly ORIGINAL: NodeJS.Platform = process.platform;

  public static use(platform: NodeJS.Platform): void {
    Object.defineProperty(process, "platform", { value: platform });
  }

  public static restore(): void {
    Object.defineProperty(process, "platform", { value: PlatformFixture.ORIGINAL });
  }
}
