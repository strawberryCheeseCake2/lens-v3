import { useEffect, useState, useCallback, useRef } from 'react';
import { ReactFlow, Background, Controls, MarkerType, NodeToolbar, Position, applyNodeChanges, applyEdgeChanges, useReactFlow } from '@xyflow/react';
import { nodeTypes } from './Nodes.jsx';
import NodeEdit from './NodeEdit.jsx';
import { autoLayout } from '../structure.js';

function buildEdges(plan) {
  const edges = [];
  for (const b of plan.behaviors)
    for (const t of b.targets)
      edges.push({
        id: `t|${b.id}|${t}`,
        source: b.id,
        target: t,
        targetHandle: 'behavior',
        className: 'edge-target',
        markerEnd: { type: MarkerType.ArrowClosed },
      });
  for (const e of plan.entities)
    for (const m of e.members)
      edges.push({
        id: `m|${m}|${e.id}`,
        source: m,
        target: e.id,
        targetHandle: 'member',
        className: 'edge-member',
        markerEnd: { type: MarkerType.Arrow },
      });
  return edges;
}

export default function GraphView({ graph: plan, warnings, highlight, fitKey, flashKey, busyIds, layoutVersion, positionsRef, designJobs, onReviseNode, onSelect, onConnectLink, onDeleteLinks, onDeleteNodes, onDropMaterial }) {
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [selected, setSelected] = useState(null);
  const { fitView, screenToFlowPosition } = useReactFlow();

  useEffect(() => {
    setNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      const layout = autoLayout(plan);
      const make = (item, type) => {
        const o = old.get(item.id);
        return {
          ...(o || {}),
          id: item.id,
          type,
          position: o?.position || positionsRef.current[item.id] || layout[item.id] || { x: 0, y: 0 },
          data: { item, busy: busyIds.has(item.id), warn: warnings?.get(item.id) || null, flashKey, lens: highlight ? (highlight.has(item.id) ? 'on' : 'dim') : null },
        };
      };
      const real = [...plan.behaviors.map((b) => make(b, 'behavior')), ...plan.entities.map((e) => make(e, 'entity'))];
      return real;
    });
  }, [plan, busyIds, warnings, flashKey, highlight]);

  useEffect(() => {
    const t = setTimeout(() => fitView({ padding: 0.15 }), 150);
    return () => clearTimeout(t);
  }, []);

  const mountedFit = useRef(fitKey);
  useEffect(() => {
    if (fitKey === mountedFit.current) return;
    mountedFit.current = fitKey;
    const t = setTimeout(() => fitView({ padding: 0.15, duration: 250 }), 80);
    return () => clearTimeout(t);
  }, [fitKey]);

  const mountedLayout = useRef(layoutVersion);
  useEffect(() => {
    if (layoutVersion === mountedLayout.current) return;
    mountedLayout.current = layoutVersion;
    const layout = autoLayout(plan);
    setNodes((prev) => prev.map((n) => ({ ...n, position: layout[n.id] || n.position })));
    const t = setTimeout(() => fitView({ padding: 0.15, duration: 300 }), 120);
    return () => clearTimeout(t);
  }, [layoutVersion]);

  useEffect(() => {
    setEdges((prev) => {
      const sel = new Set(prev.filter((e) => e.selected).map((e) => e.id));
      return [...buildEdges(plan).map((e) => ({ ...e, selected: sel.has(e.id) }))];
    });
  }, [plan]);

  useEffect(() => {
    for (const n of nodes) positionsRef.current[n.id] = n.position;
  }, [nodes]);

  const onDragOver = useCallback((e) => {
    if (!e.dataTransfer.types.includes('application/lensv3-material')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);
  const onDrop = useCallback(
    (e) => {
      const id = e.dataTransfer.getData('application/lensv3-material');
      if (!id) return;
      e.preventDefault();
      onDropMaterial(id, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
    },
    [onDropMaterial, screenToFlowPosition]
  );

  const onNodesChange = useCallback((changes) => setNodes((nds) => applyNodeChanges(changes.filter((c) => c.type !== 'remove'), nds)), []);
  const onEdgesChange = useCallback((changes) => setEdges((eds) => applyEdgeChanges(changes.filter((c) => c.type !== 'remove'), eds)), []);

  const isValidConnection = useCallback(
    (c) => {
      if (c.source === c.target) return false;
      return plan.entities.some((e) => e.id === c.target);
    },
    [plan]
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnectLink}
      isValidConnection={isValidConnection}
      onSelectionChange={({ nodes: sel }) => {
        const node = sel.length === 1 ? sel[0] : null;
        setSelected(node ? { id: node.id, type: node.type } : null);
        onSelect(node?.id ?? null);
      }}
      onNodesDelete={(ns) => onDeleteNodes(ns.map((n) => n.id))}
      onEdgesDelete={(es) => onDeleteLinks(es.map((e) => e.id))}
      onDragOver={onDragOver}
      onDrop={onDrop}
      deleteKeyCode={['Backspace', 'Delete']}
      minZoom={0.1}
    >
      <Background gap={24} size={1} />
      <Controls />
      {selected && (
        <NodeToolbar nodeId={selected.id} isVisible position={Position.Bottom} offset={10}>
          <NodeEdit
            key={selected.id}
            type={selected.type}
            busy={!!designJobs.get(selected.id)}
            revising={!!designJobs.get(selected.id)?.meta.reviseMaterial}
            onRevise={(request) => onReviseNode(selected.id, request)}
          />
        </NodeToolbar>
      )}
    </ReactFlow>
  );
}
