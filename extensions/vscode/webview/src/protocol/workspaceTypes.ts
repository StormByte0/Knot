// Workspace files, project profile, visualization lenses, and layout enums.

export interface WorkspaceFileInfo {
  uri: string;
  name: string;
  kind: 'twee' | 'js' | 'css';
  passageCount: number;
}

export interface ProjectProfileSummary {
  document_count: number;
  passage_count: number;
  special_passage_count: number;
  metadata_passage_count: number;
  unreachable_passage_count: number;
  broken_link_count: number;
  game_loop_count: number;
  total_links: number;
  dead_end_count: number;
  variable_count: number;
  variable_issue_count: number;
  story_name?: string;
  format: string;
  format_version?: string;
  ifid?: string;
  has_story_data: boolean;
  total_word_count: number;
}

export type ColorLens = 'default' | 'file' | 'group' | 'connectivity' | 'variable';

export type CardDetailMode = 'compact' | 'detailed';

export type FocusDirection = 'downstream' | 'upstream' | 'both';

export type PassageSortKey = 'name' | 'file' | 'group' | 'tags' | 'links' | 'issues';

export type PassageIssueFilter = 'all' | 'unreachable' | 'deadend' | 'broken' | 'special';

export type FileSortMode = 'alpha' | 'position' | 'group';

export type AlignAxis = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export type DistributeAxis = 'horizontal' | 'vertical';

export type GridPackGroupBy = 'none' | 'group' | 'tag' | 'file';

export interface StorySettingsDraft {
  story_title?: string;
  start_passage?: string;
  format?: string;
  format_version?: string;
  ifid?: string;
  tag_colors?: Record<string, string>;
}
