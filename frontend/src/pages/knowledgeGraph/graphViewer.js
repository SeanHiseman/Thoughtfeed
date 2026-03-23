import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';

const NODE_W = 160;
const NODE_H = 58;
const COL_GAP = 200;   // center-to-center horizontal
const ROW_GAP = 90;    // vertical between sub-rows within a depth
const DEPTH_GAP = 130; // vertical between depth levels
const MAX_COLS = 3;    // max nodes per visual row within one depth level
const PADDING = 60;

// Topological depth from prerequisites
function computeDepths(nodes) {
    const nodeMap = {};
    for (const n of nodes) nodeMap[n.node_id] = n;
    const depths = {};
    const getDepth = (id, visiting = new Set()) => {
        if (depths[id] !== undefined) return depths[id];
        if (visiting.has(id)) return 0;
        visiting.add(id);
        const prereqs = nodeMap[id]?.prerequisites || [];
        depths[id] = prereqs.length
            ? Math.max(...prereqs.map(pid => getDepth(pid, new Set(visiting)))) + 1
            : 0;
        return depths[id];
    };
    for (const n of nodes) getDepth(n.node_id);
    return depths;
}

// Layout: group by depth, wrap each group to MAX_COLS columns
function computeLayout(nodes) {
    if (!nodes?.length) return {};
    const depths = computeDepths(nodes);

    const byDepth = {};
    for (const n of nodes) {
        const d = depths[n.node_id] ?? 0;
        (byDepth[d] = byDepth[d] || []).push(n);
    }

    const positions = {};
    let currentY = 0;
    for (const d of Object.keys(byDepth).map(Number).sort((a, b) => a - b)) {
        const group = byDepth[d];
        const numSubRows = Math.ceil(group.length / MAX_COLS);
        for (let row = 0; row < numSubRows; row++) {
            const sub = group.slice(row * MAX_COLS, (row + 1) * MAX_COLS);
            const totalW = (sub.length - 1) * COL_GAP;
            sub.forEach((n, i) => {
                positions[n.node_id] = { x: i * COL_GAP - totalW / 2, y: currentY };
            });
            if (row < numSubRows - 1) currentY += ROW_GAP;
        }
        currentY += DEPTH_GAP;
    }
    return positions;
}

