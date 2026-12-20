import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeChange,
  type NodePositionChange,
  type OnSelectionChangeParams,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { GroupBoxData, KnotPositionUpdate, PassageCardData } from '../../protocol/graphTypes';
import type { StoryMapStore } from '../../state/storyMapStore';
import { savePrefs } from '../../state/storyMapStore';
import { useStoreSelector } from '../../state/createStore';
import { useHost } from '../../host/hostAdapter';
import { buildElements } from '../../domain/buildElements';
import {
  CARD_DIMENSIONS,
  GRID_SNAP,
  computeGroupBounds,
  hitTestGroupMembership,
  snapTo,
} from '../../domain/geometry';
import {
  alignNodePositions,
  computeDagreLayout,
  computeGridPackLayout,
  distributeNodePositions,
} from '../../domain/layout';
import { computeReachableSubgraph } from '../../domain/reachability';
import PassageNode from './PassageNode';
import GroupNode, { GroupActionsContext, type GroupActions } from './GroupNode';
import FloatingEdge from './FloatingEdge';
import { FocusModeBar, MultiSelectBar, NodeTooltip, ZoomWidget, type TooltipState } from './CanvasOverlays';
import ContextMenu, { type ContextMenuActions, type ContextMenuState } from '../Overlays/ContextMenu';

const nodeTypes = { passage: PassageNode, group: GroupNode };
const edgeTypes = { straight: FloatingEdge };

function debounce<T extends (...args: never[]) => void>(fn: T, ms: number): T {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return ((...args: Parameters<T>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  }) as T;
}

