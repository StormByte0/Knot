import { describe, expect, it } from 'vitest';
import { matchesIssueFilter, scorePassageMatch, sortPassageNodes } from '../domain/search';
import type { KnotGraphNode } from '../protocol/graphTypes';

function n(id: string, extra: Partial<KnotGraphNode> = {}): KnotGraphNode {
  return {
    id, label: id, file: 'file:///src/main.twee', line: 0, tags: [],
    out_degree: 1, in_degree: 1, is_special: false, is_metadata: false,
    is_unreachable: false, is_start: false, var_writes: [], var_reads: [],
    ...extra,
  };
}

describe('search and sort', () => {
  it('ranks exact > prefix > substring > tag > group > excerpt', () => {
    const a = n('Tavern', { tags: ['pub'], excerpt: 'cozy' });
    expect(scorePassageMatch(a, 'tavern')).toBe(-1);
    expect(scorePassageMatch(a, 'tav')).toBe(0);
    expect(scorePassageMatch(a, 'ver')).toBe(1);
    expect(scorePassageMatch(a, 'pub')).toBe(2);
    expect(scorePassageMatch(a, 'cozy')).toBe(5);
    expect(scorePassageMatch(a, 'nope')).toBeNull();
  });

  it('filters and sorts by issues', () => {
    const items = [
      n('Healthy'),
      n('Dead', { out_degree: 0 }),
      n('Lost', { is_unreachable: true }),
      n('Broken', { is_placeholder: true }),
    ];
    expect(matchesIssueFilter(items[1], 'deadend', new Set())).toBe(true);
    expect(matchesIssueFilter(items[2], 'unreachable', new Set())).toBe(true);
    const sorted = sortPassageNodes(items, 'issues', true, new Set());
    expect(sorted.map((x) => x.id)).toEqual(['Broken', 'Lost', 'Dead', 'Healthy']);
  });
});
