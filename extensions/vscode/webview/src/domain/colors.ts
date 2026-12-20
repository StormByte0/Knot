import type { KnotGraphNode } from '../protocol/graphTypes';
import type { ColorLens } from '../protocol/workspaceTypes';

export const PALETTE = {
  normal:      '#3a7ca5',
  start:       '#2f9e6e',
  special:     '#d97b3f',
  metadata:    '#8e5bc0',
  unreachable: '#a87534',
  broken:      '#f87171',
  ghost:       '#f87171',
  edgeNav:     '#8494ab',
  edgeJump:    '#a78bfa',
  edgeInclude: '#60a5fa',
  edgeUp:      '#64748b',
  edgeBroken:  '#f87171',
  edgeManual:  '#f0b429',
  varWrite:    '#ef8354',
  varRead:     '#4ea8de',
  varBoth:     '#b084f5',
  varNone:     '#3a4152',
} as const;

export const COLOR_PRESETS: Array<{ value: string; label: string }> = [
  { value: '#2d6a9f', label: 'Ocean' },
  { value: '#2f9e6e', label: 'Emerald' },
  { value: '#d97b3f', label: 'Ember' },
  { value: '#8e5bc0', label: 'Violet' },
  { value: '#c98a1f', label: 'Amber' },
  { value: '#c64242', label: 'Crimson' },
  { value: '#1f8a8c', label: 'Teal' },
  { value: '#c24d89', label: 'Rose' },
  { value: '#607d8b', label: 'Slate' },
  { value: '#6b8e23', label: 'Moss' },
];

const DETERMINISTIC_SWATCHES = [
  '#3b82f6', '#10b981', '#f59e0b', '#a855f7', '#06b6d4',
  '#ec4899', '#84cc16', '#f97316', '#6366f1', '#14b8a6',
  '#e11d48', '#8b5cf6',
];

/** Stable, readable swatch color derived from an arbitrary key (file or group). */
export function hashColor(key: string): string {
  if (!key) return PALETTE.normal;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return DETERMINISTIC_SWATCHES[Math.abs(h) % DETERMINISTIC_SWATCHES.length];
}

export function shortFileName(uriOrPath: string): string {
  if (!uriOrPath) return '';
  const cleaned = uriOrPath.replace(/\\/g, '/');
  const tail = cleaned.split('/').pop() || cleaned;
  try {
    return decodeURIComponent(tail);
  } catch {
    return tail;
  }
}

export function categoryColor(n: KnotGraphNode): string {
  if (n.is_placeholder) return PALETTE.ghost;
  if (n.is_unreachable) return PALETTE.unreachable;
  if (n.is_start) return PALETTE.start;
  if (n.is_metadata) return PALETTE.metadata;
  if (n.is_special) return PALETTE.special;
  return PALETTE.normal;
}

/** First matching tag color from `StoryData["tag-colors"]`, if any. */
export function firstTagColor(
  tags: readonly string[],
  tagColors?: Readonly<Record<string, string>>,
): string | undefined {
  if (!tagColors || tags.length === 0) return undefined;
  for (const t of tags) {
    const c = tagColors[t];
    if (c) return c;
  }
  return undefined;
}

export function variableRoleOf(
  n: KnotGraphNode,
  activeVariable: string | null,
): 'write' | 'read' | 'both' | null {
  if (!activeVariable) return null;
  const writes = (n.var_writes || []).includes(activeVariable);
  const reads = (n.var_reads || []).includes(activeVariable);
  if (writes && reads) return 'both';
  if (writes) return 'write';
  if (reads) return 'read';
  return null;
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

/** Heat ramp from cool slate-blue (0 links) → cyan → amber → coral (max). */
function connectivityColor(degree: number, maxDegree: number): string {
  if (maxDegree <= 0) return '#3a4f66';
  const t = Math.max(0, Math.min(1, degree / maxDegree));
  const stops: Array<[number, number, number]> = [
    [52, 73, 102],   // cool slate
    [56, 148, 178],  // teal
    [224, 168, 56],  // amber
    [232, 86, 86],   // coral
  ];
  const scaled = t * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  const r = lerpChannel(a[0], b[0], frac).toString(16).padStart(2, '0');
  const g = lerpChannel(a[1], b[1], frac).toString(16).padStart(2, '0');
  const bl = lerpChannel(a[2], b[2], frac).toString(16).padStart(2, '0');
  return `#${r}${g}${bl}`;
}

export interface ColorResolveOptions {
  tagColors?: Readonly<Record<string, string>>;
  maxDegree?: number;
  activeVariable?: string | null;
}

export function resolveNodeColor(
  n: KnotGraphNode,
  lens: ColorLens,
  opts: ColorResolveOptions = {},
): string {
  if (n.is_placeholder) return PALETTE.ghost;

  switch (lens) {
    case 'file':
      return hashColor(n.file || 'unassigned');
    case 'group':
      return n.group ? hashColor(n.group) : '#464d5e';
    case 'connectivity':
      return connectivityColor((n.in_degree || 0) + (n.out_degree || 0), opts.maxDegree ?? 1);
    case 'variable': {
      const role = variableRoleOf(n, opts.activeVariable ?? null);
      if (role === 'both') return PALETTE.varBoth;
      if (role === 'write') return PALETTE.varWrite;
      if (role === 'read') return PALETTE.varRead;
      if (opts.activeVariable) return PALETTE.varNone;
      const hasWrites = (n.var_writes?.length ?? 0) > 0;
      const hasReads = (n.var_reads?.length ?? 0) > 0;
      if (hasWrites && hasReads) return PALETTE.varBoth;
      if (hasWrites) return PALETTE.varWrite;
      if (hasReads) return PALETTE.varRead;
      return PALETTE.varNone;
    }
    case 'default':
    default:
      if (n.color) return n.color;
      return firstTagColor(n.tags || [], opts.tagColors) ?? categoryColor(n);
  }
}
