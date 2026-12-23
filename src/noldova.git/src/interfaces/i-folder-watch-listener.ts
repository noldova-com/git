/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export interface IFolderWatchListener {
  // The watch runs. It comes before the watch is given back where a watch runs at once, and later where the system starts it on its own time.
  onStarted(): void;
  // A change of the named file, relative to the folder; null when the system names none or lost some, so anything may have changed.
  onChanged(name: string | null): void;
  // The watch failed and reports nothing more; it is still to be closed.
  onFailed(failure: string): void;
}
