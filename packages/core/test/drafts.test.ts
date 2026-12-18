import { describe, expect, it } from 'vitest';
import { filterDrafts, lengthLabel, nextProjectName, trashDaysLeft, trashExpired, TRASH_DAYS } from '../src/index';

const DAY = 86400000;
const d = (id: string, name: string, updatedAt: number, createdAt: number, length: number, deletedAt?: number) => ({ id, name, updatedAt, createdAt, length, deletedAt });
const list = [d('a', 'Beach trip', 300, 100, 20), d('b', 'Café opening', 500, 50, 90), d('c', 'Project 10', 100, 300, 5), d('d', 'Project 2', 200, 200, 45)];

describe('projects list', () => {
  it('searches by every word, ignoring case and accents', () => {
    expect(filterDrafts(list, 'cafe', 'edited').map((x) => x.id)).toEqual(['b']);
    expect(filterDrafts(list, 'PROJECT', 'edited').map((x) => x.id)).toEqual(['d', 'c']);
    expect(filterDrafts(list, 'beach  TRIP', 'edited').map((x) => x.id)).toEqual(['a']);
    expect(filterDrafts(list, 'nothing', 'edited')).toEqual([]);
    expect(filterDrafts(list, '  ', 'edited')).toHaveLength(4);
  });
  it('sorts by last edited, newest, name (numbers in order) and length', () => {
    expect(filterDrafts(list, '', 'edited').map((x) => x.id)).toEqual(['b', 'a', 'd', 'c']);
    expect(filterDrafts(list, '', 'created').map((x) => x.id)).toEqual(['c', 'd', 'a', 'b']);
    expect(filterDrafts(list, '', 'name').map((x) => x.id)).toEqual(['a', 'b', 'd', 'c']);
    expect(filterDrafts(list, '', 'length').map((x) => x.id)).toEqual(['b', 'd', 'a', 'c']);
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('keeps deleted projects for 30 days', () => {
    const now = 100 * DAY;
    expect(TRASH_DAYS).toBe(30);
    expect(trashDaysLeft(now, now)).toBe(30);
    expect(trashDaysLeft(now - 29.5 * DAY, now)).toBe(1);
    expect(trashDaysLeft(now - 31 * DAY, now)).toBe(0);
    const t = [d('x', 'x', 0, 0, 0, now - 30 * DAY), d('y', 'y', 0, 0, 0, now - 29 * DAY), d('z', 'z', 0, 0, 0)];
    expect(trashExpired(t, now).map((x) => x.id)).toEqual(['x']);
  });
  it('names a new project with the first free number', () => {
    expect(nextProjectName([])).toBe('Project 1');
    expect(nextProjectName(['Project 1', 'project 2', 'Project 4'])).toBe('Project 3');
  });
  it('writes lengths as m:ss or h:mm:ss', () => {
    expect(lengthLabel(0)).toBe('0:00');
    expect(lengthLabel(65.4)).toBe('1:05');
    expect(lengthLabel(3725)).toBe('1:02:05');
  });
});
