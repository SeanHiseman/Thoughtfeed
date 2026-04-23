import api from '../../api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const NODE_W = 140;
const NODE_H = 52;
const COL_GAP = 175;
const ROW_GAP = 75;
const DEPTH_GAP = 105;
const MAX_COLS = 4;
const PADDING = 40;

function computeLayout(nodes) {
    const byDepth = {};
    for (const n of nodes) {
        const d = n.depth ?? 0;
        (byDepth[d] = byDepth[d] || []).push(n);
    }
    const positions = {};
    let currentY = PADDING;
    for (const d of Object.keys(byDepth).map(Number).sort((a, b) => a - b)) {
        const group = byDepth[d];
        const numSubRows = Math.ceil(group.length / MAX_COLS);
        for (let row = 0; row < numSubRows; row++) {
            const sub = group.slice(row * MAX_COLS, (row + 1) * MAX_COLS);
            const totalW = (sub.length - 1) * COL_GAP;
            sub.forEach((n, i) => {
                positions[n.node_id] = { x: PADDING + i * COL_GAP - totalW / 2, y: currentY };
            });
            if (row < numSubRows - 1) currentY += ROW_GAP;
        }
        currentY += DEPTH_GAP;
    }
    return positions;
}

const truncate = (text, max = 16) => {
    if (!text) return '';
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
};

