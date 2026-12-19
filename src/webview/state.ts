// The shape of the webview's one state object (`state` in core.ts). Fields typed `any` hold reader payloads
// the contract passes as `unknown`.
import type { Field, ScopeView } from '../harness';
import type { Detail, ListLimits } from '../shared/messages';

export interface Draft {
  fields: Field[];
  body: string;
}

export interface State {
  views: ScopeView[];
  openRepos: Set<string>;
  detail?: Detail;
  repo?: string;
  draft?: Draft;
  filter: string;
  expanded: Set<string>;
  listViews: Record<string, string | undefined>;
  foldedGroups: Set<string>;
  /** The left nav is collapsed to the 48px rail. */
  navRail: boolean;
  checks: Record<string, unknown>;
  standard?: unknown;
  lists: ListLimits;
  page?: string;
  /** The session list of each scope, by scope id; undefined until it is asked for. */
  sessions: Record<string, any[] | null | undefined>;
  allSessions: Set<string>;
  /** The session on screen: its id, its scope and its steps once read. */
  session?: any;
  sessionsPage?: any;
  sessionView: string;
  detailMode: string;
  detailTabs: Record<string, string>;
  history: string[];
  /** The Browse page's search: the text typed, what the last search answered, and whether one is running. */
  skillsCatalogQuery?: string;
  skillsCatalogResult?: any;
  skillsCatalogBusy?: boolean;
  kindPage?: string;
  /** The filter typed on a list page. */
  coworkFilter?: string;
}
