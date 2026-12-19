// Canvas editing handlers (authored facets; every edit is a draft op, DIA-9) and the right-click
// menus (DIA-10). Split out of Canvas.tsx (WI-0039).
import { useCallback } from 'react';
import {
  useReactFlow, type NodeMouseHandler, type Node, type NodeChange, type Connection, type EdgeMouseHandler,
} from '@xyflow/react';
import { useStore } from '../store';
import { addEdge as draftAddEdge, moveNode } from '../lib/draft';
import { addBlockAt } from '../lib/actions';
import type { FacetView, ModuleView } from '../types';

export function useEditing(a: {
  mod: ModuleView | undefined; facet: FacetView | undefined;
  dragPos: Record<string, { x: number; y: number }>; setDragPos: React.Dispatch<React.SetStateAction<Record<string, { x: number; y: number }>>>;
}) {
  const { mod, facet, dragPos, setDragPos } = a;
  const rf = useReactFlow();
  const select = useStore((s) => s.select);
  const set = useStore((s) => s.set);
  const changeDraft = useStore((s) => s.changeDraft);
  const onNodeContextMenu: NodeMouseHandler = useCallback(
    (e, n) => {
      e.preventDefault();
      select(n.id);
      set({ menu: { x: e.clientX, y: e.clientY, on: 'node', id: n.id } });
    },
    [select, set],
  );
  const onEdgeContextMenu: EdgeMouseHandler = useCallback(
    (e, ed) => {
      e.preventDefault();
      set({ menu: { x: e.clientX, y: e.clientY, on: 'edge', id: ed.id } });
    },
    [set],
  );
  const onPaneContextMenu = useCallback(
    (e: MouseEvent | React.MouseEvent) => {
      e.preventDefault();
      set({ menu: { x: e.clientX, y: e.clientY, on: 'pane', flow: rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }) } });
    },
    [set, rf],
  );
  const onConnect = useCallback(
    (c: Connection) => {
      if (!mod || !facet || !c.source || !c.target) return;
      changeDraft(mod.id, facet, (d) => draftAddEdge(facet, d, c.source, c.target).draft);
    },
    [mod, facet, changeDraft],
  );
  const onNodesChange = useCallback((changes: NodeChange[]) => {
    const moves: Record<string, { x: number; y: number }> = {};
    for (const c of changes) if (c.type === 'position' && c.position && c.dragging) moves[c.id] = c.position;
    if (Object.keys(moves).length) setDragPos((p) => ({ ...p, ...moves }));
  }, []);
  const onNodeDragStop = useCallback(
    (_e: unknown, n: Node) => {
      const at = dragPos[n.id] ?? n.position;
      if (mod && facet) changeDraft(mod.id, facet, (d) => moveNode(d, n.id, at));
      setDragPos((p) => {
        const q = { ...p };
        delete q[n.id];
        return q;
      });
    },
    [dragPos, mod, facet, changeDraft],
  );
  const onDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.react-flow__pane') || t.closest('.react-flow__node') || t.closest('.react-flow__edge')) return;
      addBlockAt(rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
    },
    [rf],
  );

  return { onNodeContextMenu, onEdgeContextMenu, onPaneContextMenu, onConnect, onNodesChange, onNodeDragStop, onDoubleClick };
}