const DeepFeedGraph = ({ nodes, progress, onNodeComplete }) => {
    const [selectedNode, setSelectedNode] = useState(null);
    const [camera, setCamera] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const svgRef = useRef(null);
    const dragRef = useRef(null);
    const wasDraggingRef = useRef(false);
    const cameraRef = useRef(null);
    const navigate = useNavigate();

    useEffect(() => { cameraRef.current = camera; }, [camera]);
    const getCam = () => cameraRef.current ?? initCam;

    const { initialViewBox, positions, edges, initCam } = useMemo(() => {
        if (!nodes?.length) {
            const iv = '0 0 400 200';
            return { initialViewBox: iv, positions: {}, edges: [], initCam: { x: 0, y: 0, w: 400, h: 200 } };
        }
        const pos = computeLayout(nodes);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const { x, y } of Object.values(pos)) {
            minX = Math.min(minX, x - PADDING);
            minY = Math.min(minY, y - PADDING);
            maxX = Math.max(maxX, x + NODE_W + PADDING);
            maxY = Math.max(maxY, y + NODE_H + PADDING);
        }
        const w = Math.max(maxX - minX, 1);
        const h = Math.max(maxY - minY, 1);
        const nodeById = {};
        for (const n of nodes) nodeById[n.node_id] = n;
        const edgeList = [];
        for (const node of nodes) {
            for (const pid of (node.prerequisites || [])) {
                const from = pos[pid], to = pos[node.node_id];
                if (from && to) {
                    edgeList.push({
                        key: `${pid}-${node.node_id}`,
                        x1: from.x + NODE_W / 2, y1: from.y + NODE_H,
                        x2: to.x + NODE_W / 2, y2: to.y
                    });
                }
            }
        }
        return { initialViewBox: `${minX} ${minY} ${w} ${h}`, positions: pos, edges: edgeList, initCam: { x: minX, y: minY, w, h } };
    }, [nodes]);

    const viewBox = camera ? `${camera.x} ${camera.y} ${camera.w} ${camera.h}` : initialViewBox;

    const zoomBy = useCallback((factor) => {
        const cam = getCam();
        const cx = cam.x + cam.w / 2, cy = cam.y + cam.h / 2;
        const newW = Math.max(80, Math.min(cam.w * factor, initCam.w * 5));
        const newH = newW * (cam.h / cam.w);
        setCamera({ x: cx - newW / 2, y: cy - newH / 2, w: newW, h: newH });
    }, [initCam]);

    useEffect(() => {
        const el = svgRef.current;
        if (!el) return;
        const onWheel = (e) => {
            e.preventDefault();
            const cam = getCam();
            const factor = e.deltaY > 0 ? 1.13 : 1 / 1.13;
            const rect = el.getBoundingClientRect();
            const cx = cam.x + (e.clientX - rect.left) / rect.width * cam.w;
            const cy = cam.y + (e.clientY - rect.top) / rect.height * cam.h;
            const newW = Math.max(80, Math.min(cam.w * factor, initCam.w * 5));
            const newH = newW * (cam.h / cam.w);
            setCamera({ x: cx - (e.clientX - rect.left) / rect.width * newW, y: cy - (e.clientY - rect.top) / rect.height * newH, w: newW, h: newH });
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [initCam]);

    const handleMouseDown = (e) => {
        if (e.button !== 0) return;
        wasDraggingRef.current = false;
        dragRef.current = { clientX: e.clientX, clientY: e.clientY, cam: getCam() };
        setIsDragging(true);
    };
    const handleMouseMove = (e) => {
        if (!dragRef.current) return;
        const el = svgRef.current;
        if (!el) return;
        const { clientX, clientY, cam } = dragRef.current;
        const dx = e.clientX - clientX, dy = e.clientY - clientY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) wasDraggingRef.current = true;
        if (!wasDraggingRef.current) return;
        const rect = el.getBoundingClientRect();
        setCamera({ x: cam.x - dx / rect.width * cam.w, y: cam.y - dy / rect.height * cam.h, w: cam.w, h: cam.h });
    };
    const handleMouseUp = () => { dragRef.current = null; setIsDragging(false); };

    const handleNodeClick = (node) => {
        if (wasDraggingRef.current) return;
        setSelectedNode(prev => prev?.node_id === node.node_id ? null : node);
    };

    const handleNavigate = useCallback((node) => {
        if (!node.post_id || !node.feed_name) return;
        navigate(`/s/${node.feed_name}/${node.channel_name || 'Main'}/${node.post_id}`);
    }, [navigate]);

    const handleComplete = useCallback(async (node) => {
        try {
            const res = await api.post(`/knowledge/${node.node_id}/complete`);
            if (res.data.success) {
                onNodeComplete?.(node.node_id, res.data.unlocked_node_ids || []);
                setSelectedNode(null);
            }
        } catch (err) {
            console.error('Failed to complete node:', err);
        }
    }, [onNodeComplete]);

    const getStatus = (nodeId) => progress[nodeId]?.status || 'locked';

    if (!nodes?.length) return null;

    return (
        <div
            className={`deep-feed-graph${isDragging ? ' is-dragging' : ''}`}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
        >
            <div className="graph-zoom-controls">
                <button onClick={() => zoomBy(1 / 1.3)} title="Zoom in">+</button>
                <button onClick={() => setCamera(null)} title="Reset view">&#8962;</button>
                <button onClick={() => zoomBy(1.3)} title="Zoom out">&#8722;</button>
            </div>
            <svg ref={svgRef} className="graph-svg" viewBox={viewBox} preserveAspectRatio="xMidYMid meet">
                <defs>
                    <marker id="dfg-arrow" markerWidth="10" markerHeight="7" refX="10" refY="3.5" orient="auto">
                        <polygon points="0 0, 10 3.5, 0 7" className="graph-edge-arrow" />
                    </marker>
                </defs>
                {edges.map(edge => (
                    <line
                        key={edge.key}
                        x1={edge.x1} y1={edge.y1} x2={edge.x2} y2={edge.y2}
                        className="graph-edge"
                        markerEnd="url(#dfg-arrow)"
                    />
                ))}
                {nodes.map(node => {
                    const pos = positions[node.node_id];
                    if (!pos) return null;
                    const status = getStatus(node.node_id);
                    const isSelected = selectedNode?.node_id === node.node_id;
                    return (
                        <g
                            key={node.node_id}
                            className={`graph-node status-${status}${isSelected ? ' selected' : ''}`}
                            onClick={(e) => { e.stopPropagation(); handleNodeClick(node); }}
                            transform={`translate(${pos.x}, ${pos.y})`}
                        >
                            <rect width={NODE_W} height={NODE_H} rx={8} ry={8} />
                            <text x={NODE_W / 2} y={node.feed_name ? NODE_H / 2 - 8 : NODE_H / 2 - 4}>
                                {truncate(node.title)}
                            </text>
                            {node.feed_name && (
                                <text x={NODE_W / 2} y={NODE_H / 2 + 8} className="node-topic-label">
                                    {truncate(node.feed_name, 20)}
                                </text>
                            )}
                        </g>
                    );
                })}
            </svg>
            {selectedNode && (
                <div className="node-detail-panel">
                    <button className="close-btn" onClick={() => setSelectedNode(null)}>&times;</button>
                    <h3>{selectedNode.title}</h3>
                    {selectedNode.feed_name && <p className="node-detail-topic">{selectedNode.feed_name}</p>}
                    {selectedNode.description && <p>{selectedNode.description}</p>}
                    <div className="detail-actions">
                        {selectedNode.post_id ? (
                            <>
                                <button className="action-btn primary" onClick={() => handleNavigate(selectedNode)}>
                                    View Lesson
                                </button>
                                <button className="action-btn success" onClick={() => handleComplete(selectedNode)}>
                                    Mark Complete
                                </button>
                            </>
                        ) : (
                            <p style={{ fontSize: '11px', color: 'var(--light)' }}>
                                {selectedNode.is_generating ? 'Lesson is being created…' : 'No lesson yet'}
                            </p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default DeepFeedGraph;
