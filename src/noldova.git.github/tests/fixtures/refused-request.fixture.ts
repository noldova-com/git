/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class RefusedRequest {
  public readonly request: string;
  public readonly status: number;
  public readonly headers: Readonly<Record<string, string>>;

  public constructor(request: string, status: number, headers: Readonly<Record<string, string>>) {
    this.request = request;
    this.status = status;
    this.headers = headers;
  }

  public get answer(): Response {
    return new Response(null, { status: this.status, headers: this.headers });
  }
}
