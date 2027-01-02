/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";
import assert from "node:assert/strict";

import { describe, test } from "vitest";

import { OutputCleaner } from "../../src/services/output-cleaner.ts";

const ESCAPE = "\u001b";
const TOKEN = `ghp_${"a1".repeat(18)}`;

describe("OutputCleaner", () => {
  test.each([
    ["fatal: https://person:made-up@github.com/a/b.git and ssh://git@host/c and https://host/d", "fatal: https://github.com/a/b.git and ssh://host/c and https://host/d"],
    ["1git+ssh://agent@host/r, ://user@host and ./https://x@y", "1git+ssh://host/r, ://user@host and ./https://y"],
    ["name@host: denied.\nfatal: 'git@github.com:org/r.git' and (me@[::1]:r) from <a@b.example> or a@b.example.",
      "host: denied.\nfatal: 'github.com:org/r.git' and ([::1]:r) from <a@b.example> or a@b.example."],
    ["unable to access 'https://person:made@up@host:8443/r/': refused", "unable to access 'https://host:8443/r/': refused"],
    ["https://person:made/up@host/r", "https://host/r"],
    ["https://person:it's@host/r", "https://host/r"],
    ["https://host/@scope/package and https://[::1]:80/r and https://host: no", "https://host/@scope/package and https://[::1]:80/r and https://host: no"],
    ["'https://host/r?access_token=made-up#part': (https://host?key=made-up) https://host#made-up", "'https://host/r': (https://host) https://host"]
  ])("takes the name, password, query and fragment out of an address: %s", (text, expected) => {
    assert.deepEqual([OutputCleaner.cleanAddresses(text), OutputCleaner.clean(text)], [expected, expected]);
  });

  test.each([
    ["a\r\nb\rc\u2028d", "a\nb\nc\nd"],
    [`${ESCAPE}[1;31mred${ESCAPE}[0m\tand\u009b2K plain${ESCAPE}(B`, "red\tand plain"],
    [`${ESCAPE}]8;;https://host/made-up${ESCAPE}\\link${ESCAPE}]8;;${ESCAPE}\\ ${ESCAPE}]0;title\u0007end`, "link end"],
    [`${ESCAPE}]0;never ended\nnext`, "\nnext"],
    ["a\u0000b\u0008c\u202edcba\u202c\u2066x\u2069", "abcdcbax"],
    [`https://person:ma${ESCAPE}[0mde-up@host/r`, "https://host/r"]
  ])("leaves plain text, with line ends and tabs: %j", (text, expected) => {
    assert.equal(OutputCleaner.clean(text), expected);
  });

  test.each([
    ["Authorization: Basic made-up\nnext", "(hidden)\nnext"],
    ["> proxy-authorization: made-up\n  made-up more\n\tand more\nnext", "(hidden)\nnext"],
    ["=> Send header: COOKIE: a=made-up", "(hidden)"],
    ["Set-Cookie: a=made-up\nCookie: b=made-up\n c", "(hidden)\n(hidden)"],
    ["http.extraHeader=AUTHORIZATION: bearer made-up", "(hidden)"]
  ])("leaves out a header that signs in, with the lines that go on with it: %j", (text, expected) => {
    assert.equal(OutputCleaner.clean(text), expected);
  });

  test("leaves out git's trace with what follows it, up to git's next message", () => {
    const trace = "12:00:00.123456 http.c:623              => Send header: X-Key: made-up";

    assert.equal(OutputCleaner.clean(`before\n${trace}\nmade-up\n  made-up\n${trace}\nfatal: it failed\nafter`), "before\n(Git's trace is left out.)\nfatal: it failed\nafter");
  });

  test.each([
    ["username=person\npassword=made up\nhost=github.com", "username=person\npassword=(hidden)\nhost=github.com"],
    ["credential=made-up\noauth_refresh_token=made-up\nGITHUB_TOKEN = made-up", "credential=(hidden)\noauth_refresh_token=(hidden)\nGITHUB_TOKEN =(hidden)"],
    ['{"access_token": "made-up"}', '{"access_token":(hidden)'],
    ["token: expired, password: wrong", "token: expired, password: wrong"],
    ["GET /r/info/refs?service=x&key=made-up HTTP/1.1", "GET /r/info/refs HTTP/1.1"],
    ["< location: /r?key=made-up\nLocation: https://person:made-up@host/r?key=made-up", "< location: /r\nLocation: https://host/r"],
    ["sent Bearer made-up-made-up-1 to it", "sent Bearer (hidden) to it"],
    [`a ${TOKEN}, github_pat_${"b2".repeat(20)} glpat-${"c-3".repeat(8)} npm_${"d4".repeat(18)}`, "a (hidden), (hidden) (hidden) (hidden)"],
    ["Basic authentication isn't supported", "Basic authentication isn't supported"]
  ])("hides a secret's value, and keeps what it belongs to: %j", (text, expected) => {
    assert.equal(OutputCleaner.clean(text), expected);
  });

  test("keeps git's own messages as they are", () => {
    const text = "To https://github.com/a/b.git\n ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs\nhint: Updates were rejected\n\n  indented: @user a@b.example\n";

    assert.equal(OutputCleaner.clean(text), text);
  });

  test("reads a line as long as the capture's limit", () => {
    const long = 64 * 1024;

    for (const part of ["a", "a_", "://", "@", "x@", `${ESCAPE}]`, "token", "a.b:", " ", "GET "])
      assert.ok(OutputCleaner.clean(part.repeat(long / part.length)).length <= long);
  });

  test("cuts at the limit, the note counted in, and splits no character", () => {
    assert.deepEqual([OutputCleaner.cut("x".repeat(20), 20), OutputCleaner.cut("x".repeat(21), 20), OutputCleaner.cut(`${"x".repeat(11)}\u{1f600}${"x".repeat(20)}`, 20)],
      ["x".repeat(20), `${"x".repeat(12)}\n… (cut)`, `${"x".repeat(11)}\n… (cut)`]);
  });
});
