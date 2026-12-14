/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { execFileSync } from "node:child_process";

import "@noldova/context.core";

// The access control lists of real files on macOS and Linux. Linux's are set by Python, since its own tools for them aren't on every machine.
export class AccessLists {
  // The owner and the group as the mode 0640 has them, and the user with the id 1, who may read.
  private static readonly linuxEntries: string = "0200000001000600ffffffff020004000100000004000400ffffffff10000400ffffffff20000000ffffffff";
  // What new files in a folder get: the user with the id 1 may read and write them.
  private static readonly linuxPassedOn: string = "0200000001000700ffffffff020006000100000004000500ffffffff10000700ffffffff20000500ffffffff";

  // Gives a file an entry of its own.
  public static grant(file: string): void {
    if (process.platform === "darwin")
      AccessLists.run("/bin/chmod", "+a", "everyone allow read", file);
    else
      AccessLists.python("os.setxattr(sys.argv[1], 'system.posix_acl_access', bytes.fromhex(sys.argv[2]))", file, AccessLists.linuxEntries);
  }

  // Makes a folder pass an entry on to each file and folder made in it.
  public static passOn(folder: string): void {
    if (process.platform === "darwin")
      AccessLists.run("/bin/chmod", "+a", "everyone allow read,file_inherit,directory_inherit", folder);
    else
      AccessLists.python("os.setxattr(sys.argv[1], 'system.posix_acl_default', bytes.fromhex(sys.argv[2]))", folder, AccessLists.linuxPassedOn);
  }

  // Empty when the file has no entries.
  public static read(file: string): string {
    if (process.platform === "darwin")
      return (AccessLists.run("/bin/ls", "-led", file).match(/^ \d+: .*$/gmu) ?? []).join("\n");
    const name = "system.posix_acl_access";
    return AccessLists.python(`print(os.getxattr(sys.argv[1], '${name}').hex() if '${name}' in os.listxattr(sys.argv[1]) else '')`, file).trim();
  }

  // Clears every entry below a folder on macOS, where one left behind can keep a file from being deleted.
  public static clear(folder: string): void {
    if (process.platform === "darwin")
      AccessLists.run("/bin/chmod", "-R", "-N", folder);
  }

  private static python(script: string, ...scriptArguments: readonly string[]): string {
    return AccessLists.run("python3", "-c", `import os, sys; ${script}`, ...scriptArguments);
  }

  private static run(program: string, ...programArguments: readonly string[]): string {
    return execFileSync(program, programArguments, { encoding: "utf8" });
  }
}
