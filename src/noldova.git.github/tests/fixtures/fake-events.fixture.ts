/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { vi } from "vitest";

import { FakeGitHub } from "./fake-github.fixture.ts";
import { Graph } from "./graph.fixture.ts";
import { RefusedRequest } from "./refused-request.fixture.ts";

interface ISubscriptionJson {
  readonly id: string;
  readonly resource_url: string;
  readonly event_types: readonly string[];
  readonly expires_at: string;
}

export class FakeEvents {
  private static readonly day: number = 86_400_000;

  private readonly refusals: RefusedRequest[] = [];
  private made: number = 0;

  public readonly subscriptions: ISubscriptionJson[] = [];
  public readonly requests: string[] = [];
  public readonly reads: string[] = [];
  public readonly states: Map<number, string> = new Map();
  public readonly failing: Set<string> = new Set();
  public readonly refusedTokens: Map<string, RefusedRequest> = new Map();
  public ending: string | null = null;
  public returnsExisting: boolean = false;
  public readonly tokens: Set<string | null> = new Set();
  public readonly streams: Map<string, ReadableStreamDefaultController<Uint8Array>> = new Map();
  public readonly types: readonly string[] = ["com.github.pull_request.check_suite.status.changed.v1", "com.github.pull_request.head.changed.v1",
    "com.github.pull_request.merge_conflict.v1", "com.github.pull_request.review.submitted.v1", "com.github.pull_request.state.changed.v1"];

  public readonly fetch = (url: string, init: RequestInit): Promise<Response> => {
    if (url === "https://api.github.com/graphql")
      return Promise.resolve(this.read(JSON.parse(String(init.body)).variables));
    const path: string = url.slice("https://api.github.com/event-subscriptions".length);
    const token: string | null = new Headers(init.headers).get("Authorization");
    this.tokens.add(token);
    const id: string | undefined = /^\/(?<id>[^/]+)\/events$/.exec(path)?.groups?.["id"];
    const ended: string | undefined = init.method === "DELETE" ? path.slice(1) : undefined;
    const request: string = !Object.isUndefined(ended) ? "delete" : init.method === "POST" ? "create" : Object.isUndefined(id) ? "list" : "open";
    const body: { readonly resource_url: string } | null = request === "create" ? JSON.parse(String(init.body)) : null;
    this.requests.push(Object.isNull(body) ? Object.isUndefined(ended ?? id) ? request : `${request} ${ended ?? id}` : `${request} ${body.resource_url.replace("https://github.com/", "")}`);
    const refusal = this.refusals.find(t => t.request === request);
    if (!Object.isUndefined(refusal)) {
      this.refusals.splice(this.refusals.indexOf(refusal), 1);
      return Promise.resolve(refusal.answer);
    }
    const refused: RefusedRequest | undefined = this.refusedTokens.get(String(token));
    if (!Object.isUndefined(refused))
      return Promise.resolve(refused.answer);
    if (this.failing.has(request))
      return Promise.resolve(new Response(null, { status: 500 }));
    if (!Object.isUndefined(ended))
      return Promise.resolve(this.end(ended));
    if (!Object.isNull(body)) {
      const existing: ISubscriptionJson | undefined = this.returnsExisting ? this.subscriptions.find(t => t.resource_url === body.resource_url) : undefined;
      return Promise.resolve(FakeGitHub.json(existing ?? this.add(body.resource_url), Object.isUndefined(existing) ? 201 : 200));
    }
    return Promise.resolve(Object.isUndefined(id) ? FakeGitHub.json({ subscriptions: this.subscriptions }) : this.open(id));
  };

  public add(address: string, types: readonly string[] = this.types, lasts: number = FakeEvents.day): ISubscriptionJson {
    const subscription: ISubscriptionJson = { id: `s${++this.made}`, resource_url: address, event_types: types,
      expires_at: new Date(Date.now() + lasts).toISOString() };
    this.subscriptions.push(subscription);
    return subscription;
  }

  public refuse(request: string, status: number, headers: Readonly<Record<string, string>> = {}, message: string | null = null): void {
    this.refusals.push(new RefusedRequest(request, status, headers, message));
  }

  public async sendAsync(id: string, text: string): Promise<void> {
    this.streams.get(id)?.enqueue(new TextEncoder().encode(text));
    await vi.advanceTimersByTimeAsync(0);
  }

  public async endAsync(id: string): Promise<void> {
    this.streams.get(id)?.close();
    this.streams.delete(id);
    await vi.advanceTimersByTimeAsync(0);
  }

  public count(request: string): number {
    return this.requests.filter(t => t.startsWith(request)).length;
  }

  private read(variables: Readonly<Record<string, string | number>>): Response {
    const numbers: readonly number[] = Object.entries(variables).filter(([name]) => name.startsWith("number")).map(([, t]) => Number(t));
    this.reads.push(numbers.join(" "));
    if (this.failing.has("read"))
      return new Response(null, { status: 500 });
    return Graph.answer(...numbers.map(t => {
      const state: string = this.states.get(t) ?? "OPEN";
      const { pullRequest } = Object(Graph.pull(t, { state, closedAt: state === "OPEN" ? null : Graph.ended,
        mergedAt: state === "MERGED" ? Graph.ended : null }));
      return { issueOrPullRequest: { __typename: "PullRequest", ...pullRequest } };
    }));
  }

  private end(id: string): Response {
    const index: number = this.subscriptions.findIndex(t => t.id === id);
    if (index >= 0)
      this.subscriptions.splice(index, 1);
    return new Response(null, { status: index < 0 ? 404 : 204 });
  }

  private open(id: string): Response {
    if (!Object.isNull(this.ending))
      return new Response(this.ending, { headers: { "Content-Type": "text/event-stream" } });
    const stream: ReadableStream<Uint8Array> = new ReadableStream({
      start: controller => void this.streams.set(id, controller),
      cancel: () => void this.streams.delete(id)
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
  }
}
