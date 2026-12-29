/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import "@noldova/context.core";

import { Resources } from "../resources.ts";
import { ConfigSetting } from "./config-setting.ts";

export class ConfiguredHooks {
  private readonly events: ReadonlyMap<string, ReadonlySet<string>>;
  private readonly disabled: ReadonlySet<string>;

  private constructor(events: ReadonlyMap<string, ReadonlySet<string>>, disabled: ReadonlySet<string>) {
    this.events = events;
    this.disabled = disabled;
  }

  // Reads the settings in git's order, where a later one counts: an empty event takes back the hook's earlier events, and a later enabled the earlier one, which counts as false only in the word git writes for it.
  public static parse(output: string): ConfiguredHooks {
    const events = new Map<string, Set<string>>();
    const disabled = new Set<string>();
    for (const record of output.split(Resources.nulCharacter)) {
      const valueAt = record.indexOf(Resources.lineEnd);
      const key = valueAt < 0 ? record : record.slice(0, valueAt);
      const value = valueAt < 0 ? "" : record.slice(valueAt + 1);
      const end = key.lastIndexOf(Resources.settingsKeySeparator);
      if (end < Resources.hookPrefix.length)
        continue;
      const name = key.slice(Resources.hookPrefix.length, end);
      const own = events.get(name) ?? new Set<string>();
      events.set(name, own);
      const setting = key.slice(end + 1);
      if (setting === Resources.hookEventSetting) {
        if (value.length === 0)
          own.clear();
        else
          own.add(value);
      } else if (setting === Resources.hookEnabledSetting) {
        if (value === Resources.configFalse)
          disabled.add(name);
        else
          disabled.delete(name);
      }
    }
    return new ConfiguredHooks(events, disabled);
  }

  public runsAt(event: string): boolean {
    return [...this.events].some(([name, events]) => events.has(event) && !this.disabled.has(name));
  }

  // The options that switch every one of these hooks off for one run, or null when a name holds the character that ends an option's key.
  public toOffOptions(): string[] | null {
    const names = [...this.events.keys()];
    if (names.some(t => t.includes(Resources.assignment)))
      return null;
    return names.map(t => new ConfigSetting(Resources.formatHookEnabledKey(t), Resources.configFalse))
      .flatMap(t => [Resources.configOption, Resources.formatSetting(t.key, t.value)]);
  }
}
