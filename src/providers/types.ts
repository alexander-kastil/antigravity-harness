import type { Asset, HarnessScope, Kind } from '../harness';

export interface KindProvider {
  readonly kinds: Kind[];
  /** Every item of this provider's kinds in one scope, read from disk. Never throws; [] when the scope has none. */
  scan(scope: HarnessScope): Asset[];
  /** Creates an item named `name` in the scope and returns its absolute file path. Creatable kinds only. */
  create?(scope: HarnessScope, kind: Kind, name: string): string;
}