const GraphViewer = ({ graph, progress, setProgress, feedName: feedNameProp, channelName: channelNameProp, highlightTopicId, onNavigate }) => {
    const [selectedNode, setSelectedNode] = useState(null);
    console.log("selectedNode", selectedNode);
    const [generating, setGenerating] = useState(false);
    const [lessonPreview, setLessonPreview] = useState(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [camera, setCamera] = useState(null); // null = fit-to-view
    const [isDragging, setIsDragging] = useState(false);
    const svgRef = useRef(null);
    const dragRef = useRef(null);
    const touchRef = useRef(null);
    const wasDraggingRef = useRef(false);
    const cameraRef = useRef(null);
    const navigate = useNavigate();

    useEffect(() => { cameraRef.current = camera; }, [camera]);

    useEffect(() => {
        if (!selectedNode?.post_id) { setLessonPreview(null); return; }
        setPreviewLoading(true);
        api.get(`/knowledge/node/${selectedNode.node_id}/preview`)
            .then(res => { if (res.data.success) setLessonPreview(res.data.lesson); })
            .catch(() => setLessonPreview(null))
            .finally(() => setPreviewLoading(false));
    }, [selectedNode?.node_id, selectedNode?.post_id]);

    const { initialViewBox, positions, edges, initCam } = useMemo(() => {
        if (!graph?.nodes?.length) {
            const iv = '0 0 400 300';
            return { initialViewBox: iv, positions: {}, edges: [], initCam: { x: 0, y: 0, w: 400, h: 300 } };
        }
        const pos = computeLayout(graph.nodes);

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const { x, y } of Object.values(pos)) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x + NODE_W);
            maxY = Math.max(maxY, y + NODE_H);
        }
        const x = minX - PADDING;
        const y = minY - PADDING;
        const w = maxX - minX + NODE_W + PADDING * 2;
        const h = maxY - minY + NODE_H + PADDING * 2;
        const nodeById = {};
        for (const n of graph.nodes) nodeById[n.node_id] = n;
        const edgeList = [];
        for (const node of graph.nodes) {
            for (const pid of (node.prerequisites || [])) {
                const from = pos[pid], to = pos[node.node_id];
                if (from && to) {
                    const fromNode = nodeById[pid];
                    edgeList.push({
                        key: `${pid}-${node.node_id}`,
                        x1: from.x + NODE_W / 2, y1: from.y + NODE_H,
                        x2: to.x + NODE_W / 2,   y2: to.y,
                        fromTopicId: fromNode?.topic_id,
                        toTopicId: node.topic_id,
                    });
                }
            }
        }
        return { initialViewBox: `${x} ${y} ${w} ${h}`, positions: pos, edges: edgeList, initCam: { x, y, w, h } };
    }, [graph]);

    useEffect(() => { setCamera(null); }, [graph?.graph_id]);

    const getCam = () => cameraRef.current ?? initCam;
    const viewBox = camera
        ? `${camera.x} ${camera.y} ${camera.w} ${camera.h}`
        : initialViewBox;

    // Mouse wheel zoom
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
            setCamera({
                x: cx - (e.clientX - rect.left) / rect.width * newW,
                y: cy - (e.clientY - rect.top) / rect.height * newH,
                w: newW, h: newH,
            });
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [initCam]);

    // Touch pan + pinch zoom
    const handleTouchMove = useCallback((e) => {
        e.preventDefault();
        const el = svgRef.current;
        if (!el || !touchRef.current) return;
        const rect = el.getBoundingClientRect();
        const t = touchRef.current;

        if (e.touches.length === 2 && t.type === 'pinch') {
            const [a, b] = [e.touches[0], e.touches[1]];
            const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
            const factor = t.dist / dist;
            const newW = Math.max(80, Math.min(t.cam.w * factor, initCam.w * 5));
            const newH = newW * (t.cam.h / t.cam.w);
            const svgMx = t.cam.x + (t.midX - rect.left) / rect.width * t.cam.w;
            const svgMy = t.cam.y + (t.midY - rect.top) / rect.height * t.cam.h;
            setCamera({
                x: svgMx - (t.midX - rect.left) / rect.width * newW,
                y: svgMy - (t.midY - rect.top) / rect.height * newH,
                w: newW, h: newH,
            });
        } else if (e.touches.length === 1 && t.type === 'pan') {
            const dx = e.touches[0].clientX - t.clientX;
            const dy = e.touches[0].clientY - t.clientY;
            if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
                t.moved = true;
                wasDraggingRef.current = true;
            }
            if (!t.moved) return;
            setCamera({
                x: t.cam.x - dx / rect.width * t.cam.w,
                y: t.cam.y - dy / rect.height * t.cam.h,
                w: t.cam.w, h: t.cam.h,
            });
        }
    }, [initCam]);

    useEffect(() => {
        const el = svgRef.current;
        if (!el) return;
        el.addEventListener('touchmove', handleTouchMove, { passive: false });
        return () => el.removeEventListener('touchmove', handleTouchMove);
    }, [handleTouchMove]);

    const handleMouseDown = (e) => {
        if (e.button !== 0) return;
        wasDraggingRef.current = false;
        const cam = getCam();
        dragRef.current = { clientX: e.clientX, clientY: e.clientY, cam };
        setIsDragging(true);
    };

    const handleMouseMove = (e) => {
        if (!dragRef.current) return;
        const el = svgRef.current;
        if (!el) return;
        const { clientX, clientY, cam } = dragRef.current;
        const dx = e.clientX - clientX;
        const dy = e.clientY - clientY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) wasDraggingRef.current = true;
        if (!wasDraggingRef.current) return;
        const rect = el.getBoundingClientRect();
        setCamera({
            x: cam.x - dx / rect.width * cam.w,
            y: cam.y - dy / rect.height * cam.h,
            w: cam.w, h: cam.h,
        });
    };

    const handleMouseUp = () => { dragRef.current = null; setIsDragging(false); };

    const handleTouchStart = (e) => {
        wasDraggingRef.current = false;
        const cam = getCam();
        if (e.touches.length === 2) {
            const [a, b] = [e.touches[0], e.touches[1]];
            touchRef.current = {
                type: 'pinch',
                dist: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY),
                midX: (a.clientX + b.clientX) / 2,
                midY: (a.clientY + b.clientY) / 2,
                cam,
            };
        } else if (e.touches.length === 1) {
            touchRef.current = { type: 'pan', clientX: e.touches[0].clientX, clientY: e.touches[0].clientY, cam, moved: false };
        }
    };

    const handleTouchEnd = () => { touchRef.current = null; };

    const zoomBy = (factor) => {
        const cam = getCam();
        const cx = cam.x + cam.w / 2;
        const cy = cam.y + cam.h / 2;
        const newW = Math.max(80, Math.min(cam.w * factor, initCam.w * 5));
        const newH = newW * (cam.h / cam.w);
        setCamera({ x: cx - newW / 2, y: cy - newH / 2, w: newW, h: newH });
    };

    const getStatus = useCallback((nodeId) => progress[nodeId]?.status || 'locked', [progress]);

    const handleNodeClick = (node) => {
        if (wasDraggingRef.current) return;
        setSelectedNode(prev => prev?.node_id === node.node_id ? null : node);
    };

    const lessonUrl = (lessonId, postId) => {
        const fn = graph.feed_name || feedNameProp;
        const cn = graph.channel_name || channelNameProp;
        if (!fn || !cn) return null;
        const id = lessonId || postId;
        return id ? `/g/${fn}/${cn}/${id}` : null;
    };

    const handleStartLesson = useCallback(async (node) => {
        if (generating) return;
        setGenerating(true);
        try {
            const res = await api.post(`/knowledge/${graph.graph_id}/generate_lesson/${node.node_id}`);
            if (res.data.success) {
                setProgress(prev => ({ ...prev, [node.node_id]: { ...prev[node.node_id], status: 'in_progress' } }));
                const url = lessonUrl(res.data.lesson_id, res.data.post_id);
                if (url) { onNavigate?.(); navigate(url); }
            }
        } catch (err) {
            if (err.response?.status === 409) {
                alert('This lesson is currently being generated. Please try again in a moment.');
            } else {
                console.error('Failed to build lesson:', err);
                alert('Failed to build lesson. Please try again.');
            }
        } finally {
            setGenerating(false);
        }
    }, [generating, graph, navigate, setProgress]);

    const handleViewLesson = useCallback((node) => {
        const url = lessonUrl(node.lesson_id, node.post_id);
        if (url) { onNavigate?.(); navigate(url); }
    }, [graph, navigate, onNavigate]);

    const handleComplete = useCallback(async (node) => {
        try {
            const res = await api.post(`/knowledge/${node.node_id}/complete`);
            if (res.data.success) {
                setProgress(prev => {
                    const next = { ...prev, [node.node_id]: { ...prev[node.node_id], status: 'completed' } };
                    for (const uid of (res.data.unlocked_node_ids || [])) {
                        next[uid] = { ...next[uid], status: 'available' };
                    }
                    return next;
                });
                setSelectedNode(null);
            }
        } catch (err) {
            console.error('Failed to complete node:', err);
        }
    }, [setProgress]);

    const truncateText = (text, maxLen = 18) => {
        if (!text) return '';
        return text.length > maxLen ? text.slice(0, maxLen - 1) + '\u2026' : text;
    };

    return (
        <div
            className={`graph-svg-container${isDragging ? ' is-dragging' : ''}`}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
        >
            <div className="graph-zoom-controls">
                <button onClick={() => zoomBy(1 / 1.3)} title="Zoom in">+</button>
                <button onClick={() => setCamera(null)} title="Reset view">⌂</button>
                <button onClick={() => zoomBy(1.3)} title="Zoom out">−</button>
            </div>
            <svg
                ref={svgRef}
                className="graph-svg"
                viewBox={viewBox}
                preserveAspectRatio="xMidYMid meet"
            >
                <defs>
                    <marker id="arrowhead" markerWidth="10" markerHeight="7" refX="10" refY="3.5" orient="auto">
                        <polygon points="0 0, 10 3.5, 0 7" className="graph-edge-arrow" />
                    </marker>
                </defs>
                {edges.map(edge => {
                    const dimmed = highlightTopicId && edge.fromTopicId !== highlightTopicId && edge.toTopicId !== highlightTopicId;
                    return (
                        <line
                            key={edge.key}
                            x1={edge.x1} y1={edge.y1}
                            x2={edge.x2} y2={edge.y2}
                            className={`graph-edge${dimmed ? ' edge-dimmed' : ''}`}
                            markerEnd="url(#arrowhead)"
                        />
                    );
                })}
                {graph?.nodes?.map(node => {
                    const pos = positions[node.node_id];
                    if (!pos) return null;
                    const status = getStatus(node.node_id);
                    const isSelected = selectedNode?.node_id === node.node_id;
                    return (
                        <g
                            key={node.node_id}
                            className={`graph-node status-${status}${isSelected ? ' selected' : ''}${highlightTopicId && node.topic_id !== highlightTopicId ? ' topic-dimmed' : ''}`}
                            onClick={(e) => { e.stopPropagation(); handleNodeClick(node); }}
                            transform={`translate(${pos.x}, ${pos.y})`}
                        >
                            <rect width={NODE_W} height={NODE_H} rx={10} ry={10} />
                            <text x={NODE_W / 2} y={NODE_H / 2 - 7}>
                                {truncateText(node.title)}
                            </text>
                            {node.topic_name && (
                                <text x={NODE_W / 2} y={NODE_H / 2 + 10} className="node-topic-label">
                                    {truncateText(node.topic_name, 22)}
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
                    {selectedNode.topic_name && <p className="node-detail-topic">{selectedNode.topic_name}</p>}
                    <p>{selectedNode.description}</p>
                    {selectedNode.post_id && (
                        previewLoading
                            ? <p style={{ fontSize: '11px', color: 'var(--light)' }}>Loading preview...</p>
                            : lessonPreview?.preview && (
                                <p style={{ fontSize: '12px', color: 'var(--light)', borderTop: '1px solid var(--border)', paddingTop: '8px', lineHeight: 1.5 }}>
                                    {lessonPreview.preview}
                                </p>
                            )
                    )}
                    <div className="detail-actions">
                        {selectedNode.post_id ? (
                            <>
                                <button className="action-btn primary" onClick={() => handleViewLesson(selectedNode)}>
                                    View Lesson
                                </button>
                                <button className="action-btn success" onClick={() => handleComplete(selectedNode)}>
                                    Mark Complete
                                </button>
                            </>
                        ) : (
                            <button
                                className="action-btn primary"
                                onClick={() => handleStartLesson(selectedNode)}
                                disabled={generating}
                            >
                                {generating ? 'Creating lesson...' : 'Create Lesson'}
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default GraphViewer;
