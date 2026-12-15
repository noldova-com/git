/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { HostEventKey } from "@noldova/git.hosting.protocol";

import type { IEventsToken } from "../../src/interfaces/i-events-token.ts";
import type { IRelayListener } from "../../src/interfaces/i-relay-listener.ts";
import type { IRelaySocket } from "../../src/interfaces/i-relay-socket.ts";
import type { IRelaySocketHandler } from "../../src/interfaces/i-relay-socket-handler.ts";
import type { IRelaySockets } from "../../src/interfaces/i-relay-sockets.ts";
import type { IRelayTimers } from "../../src/interfaces/i-relay-timers.ts";
import type { IRepositoryIds } from "../../src/interfaces/i-repository-ids.ts";

export class Pending<T> {
  public readonly promise: Promise<T>;
  public resolve: (value: T) => void = () => undefined;
  public reject: (reason: Error) => void = () => undefined;

  public constructor() {
    this.promise = new Promise<T>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }
}

export class DoubleSocket implements IRelaySocket {
  public readonly address: string;
  public readonly handler: IRelaySocketHandler;
  public readonly sent: unknown[] = [];
  public isClosed: boolean = false;

  public constructor(address: string, handler: IRelaySocketHandler) {
    this.address = address;
    this.handler = handler;
  }

  public send(text: string): void {
    this.sent.push(JSON.parse(text));
  }

  public close(): void {
    this.isClosed = true;
  }

  public answer(message: unknown): void {
    this.handler.message(JSON.stringify(message));
  }
}

export class DoubleSockets implements IRelaySockets {
  public readonly opened: DoubleSocket[] = [];

  public get last(): DoubleSocket {
    const socket: DoubleSocket | undefined = this.opened.at(-1);
    if (Object.isUndefined(socket))
      throw new RangeError("No socket was opened.");
    return socket;
  }

  public open(address: string, handler: IRelaySocketHandler): IRelaySocket {
    const socket: DoubleSocket = new DoubleSocket(address, handler);
    this.opened.push(socket);
    return socket;
  }
}

export class DoubleToken implements IEventsToken {
  public answers: (string | null | Error | Pending<string | null>)[] = [];
  public readonly rechecked: string[] = [];
  public reads: number = 0;

  public async readAsync(_signal: AbortSignal): Promise<string | null> {
    this.reads++;
    const answer: string | null | Error | Pending<string | null> | undefined = this.answers.length > 1 ? this.answers.shift() : this.answers[0];
    if (Object.isUndefined(answer))
      return "events-token";
    if (answer instanceof Error)
      throw answer;
    return answer instanceof Pending ? answer.promise : answer;
  }

  public recheck(token: string): void {
    this.rechecked.push(token);
  }
}

export class DoubleIds implements IRepositoryIds {
  public readonly ids: Map<string, string | null | Error | Pending<string | null>> = new Map<string, string | null | Error | Pending<string | null>>();
  public readonly asked: string[] = [];
  public readonly signals: AbortSignal[] = [];

  public async idOfAsync(path: string, signal: AbortSignal): Promise<string | null> {
    this.asked.push(path);
    this.signals.push(signal);
    const id: string | null | Error | Pending<string | null> | undefined = this.ids.get(path);
    if (Object.isUndefined(id))
      return null;
    if (id instanceof Error)
      throw id;
    return id instanceof Pending ? id.promise : id;
  }
}

export class DoubleTimer {
  public readonly delay: number;
  public readonly run: () => void;
  public isStopped: boolean = false;

  public constructor(delay: number, run: () => void) {
    this.delay = delay;
    this.run = run;
  }
}

export class DoubleTimers implements IRelayTimers {
  public readonly started: DoubleTimer[] = [];
  public chance: number = 0.5;

  public start(delay: number, run: () => void): () => void {
    const timer: DoubleTimer = new DoubleTimer(delay, run);
    this.started.push(timer);
    return () => {
      timer.isStopped = true;
    };
  }

  public random(): number {
    return this.chance;
  }

  public fire(): void {
    const timer: DoubleTimer | undefined = this.started.at(-1);
    if (Object.isUndefined(timer) || timer.isStopped)
      throw new RangeError("No timer is running.");
    timer.run();
  }
}

export class HeardRelay implements IRelayListener {
  public readonly heard: string[] = [];

  public noticed(key: HostEventKey): void {
    this.heard.push(`noticed ${JSON.stringify(key.toJson())}`);
  }

  public connected(): void {
    this.heard.push("connected");
  }

  public limitReached(): void {
    this.heard.push("limit");
  }

  public coverageChanged(covered: readonly string[]): void {
    this.heard.push(`covered ${covered.join(" ")}`);
  }
}

export class Settle {
  public static async allAsync(): Promise<void> {
    await new Promise<void>(resolve => setImmediate(resolve));
  }
}