function GraphCanvasInner({
  store,
  onViewportKnown,
}: {
  store: StoryMapStore;
  onViewportKnown: (vp: { x: number; y: number; zoom: number }) => void;
}) {
  const host = useHost();
  const { fitView, setViewport, getViewport, getNode, screenToFlowPosition, zoomIn, zoomOut } = useReactFlow();

  const graphData = useStoreSelector(store, (s) => s.graphData);
  const hiddenEdgeKinds = useStoreSelector(store, (s) => s.hiddenEdgeKinds);
  const hiddenNodeKinds = useStoreSelector(store, (s) => s.hiddenNodeKinds);
  const colorLens = useStoreSelector(store, (s) => s.colorLens);
  const detailMode = useStoreSelector(store, (s) => s.detailMode);
  const activeVariable = useStoreSelector(store, (s) => s.activeVariable);
  const activeFileFilter = useStoreSelector(store, (s) => s.activeFileFilter);
  const searchQuery = useStoreSelector(store, (s) => s.searchQuery);
  const selectedTags = useStoreSelector(store, (s) => s.selectedTags);
  const showMiniMap = useStoreSelector(store, (s) => s.showMiniMap);
  const snapEnabled = useStoreSelector(store, (s) => s.snapEnabled);
  const focusMode = useStoreSelector(store, (s) => s.focusMode);
  const canvasCommand = useStoreSelector(store, (s) => s.canvasCommand);
  const restoreViewport = useStoreSelector(store, (s) => s.restoreViewport);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [zoomPct, setZoomPct] = useState(100);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);

  const nodesRef = useRef<Node[]>([]);
  const edgesRef = useRef<Edge[]>([]);
  nodesRef.current = nodes;
  edgesRef.current = edges;

  const selectedIdsRef = useRef<Set<string>>(new Set());
  const sessionPositionsRef = useRef(new Map<string, { x: number; y: number }>());
  const initialFitRef = useRef(false);
  const savedVpRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const focusSavedVpRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
  const groupDragRef = useRef<{ groupId: string; moved: boolean } | null>(null);
  const historyRef = useRef<{ items: string[]; idx: number }>({ items: [], idx: -1 });
  const activeTipNodeRef = useRef<string | null>(null);

  const syncHistoryFlags = useCallback(() => {
    const h = historyRef.current;
    store.setState({ canGoBack: h.idx > 0, canGoForward: h.idx < h.items.length - 1 });
  }, [store]);

  const pushHistory = useCallback((name: string) => {
    const h = historyRef.current;
    if (h.items[h.idx] === name) return;
    h.items = h.items.slice(0, h.idx + 1);
    h.items.push(name);
    h.idx = h.items.length - 1;
    if (h.items.length > 100) { h.items.shift(); h.idx--; }
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const sendPositions = useMemo(
    () => debounce((updates: KnotPositionUpdate[]) => {
      if (updates.length > 0) host.send({ command: 'updatePositions', updates });
    }, 150),
    [host],
  );
  const sendViewport = useMemo(
    () => debounce((x: number, y: number, zoom: number) => {
      host.send({ command: 'updateViewport', x, y, zoom });
    }, 500),
    [host],
  );

  const rememberPositions = useCallback((updates: KnotPositionUpdate[]) => {
    for (const u of updates) {
      sessionPositionsRef.current.set(u.passage_name, { x: u.position_x, y: u.position_y });
    }
  }, []);

  const persistMap = useCallback((map: Map<string, { x: number; y: number }>, fitAfter = false) => {
    if (map.size === 0) return;
    const updates: KnotPositionUpdate[] = [];
    setNodes((nds) => nds.map((n) => {
      const p = map.get(n.id);
      if (!p || n.type !== 'passage') return n;
      const d = n.data as PassageCardData;
      if (!d.is_placeholder) {
        updates.push({
          passage_name: n.id,
          position_x: p.x,
          position_y: p.y,
          group: d.group,
          color: d.metadata_color,
        });
      }
      return { ...n, position: p };
    }));
    rememberPositions(updates);
    sendPositions(updates);
    if (fitAfter) {
      requestAnimationFrame(() => {
        fitView({ nodes: [...map.keys()].map((id) => ({ id })), padding: 0.14, duration: 360 });
      });
    }
  }, [setNodes, rememberPositions, sendPositions, fitView]);

  // Build React Flow graph from store state.
  useEffect(() => {
    if (!graphData) return;
    try { savedVpRef.current = getViewport(); } catch { /* ignore */ }

    const { nodes: builtNodes, edges: builtEdges } = buildElements(graphData, {
      hiddenEdgeKinds,
      hiddenNodeKinds,
      sessionPositions: sessionPositionsRef.current,
      detailMode,
      colorLens,
      activeVariable,
    });

    const kept = selectedIdsRef.current;
    if (kept.size > 0) {
      const nextSel: Array<{ id: string; data: PassageCardData }> = [];
      const survivors = new Set<string>();
      builtNodes.forEach((n, i) => {
        if (kept.has(n.id) && n.type === 'passage') {
          survivors.add(n.id);
          builtNodes[i] = { ...n, selected: true };
          const d = n.data as PassageCardData;
          if (!d.is_placeholder) nextSel.push({ id: n.id, data: d });
        }
      });
      selectedIdsRef.current = survivors;
      store.setState({ selectedNodes: nextSel });
    }

    setNodes(builtNodes);
    setEdges(builtEdges);

    if (!initialFitRef.current && builtNodes.length > 0) {
      initialFitRef.current = true;
      requestAnimationFrame(() => fitView({ padding: 0.12, duration: 320 }));
    } else if (savedVpRef.current) {
      const vp = savedVpRef.current;
      requestAnimationFrame(() => setViewport(vp, { duration: 0 }));
    }
  }, [graphData, hiddenEdgeKinds, hiddenNodeKinds, detailMode, colorLens, activeVariable, setNodes, setEdges, fitView, setViewport, getViewport, store]);

  // Live group box bounds tracking.
  useEffect(() => {
    const defaultSize = CARD_DIMENSIONS[detailMode];
    setNodes((nds) => {
      const groups = nds.filter((n) => n.type === 'group' && !(n.data as GroupBoxData).readOnly);
      if (groups.length === 0) return nds;
      const byId = new Map(nds.filter((n) => n.type === 'passage').map((n) => [n.id, n]));
      const patches = new Map<string, { x: number; y: number; w: number; h: number }>();

      for (const g of groups) {
        const rects = ((g.data as GroupBoxData).memberIds ?? [])
          .map((id) => byId.get(id))
          .filter((m): m is Node => !!m && !m.hidden)
          .map((m) => {
            const d = m.data as PassageCardData;
            return { x: m.position.x, y: m.position.y, w: d.size_w ?? defaultSize.width, h: d.size_h ?? defaultSize.height };
          });
        const bounds = computeGroupBounds(rects);
        if (!bounds) continue;
        if (bounds.x !== g.position.x || bounds.y !== g.position.y || bounds.w !== g.style?.width || bounds.h !== g.style?.height) {
          patches.set(g.id, bounds);
        }
      }
      if (patches.size === 0) return nds;
      return nds.map((n) => {
        const p = patches.get(n.id);
        return p ? { ...n, position: { x: p.x, y: p.y }, style: { ...n.style, width: p.w, height: p.h } } : n;
      });
    });
  }, [nodes, detailMode, setNodes]);

  // Composable dimming: search + tag filter + source file filter.
  useEffect(() => {
    const q = searchQuery.toLowerCase().trim();
    const hasFilter = q !== '' || selectedTags.size > 0 || !!activeFileFilter;
    const matched = new Set<string>();
    if (hasFilter) {
      for (const n of nodesRef.current) {
        if (n.type !== 'passage') continue;
        const d = n.data as PassageCardData;
        const okQ = !q || d.label.toLowerCase().includes(q) || d.tags.some((t) => t.toLowerCase().includes(q));
        const okT = selectedTags.size === 0 || d.tags.some((t) => selectedTags.has(t));
        const okF = !activeFileFilter || d.file === activeFileFilter;
        if (okQ && okT && okF) matched.add(n.id);
      }
    }
    setNodes((nds) => nds.map((n) => {
      if (n.type !== 'passage') return n;
      const d = n.data as PassageCardData;
      const dimmed = hasFilter && !matched.has(n.id);
      const highlighted = hasFilter && matched.has(n.id);
      if (d.dimmed === dimmed && d.highlighted === highlighted) return n;
      return { ...n, data: { ...d, dimmed, highlighted } };
    }));
    setEdges((eds) => eds.map((e) => {
      if (!hasFilter) return e.style?.opacity === undefined ? e : { ...e, style: undefined };
      const connected = matched.has(e.source) || matched.has(e.target);
      const opacity = connected ? undefined : 0.06;
      if (e.style?.opacity === opacity) return e;
      return { ...e, style: { ...e.style, opacity } };
    }));
  }, [searchQuery, selectedTags, activeFileFilter, graphData, setNodes, setEdges]);

  // Focus mode (local graph BFS).
  const exitFocus = useCallback(() => {
    store.setState({ focusMode: null });
    if (focusSavedVpRef.current) {
      setViewport(focusSavedVpRef.current, { duration: 280 });
      focusSavedVpRef.current = null;
    }
  }, [store, setViewport]);

  useEffect(() => {
    const allowed = focusMode
      ? computeReachableSubgraph(focusMode.root, edgesRef.current, focusMode.depth, focusMode.direction)
      : null;
    const inSet = (id: string) => allowed?.has(id) ?? true;
    setNodes((nds) => {
      let changed = false;
      const next = nds.map((n) => {
        const vis = n.type === 'group'
          ? (focusMode ? (n.data as GroupBoxData).memberIds.some((id) => inSet(id)) : true)
          : inSet(n.id);
        if (!!n.hidden === vis) { changed = true; return { ...n, hidden: !vis }; }
        return n;
      });
      return changed ? next : nds;
    });
    setEdges((eds) => {
      let changed = false;
      const next = eds.map((e) => {
        const vis = inSet(e.source) && inSet(e.target);
        if (!!e.hidden === vis) { changed = true; return { ...e, hidden: !vis }; }
        return e;
      });
      return changed ? next : eds;
    });
  }, [focusMode, edges, setNodes, setEdges]);

  useEffect(() => {
    if (!focusMode) return;
    const t = setTimeout(() => {
      const visible = nodesRef.current.filter((n) => n.type === 'passage' && !n.hidden).map((n) => ({ id: n.id }));
      if (visible.length > 0) fitView({ nodes: visible, padding: 0.16, duration: 300 });
    }, 60);
    return () => clearTimeout(t);
  }, [focusMode, fitView]);

  // Restore saved viewport before initial fit.
  useEffect(() => {
    if (restoreViewport && !initialFitRef.current) {
      setViewport({ x: restoreViewport.x, y: restoreViewport.y, zoom: restoreViewport.zoom }, { duration: 0 });
    }
  }, [restoreViewport, setViewport]);

  const focusNodeByName = useCallback((name: string, push: boolean) => {
    const target = getNode(name) ?? nodesRef.current.find((n) => n.type === 'passage' && (n.data as PassageCardData).label === name);
    if (!target) return;
    const zoom = Math.max(getViewport().zoom, 0.55);
    fitView({ nodes: [{ id: target.id }], padding: 0.38, duration: 300, minZoom: zoom, maxZoom: Math.max(zoom, 1.2) });
    selectedIdsRef.current = new Set([target.id]);
    setNodes((nds) => nds.map((n) => {
      if (n.type !== 'passage') return n;
      const hit = n.id === target.id;
      return { ...n, selected: hit, data: { ...(n.data as PassageCardData), focused: hit } };
    }));
    const d = target.data as PassageCardData;
    if (!d.is_placeholder) store.setState({ selectedNodes: [{ id: target.id, data: d }] });
    if (push) pushHistory(d.label);
    setTimeout(() => {
      setNodes((nds) => nds.map((n) => n.type === 'passage' ? { ...n, data: { ...(n.data as PassageCardData), focused: false } } : n));
    }, 1100);
  }, [getNode, getViewport, fitView, setNodes, store, pushHistory]);

  // Imperative canvas command dispatcher from TopBar / Drawer / Inspector.
  useEffect(() => {
    if (!canvasCommand) return;
    const defaultSize = CARD_DIMENSIONS[detailMode];
    const toLayoutInput = (n: Node) => {
      const d = n.data as PassageCardData;
      return { id: n.id, x: n.position.x, y: n.position.y, w: d.size_w, h: d.size_h, group: d.group, file: d.file, tags: d.tags, label: d.label };
    };
    switch (canvasCommand.kind) {
      case 'fit':
        fitView({ padding: 0.12, duration: 280 });
        break;
      case 'saveAll': {
        const updates: KnotPositionUpdate[] = nodesRef.current
          .filter((n) => n.type === 'passage' && !(n.data as PassageCardData).is_placeholder)
          .map((n) => {
            const d = n.data as PassageCardData;
            return { passage_name: n.id, position_x: snapTo(n.position.x, snapEnabled), position_y: snapTo(n.position.y, snapEnabled), group: d.group, color: d.metadata_color };
          });
        if (updates.length > 0) host.send({ command: 'saveAllPositions', updates });
        break;
      }
      case 'clearSelection':
        selectedIdsRef.current = new Set();
        setNodes((nds) => nds.map((n) => (n.selected ? { ...n, selected: false } : n)));
        store.setState({ selectedNodes: [] });
        break;
      case 'selectIds': {
        const idSet = new Set(canvasCommand.ids);
        selectedIdsRef.current = idSet;
        setNodes((nds) => nds.map((n) => ({ ...n, selected: idSet.has(n.id) })));
        const sel = nodesRef.current
          .filter((n) => idSet.has(n.id) && n.type === 'passage' && !(n.data as PassageCardData).is_placeholder)
          .map((n) => ({ id: n.id, data: n.data as PassageCardData }));
        store.setState({ selectedNodes: sel });
        break;
      }
      case 'focusNode':
        focusNodeByName(canvasCommand.name, canvasCommand.pushHistory);
        break;
      case 'arrange': {
        const ids = canvasCommand.ids ? new Set(canvasCommand.ids) : canvasCommand.target === 'selection' ? selectedIdsRef.current : null;
        const targets = nodesRef.current.filter((n) => {
          if (n.type !== 'passage') return false;
          const d = n.data as PassageCardData;
          if (d.is_placeholder || d.is_metadata) return false;
          return ids === null || ids.has(n.id);
        });
        const idSet = new Set(targets.map((n) => n.id));
        const subEdges = edgesRef.current.filter((e) => idSet.has(e.source) && idSet.has(e.target)).map((e, i) => ({ id: `a-${i}`, source: e.source, target: e.target }));
        persistMap(computeDagreLayout(targets.map(toLayoutInput), subEdges, canvasCommand.dir, defaultSize), true);
        break;
      }
      case 'gridPack': {
        const targets = nodesRef.current.filter((n) => n.type === 'passage' && !(n.data as PassageCardData).is_placeholder);
        persistMap(computeGridPackLayout(targets.map(toLayoutInput), canvasCommand.groupBy, defaultSize), true);
        break;
      }
      case 'align': {
        const targets = nodesRef.current.filter((n) => n.type === 'passage' && selectedIdsRef.current.has(n.id));
        persistMap(alignNodePositions(targets.map(toLayoutInput), canvasCommand.axis, defaultSize));
        break;
      }
      case 'distribute': {
        const targets = nodesRef.current.filter((n) => n.type === 'passage' && selectedIdsRef.current.has(n.id));
        persistMap(distributeNodePositions(targets.map(toLayoutInput), canvasCommand.axis, defaultSize));
        break;
      }
      case 'historyBack': {
        const h = historyRef.current;
        if (h.idx > 0) { h.idx--; syncHistoryFlags(); focusNodeByName(h.items[h.idx], false); }
        break;
      }
      case 'historyForward': {
        const h = historyRef.current;
        if (h.idx < h.items.length - 1) { h.idx++; syncHistoryFlags(); focusNodeByName(h.items[h.idx], false); }
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasCommand?.ts]);

  const handleNodesChange = useCallback((changes: NodeChange[]) => {
    onNodesChange(changes);
    const dragEnds = changes.filter((c): c is NodePositionChange => c.type === 'position' && c.dragging === false && !!c.position);
    if (dragEnds.length === 0) return;

    const snapped = new Map(dragEnds.map((c) => [c.id, { x: snapTo(c.position!.x, snapEnabled), y: snapTo(c.position!.y, snapEnabled) }]));
    const updates: KnotPositionUpdate[] = [];
    const membershipChanges: Array<{ id: string; group: string | null }> = [];
    const defaultSize = CARD_DIMENSIONS[detailMode];

    setNodes((nds) => {
      const groupBoxes = nds
        .filter((n) => n.type === 'group' && !(n.data as GroupBoxData).readOnly)
        .map((n) => ({ id: n.id, x: n.position.x, y: n.position.y, w: Number(n.style?.width ?? 0), h: Number(n.style?.height ?? 0) }));
      return nds.map((n) => {
        const s = snapped.get(n.id);
        if (!s) return n;
        const d = n.data as PassageCardData;
        if (d.is_placeholder) return { ...n, position: s };
        updates.push({ passage_name: n.id, position_x: s.x, position_y: s.y, group: d.group, color: d.metadata_color });
        const change = hitTestGroupMembership(
          { x: s.x, y: s.y, w: d.size_w ?? defaultSize.width, h: d.size_h ?? defaultSize.height },
          d.group,
          groupBoxes,
        );
        if (change !== undefined) {
          membershipChanges.push({ id: n.id, group: change });
          return { ...n, position: s, data: { ...d, group: change ?? undefined } };
        }
        return { ...n, position: s };
      });
    });

    rememberPositions(updates);
    sendPositions(updates);
    for (const mc of membershipChanges) {
      host.send({ command: 'updatePassageMetadata', passage_name: mc.id, group: mc.group });
    }
  }, [onNodesChange, setNodes, snapEnabled, detailMode, rememberPositions, sendPositions, host]);

  const groupActions = useMemo<GroupActions>(() => ({
    beginGroupDrag: (groupId) => { groupDragRef.current = { groupId, moved: false }; },
    dragGroupBy: (groupId, dx, dy) => {
      const st = groupDragRef.current;
      if (!st || st.groupId !== groupId || (dx === 0 && dy === 0)) return;
      st.moved = true;
      const zoom = getViewport().zoom || 1;
      const fdx = dx / zoom;
      const fdy = dy / zoom;
      setNodes((nds) => nds.map((n) => {
        if (n.id === groupId || (n.type === 'passage' && (n.data as PassageCardData).group === groupId)) {
          return { ...n, position: { x: n.position.x + fdx, y: n.position.y + fdy } };
        }
        return n;
      }));
    },
    endGroupDrag: (groupId) => {
      const st = groupDragRef.current;
      groupDragRef.current = null;
      if (!st || st.groupId !== groupId || !st.moved) return;
      const updates: KnotPositionUpdate[] = [];
      setNodes((nds) => nds.map((n) => {
        if (n.type !== 'passage' || (n.data as PassageCardData).group !== groupId) return n;
        const d = n.data as PassageCardData;
        const pos = { x: snapTo(n.position.x, snapEnabled), y: snapTo(n.position.y, snapEnabled) };
        updates.push({ passage_name: n.id, position_x: pos.x, position_y: pos.y, group: d.group, color: d.metadata_color });
        return { ...n, position: pos };
      }));
      rememberPositions(updates);
      sendPositions(updates);
    },
    commitGroupRename: (groupId, newName) => {
      const members = nodesRef.current.filter((n) => n.type === 'passage' && (n.data as PassageCardData).group === groupId).map((n) => n.id);
      if (members.length > 0) host.send({ command: 'bulkUpdateMetadata', passage_names: members, group: newName });
    },
  }), [getViewport, setNodes, snapEnabled, rememberPositions, sendPositions, host]);

  const handleSelectionChange = useCallback((params: OnSelectionChangeParams) => {
    const sel = params.nodes
      .filter((n) => n.type === 'passage' && !(n.data as PassageCardData).is_placeholder)
      .map((n) => ({ id: n.id, data: n.data as PassageCardData }));
    selectedIdsRef.current = new Set(sel.map((s) => s.id));
    store.setState({ selectedNodes: sel });
  }, [store]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const ids = nodesRef.current.filter((n) => n.type === 'passage' && !(n.data as PassageCardData).is_placeholder).map((n) => n.id);
        store.setState({ canvasCommand: { kind: 'selectIds', ids, ts: Date.now() } });
      } else if (mod && e.key.toLowerCase() === 'd' && selectedIdsRef.current.size === 1) {
        e.preventDefault();
        const [id] = selectedIdsRef.current;
        const n = nodesRef.current.find((x) => x.id === id);
        if (n) {
          const d = n.data as PassageCardData;
          store.setState({ duplicateModal: { sourceName: d.label, sourceFile: d.file, x: n.position.x, y: n.position.y } });
        }
      } else if (e.key === 'Escape') {
        if (ctxMenu) setCtxMenu(null);
        else if (focusMode) exitFocus();
        else store.setState({ canvasCommand: { kind: 'clearSelection', ts: Date.now() } });
      } else if (!mod && !e.altKey && (e.key === 'f' || e.key === 'F' || e.key === '1')) {
        e.preventDefault();
        fitView({ padding: 0.12, duration: 280 });
      } else if (e.key === 'F2' && selectedIdsRef.current.size === 1) {
        e.preventDefault();
        store.setState({ inspectorFocus: { field: 'rename', ts: Date.now() } });
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIdsRef.current.size > 0) {
        e.preventDefault();
        store.setState({ inspectorFocus: { field: 'delete', ts: Date.now() } });
      } else if (!mod && !e.altKey && e.key.toLowerCase() === 'g' && selectedIdsRef.current.size >= 2) {
        e.preventDefault();
        const members = nodesRef.current.filter((n) => selectedIdsRef.current.has(n.id)).map((n) => (n.data as PassageCardData).label);
        store.setState({ groupModal: { mode: 'create', members } });
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        store.setState({ canvasCommand: { kind: 'historyBack', ts: Date.now() } });
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        store.setState({ canvasCommand: { kind: 'historyForward', ts: Date.now() } });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ctxMenu, focusMode, exitFocus, fitView, store]);

  const ctxActions = useMemo<ContextMenuActions>(() => ({
    onOpen: (id) => {
      const n = nodesRef.current.find((x) => x.id === id);
      if (n) { const d = n.data as PassageCardData; host.send({ command: 'openPassage', file: d.file, line: d.line, passageName: d.label }); }
    },
    onPlayFrom: (id) => host.send({ command: 'playFromPassage', passage_name: id }),
    onRename: () => store.setState({ inspectorFocus: { field: 'rename', ts: Date.now() } }),
    onDuplicate: (id) => {
      const n = nodesRef.current.find((x) => x.id === id);
      if (n) { const d = n.data as PassageCardData; store.setState({ duplicateModal: { sourceName: d.label, sourceFile: d.file, x: n.position.x, y: n.position.y } }); }
    },
    onNewLinkedFrom: (id) => {
      const n = nodesRef.current.find((x) => x.id === id);
      if (n) {
        const d = n.data as PassageCardData;
        store.setState({ createModal: { x: Math.round(n.position.x + 240), y: Math.round(n.position.y), linkFrom: d.label } });
      }
    },
    onMoveToFile: (id) => {
      const ids = selectedIdsRef.current.has(id) && selectedIdsRef.current.size > 1 ? selectedIdsRef.current : new Set([id]);
      const list = nodesRef.current.filter((n) => n.type === 'passage' && ids.has(n.id)).map((n) => {
        const d = n.data as PassageCardData;
        return { name: d.label, file: d.file };
      });
      if (list.length > 0) store.setState({ moveModal: list });
    },
    onSetStart: (id) => host.send({ command: 'setStartPassage', passage_name: id }),
    onManualLink: () => store.setState({ inspectorFocus: { field: 'reachable', ts: Date.now() } }),
    onFocusReachable: (id) => {
      if (!focusMode) try { focusSavedVpRef.current = getViewport(); } catch { /* ignore */ }
      store.setState({ focusMode: { root: id, depth: focusMode?.depth ?? 2, direction: focusMode?.direction ?? 'downstream' } });
    },
    onEditTags: () => store.setState({ inspectorFocus: { field: 'tags', ts: Date.now() } }),
    onEditColor: () => store.setState({ inspectorFocus: { field: 'color', ts: Date.now() } }),
    onEditGroup: () => store.setState({ inspectorFocus: { field: 'group', ts: Date.now() } }),
    onGroupSelected: () => {
      const members = nodesRef.current.filter((n) => selectedIdsRef.current.has(n.id)).map((n) => (n.data as PassageCardData).label);
      if (members.length >= 2) store.setState({ groupModal: { mode: 'create', members } });
    },
    onArrangeSelection: (dir) => store.setState({ canvasCommand: { kind: 'arrange', target: 'selection', dir, ts: Date.now() } }),
    onArrangeStory: (dir) => store.setState({ canvasCommand: { kind: 'arrange', target: 'all', dir, ts: Date.now() } }),
    onSelectGroupMembers: (gid) => {
      const ids = nodesRef.current.filter((n) => n.type === 'passage' && (n.data as PassageCardData).group === gid).map((n) => n.id);
      store.setState({ canvasCommand: { kind: 'selectIds', ids, ts: Date.now() } });
    },
    onArrangeGroup: (gid) => {
      const ids = nodesRef.current.filter((n) => n.type === 'passage' && (n.data as PassageCardData).group === gid).map((n) => n.id);
      store.setState({ canvasCommand: { kind: 'arrange', target: 'selection', dir: 'LR', ids, ts: Date.now() } });
    },
    onMoveGroupToFile: (gid) => {
      const list = nodesRef.current.filter((n) => n.type === 'passage' && (n.data as PassageCardData).group === gid).map((n) => {
        const d = n.data as PassageCardData;
        return { name: d.label, file: d.file };
      });
      if (list.length > 0) store.setState({ moveModal: list });
    },
    onRenameGroup: (gid) => {
      const members = nodesRef.current.filter((n) => n.type === 'passage' && (n.data as PassageCardData).group === gid).map((n) => n.id);
      store.setState({ groupModal: { mode: 'rename', oldName: gid, members } });
    },
    onDissolveGroup: (gid) => {
      const members = nodesRef.current.filter((n) => n.type === 'passage' && (n.data as PassageCardData).group === gid).map((n) => n.id);
      if (members.length > 0) host.send({ command: 'bulkUpdateMetadata', passage_names: members, group: null });
    },
    onDelete: () => store.setState({ inspectorFocus: { field: 'delete', ts: Date.now() } }),
    onExitFocus: exitFocus,
    onNewPassageHere: (x, y) => store.setState({ createModal: { x: Math.round(x), y: Math.round(y) } }),
    onNewPassageAtCenter: () => {
      const rect = document.querySelector('.storymap-inner')?.getBoundingClientRect();
      const vp = getViewport();
      const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
      store.setState({ createModal: { x: Math.round((cx - vp.x) / vp.zoom - 80), y: Math.round((cy - vp.y) / vp.zoom - 18) } });
    },
    onCreateGhost: (id) => {
      const n = nodesRef.current.find((x) => x.id === id);
      if (n) store.setState({ createModal: { x: Math.round(n.position.x), y: Math.round(n.position.y), prefillName: (n.data as PassageCardData).label } });
    },
    onFitView: () => fitView({ padding: 0.12, duration: 280 }),
    onSelectAll: () => {
      const ids = nodesRef.current.filter((n) => n.type === 'passage' && !(n.data as PassageCardData).is_placeholder).map((n) => n.id);
      store.setState({ canvasCommand: { kind: 'selectIds', ids, ts: Date.now() } });
    },
    onClearSelection: () => store.setState({ canvasCommand: { kind: 'clearSelection', ts: Date.now() } }),
    onFind: () => store.setState({ findOpen: true }),
    onSaveLayout: () => store.setState({ canvasCommand: { kind: 'saveAll', ts: Date.now() } }),
    onRefresh: () => host.send({ command: 'refreshGraph' }),
    onToggleMiniMap: () => { store.setState((s) => ({ showMiniMap: !s.showMiniMap })); savePrefs(host, store.getState()); },
    onToggleLegend: () => { store.setState((s) => ({ showLegend: !s.showLegend })); savePrefs(host, store.getState()); },
    onToggleSnap: () => { store.setState((s) => ({ snapEnabled: !s.snapEnabled })); savePrefs(host, store.getState()); },
  }), [host, store, focusMode, exitFocus, getViewport, fitView]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [ctxMenu]);

  const focusShownCount = focusMode ? nodes.filter((n) => n.type === 'passage' && !n.hidden).length : 0;

  return (
    <GroupActionsContext.Provider value={groupActions}>
      <div
        className="storymap-inner"
        onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
        onMouseUp={(e) => {
          if (e.button === 3) { e.preventDefault(); store.setState({ canvasCommand: { kind: 'historyBack', ts: Date.now() } }); }
          else if (e.button === 4) { e.preventDefault(); store.setState({ canvasCommand: { kind: 'historyForward', ts: Date.now() } }); }
        }}
        onMouseMove={(e) => {
          if (activeTipNodeRef.current) setTooltip((t) => (t ? { ...t, x: e.clientX, y: e.clientY } : null));
        }}
        onDoubleClick={(e) => {
          const el = e.target as HTMLElement;
          if (el.closest('.react-flow__node,.react-flow__edges,.react-flow__minimap,.zoom-widget,.km-sel-bar,.km-focus-chip')) return;
          const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
          store.setState({ createModal: { x: Math.round(pos.x - 80), y: Math.round(pos.y - 18) } });
        }}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={handleNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStart={(e) => { const m = e as MouseEvent; dragStartRef.current = { x: m.clientX, y: m.clientY }; }}
          onNodeDragStop={(e) => {
            const s = dragStartRef.current; dragStartRef.current = null;
            const m = e as MouseEvent;
            if (s && Math.hypot(m.clientX - s.x, m.clientY - s.y) > 4) {
              suppressClickRef.current = true;
              setTimeout(() => { suppressClickRef.current = false; }, 220);
            }
          }}
          onNodeClick={(e, node) => {
            if (node.type !== 'passage' || suppressClickRef.current || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
            const d = node.data as PassageCardData;
            if (d.is_placeholder) {
              store.setState({ createModal: { x: Math.round(node.position.x), y: Math.round(node.position.y), prefillName: d.label } });
              return;
            }
            pushHistory(d.label);
            host.send({ command: 'openPassage', file: d.file, line: d.line, passageName: d.label });
          }}
          onNodeContextMenu={(e, node) => {
            e.preventDefault();
            if (node.type === 'group') {
              const d = node.data as GroupBoxData;
              if (d.readOnly) return;
              setCtxMenu({ x: e.clientX, y: e.clientY, kind: 'group', nodeId: node.id, memberCount: d.memberIds.length });
              return;
            }
            const d = node.data as PassageCardData;
            if (d.is_placeholder) {
              setCtxMenu({ x: e.clientX, y: e.clientY, kind: 'ghost', nodeId: node.id, ghostName: d.label });
              return;
            }
            if (!selectedIdsRef.current.has(node.id)) {
              selectedIdsRef.current = new Set([node.id]);
              setNodes((nds) => nds.map((n) => ({ ...n, selected: n.id === node.id })));
              store.setState({ selectedNodes: [{ id: node.id, data: d }] });
            }
            setCtxMenu({
              x: e.clientX,
              y: e.clientY,
              kind: 'node',
              nodeId: node.id,
              isStart: d.is_start,
              selectionCount: selectedIdsRef.current.size,
              focusActive: !!focusMode,
            });
          }}
          onPaneContextMenu={(e) => {
            e.preventDefault();
            const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
            const st = store.getState();
            setCtxMenu({
              x: e.clientX,
              y: e.clientY,
              kind: 'pane',
              graphX: pos.x,
              graphY: pos.y,
              selectionCount: selectedIdsRef.current.size,
              minimapOn: st.showMiniMap,
              legendOn: st.showLegend,
              snapOn: st.snapEnabled,
              focusActive: !!st.focusMode,
            });
          }}
          onSelectionChange={handleSelectionChange}
          onNodeMouseEnter={(e, node) => {
            if (node.type !== 'passage') return;
            activeTipNodeRef.current = node.id;
            setTooltip({ x: e.clientX, y: e.clientY, data: node.data as PassageCardData });
          }}
          onNodeMouseLeave={() => { activeTipNodeRef.current = null; setTooltip(null); }}
          onViewportChange={() => {
            try {
              const vp = getViewport();
              onViewportKnown(vp);
              sendViewport(vp.x, vp.y, vp.zoom);
              const pct = Math.round(vp.zoom * 100);
              setZoomPct((p) => (p === pct ? p : pct));
            } catch { /* ignore */ }
          }}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          connectionMode={ConnectionMode.Loose}
          minZoom={0.1}
          maxZoom={4}
          fitView={false}
          snapToGrid={snapEnabled}
          snapGrid={[GRID_SNAP, GRID_SNAP]}
          panOnDrag={[1]}
          panActivationKeyCode="Space"
          selectionOnDrag
          selectionKeyCode={null}
          multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
          zoomOnDoubleClick={false}
          nodesDraggable
          nodesConnectable={false}
          elementsSelectable
          deleteKeyCode={null}
          proOptions={{ hideAttribution: true }}
        >
          {showMiniMap && (
            <MiniMap
              nodeColor={(n) => n.type === 'passage' ? (n.data as PassageCardData).color : 'rgba(148,163,184,0.18)'}
              maskColor="rgba(10,12,18,0.62)"
              pannable
              zoomable
            />
          )}
          <Background variant={BackgroundVariant.Dots} gap={GRID_SNAP} size={1.4} color="rgba(148,163,184,0.11)" />
        </ReactFlow>

        <MultiSelectBar store={store} />
        <FocusModeBar store={store} shownCount={focusShownCount} onExit={exitFocus} />
        <ZoomWidget
          zoomPct={zoomPct}
          onZoomIn={() => zoomIn({ duration: 180 })}
          onZoomOut={() => zoomOut({ duration: 180 })}
          onFit={() => fitView({ padding: 0.12, duration: 280 })}
          onPreset={(v) => {
            if (v === 'fit') { fitView({ padding: 0.12, duration: 280 }); return; }
            const vp = getViewport();
            const rect = document.querySelector('.storymap-inner')?.getBoundingClientRect();
            const cx = rect ? rect.width / 2 : window.innerWidth / 2;
            const cy = rect ? rect.height / 2 : window.innerHeight / 2;
            const scale = v / vp.zoom;
            setViewport({ zoom: v, x: cx - (cx - vp.x) * scale, y: cy - (cy - vp.y) * scale }, { duration: 180 });
          }}
        />
        <NodeTooltip tip={tooltip} />
        {ctxMenu && <ContextMenu menu={ctxMenu} actions={ctxActions} onClose={() => setCtxMenu(null)} />}
      </div>
    </GroupActionsContext.Provider>
  );
}

export default function GraphCanvas({
  store,
  onViewportKnown,
}: {
  store: StoryMapStore;
  onViewportKnown: (vp: { x: number; y: number; zoom: number }) => void;
}) {
  return (
    <div className="storymap-container">
      <ReactFlowProvider>
        <GraphCanvasInner store={store} onViewportKnown={onViewportKnown} />
      </ReactFlowProvider>
    </div>
  );
}
