/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { MethodFailureException } from "@noldova/desktop.runtime";

import { FakeGitHub } from "./fake-github.fixture.ts";

export class ApiOutcome {
  public static codeOf(error: unknown): string | null {
    return error instanceof MethodFailureException ? error.failure.code : null;
  }

  public static failureOf(error: unknown): readonly string[] | null {
    return error instanceof MethodFailureException ? [error.failure.code, error.failure.message] : null;
  }

  public static tagged(body: unknown, tag: string): Response {
    return FakeGitHub.json(body, 200, { ETag: tag });
  }
}
