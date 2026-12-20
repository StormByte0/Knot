import type { KnotGraphNode } from '../protocol/graphTypes';
import type { PassageIssueFilter, PassageSortKey } from '../protocol/workspaceTypes';
import { shortFileName } from './colors';

/** Lower score = stronger match; `null` = no match. */
export function scorePassageMatch(n: KnotGraphNode, rawQuery: string): number | null {
  const q = rawQuery.toLowerCase().trim();
  if (!q) return 0;
  const label = n.label.toLowerCase();
  if (label === q) return -1;
  if (label.startsWith(q)) return 0;
  if (label.includes(q)) return 1;
  if ((n.tags || []).some((t) => t.toLowerCase().includes(q))) return 2;
  if ((n.group || '').toLowerCase().includes(q)) return 3;
  if (shortFileName(n.file).toLowerCase().includes(q)) return 4;
  if ((n.excerpt || '').toLowerCase().includes(q)) return 5;
  return null;
}

export function isDeadEndNode(n: KnotGraphNode): boolean {
  return (
    (n.out_degree || 0) === 0 &&
    !n.is_start &&
    !n.is_special &&
    !n.is_metadata &&
    !n.is_unreachable &&
    !n.is_placeholder
  );
}

export function issueScore(n: KnotGraphNode, brokenSources: ReadonlySet<string>): number {
  let score = 0;
  if (n.is_placeholder) score += 100;
  if (brokenSources.has(n.id)) score += 60;
  if (n.is_unreachable) score += 40;
  if (isDeadEndNode(n)) score += 20;
  return score;
}

export function matchesIssueFilter(
  n: KnotGraphNode,
  filter: PassageIssueFilter,
  brokenSources: ReadonlySet<string>,
): boolean {
  switch (filter) {
    case 'unreachable': return !!n.is_unreachable && !n.is_placeholder;
    case 'deadend':     return isDeadEndNode(n);
    case 'broken':      return !!n.is_placeholder || brokenSources.has(n.id);
    case 'special':     return !!n.is_special || !!n.is_metadata;
    case 'all':
    default:            return true;
  }
}

export function sortPassageNodes(
  nodes: readonly KnotGraphNode[],
  sortKey: PassageSortKey,
  asc: boolean,
  brokenSources: ReadonlySet<string> = new Set(),
): KnotGraphNode[] {
  const factor = asc ? 1 : -1;
  return [...nodes].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'file':
        cmp = shortFileName(a.file).localeCompare(shortFileName(b.file)) || a.line - b.line;
        break;
      case 'group': {
        const ga = a.group || '';
        const gb = b.group || '';
        if (!ga && gb) return 1;
        if (ga && !gb) return -1;
        cmp = ga.localeCompare(gb) || a.label.localeCompare(b.label);
        break;
      }
      case 'tags':
        cmp = (b.tags?.length ?? 0) - (a.tags?.length ?? 0) || a.label.localeCompare(b.label);
        break;
      case 'links':
        cmp = (b.in_degree + b.out_degree) - (a.in_degree + a.out_degree) || a.label.localeCompare(b.label);
        break;
      case 'issues':
        cmp = issueScore(b, brokenSources) - issueScore(a, brokenSources) || a.label.localeCompare(b.label);
        break;
      case 'name':
      default:
        cmp = a.label.localeCompare(b.label);
        break;
    }
    return cmp * factor;
  });
}
