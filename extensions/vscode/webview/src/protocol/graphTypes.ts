// Core graph domain types mirroring `knot/graph` and React Flow node data.

export interface KnotGraphNode {
  id: string;
  label: string;
  file: string;
  line: number;
  tags: string[];
  out_degree: number;
  in_degree: number;
  is_special: boolean;
  is_metadata: boolean;
  is_unreachable: boolean;
  is_start: boolean;
  is_placeholder?: boolean;
  is_entry?: boolean;
  manual_link_source?: string;
  position_x?: number;
  position_y?: number;
  group?: string;
  color?: string;
  size_w?: number;
  size_h?: number;
  var_writes: string[];
  var_reads: string[];
  excerpt?: string;
}

export interface KnotGraphEdge {
  source: string;
  target: string;
  edge_type: string;
  display_text?: string;
}

export interface KnotGameLoop {
  members: string[];
  header: string | null;
  has_mutation: boolean;
}

export interface KnotGraphResponse {
  nodes: KnotGraphNode[];
  edges: KnotGraphEdge[];
  game_loops?: KnotGameLoop[];
  layout?: string;
  tag_colors?: Record<string, string>;
}

export type EdgeKind =
  | 'navigation'
  | 'jump'
  | 'include'
  | 'upstream'
  | 'manual'
  | 'broken';

export const ALL_EDGE_KINDS: EdgeKind[] = [
  'navigation',
  'jump',
  'include',
  'upstream',
  'manual',
  'broken',
];

export type NodeCategory = 'special' | 'metadata' | 'unreachable' | 'ghost';

export const ALL_NODE_CATEGORIES: NodeCategory[] = [
  'special',
  'metadata',
  'unreachable',
  'ghost',
];

export interface KnotPositionUpdate {
  passage_name: string;
  position_x: number;
  position_y: number;
  group?: string;
  color?: string;
}

/** Three-state metadata patch: `undefined` = unchanged, `null` = remove. */
export interface PassageMetadataPatch {
  tags?: string[];
  group?: string | null;
  color?: string | null;
  size?: { width: number; height: number } | null;
  reachable?: string | null;
  position?: { x: number; y: number };
}

export interface BulkMetadataPatch {
  tags?: string[];
  add_tags?: string[];
  remove_tags?: string[];
  group?: string | null;
  color?: string | null;
  size?: { width: number; height: number } | null;
}

export interface PassageCardData extends Record<string, unknown> {
  label: string;
  file: string;
  fileShort: string;
  line: number;
  tags: string[];
  out_degree: number;
  in_degree: number;
  is_special: boolean;
  is_metadata: boolean;
  is_unreachable: boolean;
  is_start: boolean;
  is_placeholder: boolean;
  is_entry: boolean;
  manual_link_source?: string;
  is_dead_end: boolean;
  has_broken_out: boolean;
  color: string;
  metadata_color?: string;
  tag_color?: string;
  size_w?: number;
  size_h?: number;
  var_writes: string[];
  var_reads: string[];
  excerpt: string;
  group?: string;
  dimmed: boolean;
  highlighted: boolean;
  focused: boolean;
  detailMode: 'compact' | 'detailed';
  varRole?: 'write' | 'read' | 'both' | null;
}

export interface GroupBoxData extends Record<string, unknown> {
  label: string;
  memberIds: string[];
  readOnly?: boolean;
  color?: string;
}

export interface StraightEdgeData extends Record<string, unknown> {
  edgeKind: EdgeKind;
  offsetPx: number;
  displayText?: string;
}
