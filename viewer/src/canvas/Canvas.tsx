import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow, Background, BackgroundVariant, MiniMap, ConnectionMode, type NodeMouseHandler,
} from '@xyflow/react';

import { useStore, useCurrent, useDraft } from '../store';
import { mergeDraft } from '../lib/draft';
import { SketchLayer, SketchTools } from './Sketch';
import { layoutFacet, type Layout, type Dir } from '../lib/layout';
import { drillTarget, type ModelIndex } from '../lib/model';
import { useIsPhone, useReducedMotion } from '../lib/hooks';
import { nodeTypes } from './nodes';
import { edgeTypes, EdgeMarkers } from './edges';
import { layerColor } from '../lib/theme';
import { READABLE, fitZoom, useFraming } from './framing';
import { useFlowElements } from './elements';
import { useEditing } from './editing';
import { Zoom, Empty } from './Controls';

const versions = new WeakMap<object, number>();
let vcount = 0;
const versionOf = (ix: ModelIndex) => {
  let v = versions.get(ix);
  if (!v) versions.set(ix, (v = ++vcount));
  return v;
};


export function Canvas() {
  const { mod, facet } = useCurrent();
  const ix = useStore((s) => s.ix)!;
  const selected = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const navigate = useStore((s) => s.navigate);
  const fitNonce = useStore((s) => s.fitNonce);
  const focus = useStore((s) => s.focus);
  const set = useStore((s) => s.set);
  const draft = useDraft(mod?.id, facet);
  const merged = useMemo(() => (facet ? mergeDraft(facet, draft) : null), [facet, draft]);
  const editable = !!facet && !facet.derived;
  const [dragPos, setDragPos] = useState<Record<string, { x: number; y: number }>>({});
  const isPhone = useIsPhone();
  const reduced = useReducedMotion();
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [lay, setLay] = useState<{ key: string; L: Layout; refresh: boolean } | null>(null);
  // what the last layout run was for: a run that differs only by the model (a live refresh) keeps the canvas
  // shown and the viewport where the person left it — no fade, no re-fit (the "flicker" while typing)
  const lastRun = useRef('');
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // the overview map covers blocks on a small canvas: off there by default, one click to show (WI-0044 review)
  const [map, setMap] = useState<boolean | null>(null);
  const showMap = map ?? size.w >= 1000;
  const lastTap = useRef<{ id: string; t: number } | null>(null);
  const dur = reduced ? 0 : 260;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const viewKey = mod && facet ? `${mod.id}|${facet.id}` : '';
  const sizeReady = size.w > 0 && size.h > 0;
  const aspectBucket = size.w > size.h ? 1.6 : 0.62;

  // ---- layout (cached per module/facet/direction) ----
  useEffect(() => {
    if (!mod || !facet || !sizeReady) {
      setLay(null);
      lastRun.current = '';
      return;
    }
    let cancel = false;
    const runKey = `${viewKey}|${isPhone}|${aspectBucket}`;
    const refresh = lastRun.current === runKey; // this view is already on screen
    if (!refresh) setReady(false);
    setErr(null);
    const ver = versionOf(ix);
    (async () => {
      const authored: Dir = facet.direction === 'DOWN' ? 'DOWN' : 'RIGHT';
      let L = await layoutFacet(ver, mod.id, facet, authored, aspectBucket, isPhone);
      if (isPhone) {
        // phones: a wide RIGHT flow reads better top-down
        if (L.dir === 'RIGHT' && L.width > 2.2 * size.w) L = await layoutFacet(ver, mod.id, facet, 'DOWN', aspectBucket, true);
      } else if (fitZoom(L, size.w, size.h, false) < READABLE.desk) {
        // desktop: if the authored direction would only fit at an unreadable zoom, try the other one
        const alt = await layoutFacet(ver, mod.id, facet, authored === 'RIGHT' ? 'DOWN' : 'RIGHT', aspectBucket);
        if (fitZoom(alt, size.w, size.h, false) > fitZoom(L, size.w, size.h, false) * 1.35) L = alt;
      }
      if (cancel) return;
      lastRun.current = runKey;
      setLay((prev) => (refresh && prev && prev.key === viewKey && sameLayout(prev.L, L) ? prev : { key: viewKey, L, refresh }));
    })().catch((e) => !cancel && setErr(String(e?.message ?? e)));
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ix, viewKey, isPhone, sizeReady, aspectBucket]);

  const current = lay && lay.key === viewKey ? lay.L : null;
  const refresh = !!lay && lay.key === viewKey && lay.refresh;

  const { nodes, edges } = useFlowElements({ ix, mod, facet, merged, current, selected, editable, isPhone, dragPos });
  const { frame, partial, reveal } = useFraming({ current, refresh, size, isPhone, dur, wrap, selected, fitNonce, focus, setReady });
  const { onNodeContextMenu, onEdgeContextMenu, onPaneContextMenu, onConnect, onNodesChange, onNodeDragStop, onDoubleClick } = useEditing({ mod, facet, dragPos, setDragPos });

  const drill = useCallback(
    (id: string) => {
      const n = facet?.nodes.find((x) => x.id === id);
      if (!n || !mod) return;
      const t = drillTarget(ix, n, mod.id);
      if (t.view) navigate(t.view);
    },
    [facet, mod, ix, navigate],
  );

  const onNodeClick: NodeMouseHandler = useCallback(
    (_e, n) => {
      const now = performance.now();
      const lt = lastTap.current;
      if (lt && lt.id === n.id && now - lt.t < 350) {
        lastTap.current = null;
        drill(n.id);
        return;
      }
      lastTap.current = { id: n.id, t: now };
      select(n.id);
      reveal(n.id);
    },
    [drill, select, reveal],
  );

  if (!mod) return null;

  return (
    <div ref={wrap} className={`relative h-full w-full overflow-hidden ${editable ? 'fx-editable' : ''}`} data-testid="canvas" data-editable={editable ? '1' : '0'} onDoubleClick={onDoubleClick}>
      <EdgeMarkers />
      {!facet ? (
        <Empty title="No facets yet" text={`“${mod.title}” has no views. Add a facet under facets/ or let the engine derive one from the module's files.`} />
      ) : facet.nodes.length === 0 ? (
        <Empty title="Empty facet" text={`“${facet.title}” has no blocks.`} />
      ) : err ? (
        <Empty title="Layout failed" text={err} />
      ) : (
        <div className="absolute inset-0 transition-opacity ease-out" data-testid="canvas-layer" style={{ opacity: ready ? 1 : 0, transitionDuration: reduced ? '0ms' : '200ms' }}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodeClick={onNodeClick}
            onPaneClick={() => { select(null); set({ menu: null }); }}
            onNodeContextMenu={onNodeContextMenu}
            onEdgeContextMenu={onEdgeContextMenu}
            onPaneContextMenu={onPaneContextMenu}
            onConnect={onConnect}
            onNodesChange={onNodesChange}
            onNodeDragStop={onNodeDragStop}
            connectionMode={ConnectionMode.Loose}
            nodesDraggable={false}
            nodesConnectable={editable}
            elementsSelectable
            selectNodesOnDrag={false}
            zoomOnDoubleClick={false}
            panOnScroll={!isPhone}
            zoomOnPinch
            minZoom={0.08}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
            colorMode="dark"
            fitView={false}
            onlyRenderVisibleElements={false}
          >
            <SketchLayer />
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.1} color="rgba(255,255,255,0.075)" />
            {!isPhone && partial && showMap && (
              <MiniMap
                style={{ width: 168, height: 112 }}
                pannable
                zoomable
                className="fx-minimap"
                maskColor="rgba(11,15,13,0.72)"
                nodeColor={(n) => (n.type === 'fgroup' ? 'rgba(255,255,255,0.04)' : n.data?.layer ? layerColor(n.data.layer as string) : '#34403a')}
                nodeStrokeWidth={0}
                bgColor="#0d1210"
              />
            )}
          </ReactFlow>
        </div>
      )}
      {facet && facet.nodes.length > 0 && <Zoom onFit={() => frame('all')} phone={isPhone} map={!isPhone && partial ? { on: showMap, toggle: () => setMap(!showMap) } : undefined} />}
      {facet && facet.nodes.length > 0 && <SketchTools />}
    </div>
  );
}

/** Two layouts place every block and route every link the same way (a live refresh that changed nothing drawn). */
function sameLayout(a: Layout, b: Layout): boolean {
  if (a === b) return true;
  if (a.dir !== b.dir || a.width !== b.width || a.height !== b.height || a.nodes.size !== b.nodes.size || a.edges.size !== b.edges.size) return false;
  const j = (m: Map<string, unknown>) => JSON.stringify([...m.entries()]);
  return j(a.nodes) === j(b.nodes) && j(a.edges) === j(b.edges);
}
