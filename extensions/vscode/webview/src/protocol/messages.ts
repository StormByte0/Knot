// Host-agnostic discriminated unions for Story Map ↔ Host communication.

import type {
  KnotGraphResponse,
  KnotPositionUpdate,
} from './graphTypes';
import type {
  FileSortMode,
  ProjectProfileSummary,
  StorySettingsDraft,
  WorkspaceFileInfo,
} from './workspaceTypes';

export type HostCommand =
  | { command: 'refreshGraph' }
  | { command: 'openPassage'; file: string; line: number; passageName: string }
  | { command: 'openFile'; file: string }
  | { command: 'updatePositions'; updates: KnotPositionUpdate[] }
  | { command: 'saveAllPositions'; updates: KnotPositionUpdate[] }
  | { command: 'updateViewport'; x: number; y: number; zoom: number }
  | {
      command: 'updatePassageMetadata';
      passage_name: string;
      tags?: string[];
      group?: string | null;
      color?: string | null;
      size?: { width: number; height: number } | null;
      reachable?: string | null;
      position?: { x: number; y: number };
    }
  | {
      command: 'bulkUpdateMetadata';
      passage_names: string[];
      tags?: string[];
      add_tags?: string[];
      remove_tags?: string[];
      group?: string | null;
      color?: string | null;
      size?: { width: number; height: number } | null;
    }
  | {
      command: 'createPassage';
      name: string;
      tags?: string[];
      position?: { x: number; y: number };
      target_file?: string;
      new_file?: string;
      color?: string;
      group?: string;
      link_from?: string;
    }
  | {
      command: 'movePassages';
      passage_names: string[];
      target_file?: string;
      new_file?: string;
    }
  | {
      command: 'duplicatePassage';
      source_name: string;
      new_name: string;
      target_file?: string;
      position?: { x: number; y: number };
      open_after?: boolean;
    }
  | { command: 'deletePassage'; passage_name: string; strip_links?: boolean }
  | { command: 'deletePassages'; passage_names: string[]; strip_links?: boolean }
  | { command: 'renamePassage'; name: string; new_name: string }
  | { command: 'setStartPassage'; passage_name: string }
  | { command: 'sortFilePassages'; file_uri: string; mode: FileSortMode; pin_special: boolean }
  | ({ command: 'updateStorySettings' } & StorySettingsDraft)
  | { command: 'generateIfid' }
  | { command: 'buildStory' }
  | { command: 'playStory' }
  | { command: 'playFromPassage'; passage_name: string }
  | { command: 'toggleWatch' }
  | { command: 'configureStoryFormats' }
  | { command: 'log'; level: 'error' | 'warn' | 'info'; message: string };

export type HostEvent =
  | { command: 'updateGraph'; data: KnotGraphResponse }
  | { command: 'focusNode'; passageName: string }
  | { command: 'restoreViewport'; x: number; y: number; zoom: number }
  | {
      command: 'updateWorkspaceFiles';
      tweeFiles: WorkspaceFileInfo[];
      jsFiles: WorkspaceFileInfo[];
      cssFiles: WorkspaceFileInfo[];
      sourceDir?: string;
    }
  | {
      command: 'updateProjectInfo';
      profile: ProjectProfileSummary | null;
      watchActive: boolean;
    }
  | { command: 'ifidGenerated'; ifid: string };
