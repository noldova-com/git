/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { MethodFailureException } from "@noldova/desktop.runtime";

import { FakeAzure } from "./fake-azure.fixture.ts";

export class ApiOutcome {
  public static failureOf(error: unknown): readonly string[] | null {
    return error instanceof MethodFailureException ? [error.failure.code, error.failure.message] : null;
  }

  public static detailsOf(error: unknown): unknown {
    return error instanceof MethodFailureException ? error.failure.details ?? null : null;
  }

  public static failedAsync(written: Promise<unknown>): Promise<unknown> {
    return written.then(() => null, (error: unknown) => ApiOutcome.failureOf(error));
  }

  public static denied(): Response {
    return FakeAzure.json({ message: "Access denied." }, 403);
  }

  public static unread(status: number, type: string, dropped: number[]): Response {
    return new Response(new ReadableStream<Uint8Array>({ cancel: () => void dropped.push(status) }), { status, headers: { "Content-Type": type } });
  }
}
