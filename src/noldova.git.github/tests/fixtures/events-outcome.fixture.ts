/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { EventsRefusedException } from "../../src/exceptions/events-refused.exception.ts";
import { GitHubEvents } from "../../src/services/github-events.ts";
import { FakeGitHub } from "./fake-github.fixture.ts";

export class EventsOutcome {
  public static async refusalOf(response: Response | Error): Promise<readonly unknown[]> {
    const github = new FakeGitHub();
    if (response instanceof Error)
      github.fail(response);
    else
      github.answer(response);
    const error: unknown = await new GitHubEvents(github.fetch).createAsync("gho_token", "https://github.com/octocat/hello-world/pull/1", new AbortController().signal)
      .catch((t: unknown) => t);
    return error instanceof EventsRefusedException ? [error.refusal, error.retryAfter] : [error];
  }
}
