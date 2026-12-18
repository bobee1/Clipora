/**
 * The projects list on the home screen: search, sort, and the Recently deleted bin. A deleted project waits there
 * for TRASH_DAYS days, so it can be brought back, and is then removed for good.
 */
export const TRASH_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

export type ProjectSort = 'edited' | 'created' | 'name' | 'length';
export const PROJECT_SORTS: { id: ProjectSort; label: string }[] = [
  { id: 'edited', label: 'Last edited' },
  { id: 'created', label: 'Newest' },
  { id: 'name', label: 'Name' },
  { id: 'length', label: 'Longest' },
];

export interface DraftInfo {
  id: string;
  name: string;
  updatedAt: number;
  createdAt: number;
  /** Seconds. */
  length: number;
  deletedAt?: number;
}

/** Projects whose name has every word of the query (any case, accents ignored), in the chosen order. */
export function filterDrafts<T extends DraftInfo>(list: T[], query: string, sort: ProjectSort): T[] {
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  const hit = list.filter((d) => words.every((w) => fold(d.name).includes(w)));
  const by: Record<ProjectSort, (a: T, b: T) => number> = {
    edited: (a, b) => b.updatedAt - a.updatedAt,
    created: (a, b) => b.createdAt - a.createdAt || b.updatedAt - a.updatedAt,
    name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || b.updatedAt - a.updatedAt,
    length: (a, b) => b.length - a.length || b.updatedAt - a.updatedAt,
  };
  return [...hit].sort(by[sort]);
}

/** Whole days a deleted project has left in the bin (0 means it goes at the next clean-up). */
export function trashDaysLeft(deletedAt: number, now: number): number {
  return Math.max(0, Math.ceil((deletedAt + TRASH_DAYS * DAY - now) / DAY));
}

/** Deleted projects whose time in the bin is up. */
export function trashExpired<T extends { deletedAt?: number }>(list: T[], now: number): T[] {
  return list.filter((d) => d.deletedAt !== undefined && now - d.deletedAt >= TRASH_DAYS * DAY);
}

/** "Project N" with the first N no other project (deleted ones included) uses. */
export function nextProjectName(names: string[]): string {
  const used = new Set(names.map((n) => n.trim().toLowerCase()));
  let n = 1;
  while (used.has(`project ${n}`)) n++;
  return `Project ${n}`;
}

/** A length as m:ss, or h:mm:ss from an hour. */
export function lengthLabel(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}
