import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';
import { RichText } from '../../components/mathText';

const NODE_W = 220;
const NODE_H = 80;
const COL_GAP = 270;   // center-to-center horizontal
const ROW_GAP = 90;    // vertical between sub-rows within a depth
const DEPTH_GAP = 130; // vertical between depth levels
const MAX_COLS = 3;    // max nodes per visual row within one depth level
const PADDING = 60;
const SUBJECT_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#84cc16'];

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

// Word-wrap text into at most 2 lines, breaking on word boundaries
function wrapWords(text, maxChars) {
    if (!text) return [''];
    const words = text.split(' ');
    const lines = [];
    let current = '';
    for (const word of words) {
        if (lines.length === 2) break;
        const candidate = current ? `${current} ${word}` : word;
        if (candidate.length <= maxChars) {
            current = candidate;
        } else {
            if (current) { lines.push(current); current = word; }
            else { lines.push(word); current = ''; }
        }
    }
    if (current && lines.length < 2) lines.push(current);
    return lines.length ? lines : [''];
}

// Layout for combined deep feed graphs: subjects are stacked vertically in order
// (preserving the logical progression order from the backend), each subject's nodes
// arranged using the same depth-based horizontal layout as computeLayout.
const SUBJECT_BETWEEN_GAP = 160;
function computeLayoutCombined(nodes) {
    if (!nodes?.length) return {};
    const subjectOrder = [];
    const bySubject = {};
    for (const n of nodes) {
        const s = n.topic_id || '__none__';
        if (!bySubject[s]) { bySubject[s] = []; subjectOrder.push(s); }
        bySubject[s].push(n);
    }
    const positions = {};
    let yOffset = 0;
    for (const subjKey of subjectOrder) {
        const subjNodes = bySubject[subjKey];
        const subjNodeIds = new Set(subjNodes.map(n => n.node_id));
        // Compute intra-subject topological depths (cross-subject prereqs excluded from depth calc)
        const depths = {};
        const getDepth = (id, seen = new Set()) => {
            if (id in depths) return depths[id];
            if (seen.has(id)) return 0;
            seen.add(id);
            const node = subjNodes.find(n => n.node_id === id);
            if (!node) return (depths[id] = 0);
            const prereqs = (node.prerequisites || []).filter(p => subjNodeIds.has(p));
            depths[id] = prereqs.length
                ? Math.max(...prereqs.map(p => getDepth(p, new Set(seen)))) + 1
                : 0;
            return depths[id];
        };
        for (const n of subjNodes) getDepth(n.node_id);
        // Group by depth
        const byDepth = {};
        for (const n of subjNodes) {
            const d = depths[n.node_id] ?? 0;
            (byDepth[d] = byDepth[d] || []).push(n);
        }
        // Lay out each depth band with nodes side-by-side (same as computeLayout)
        let clusterH = 0;
        const local = {};
        let currentY = 0;
        for (const d of Object.keys(byDepth).map(Number).sort((a, b) => a - b)) {
            const group = byDepth[d];
            const numSubRows = Math.ceil(group.length / MAX_COLS);
            for (let row = 0; row < numSubRows; row++) {
                const sub = group.slice(row * MAX_COLS, (row + 1) * MAX_COLS);
                const totalW = (sub.length - 1) * COL_GAP;
                sub.forEach((n, i) => { local[n.node_id] = { x: i * COL_GAP - totalW / 2, y: currentY }; });
                if (row < numSubRows - 1) currentY += ROW_GAP;
            }
            currentY += DEPTH_GAP;
        }
        clusterH = currentY;
        // Place nodes centered horizontally, stacked below previous subjects
        for (const [nodeId, lp] of Object.entries(local)) {
            positions[nodeId] = { x: lp.x, y: yOffset + lp.y };
        }
        yOffset += clusterH + SUBJECT_BETWEEN_GAP;
    }
    return positions;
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

const GraphViewer = ({ graph, setGraph, progress, setProgress, feedName: feedNameProp, channelName: channelNameProp, highlightTopicId, onNavigate, canEdit, channels, deepFeedId }) => {
    const [selectedNode, setSelectedNode] = useState(null);
    const [generating, setGenerating] = useState(false);
    const [generateAllStatus, setGenerateAllStatus] = useState(null);
    const [lessonPreview, setLessonPreview] = useState(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [camera, setCamera] = useState(null);
    const [hoveredNodeId, setHoveredNodeId] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const [editMode, setEditMode] = useState(false);
    const [editForm, setEditForm] = useState({});
    const [saving, setSaving] = useState(false);
    const [addingNode, setAddingNode] = useState(false);
    const [newNodeForm, setNewNodeForm] = useState({ title: '', description: '', topic_id: '', prerequisites: [] });
    const [editingGraph, setEditingGraph] = useState(false);
    const [graphForm, setGraphForm] = useState({ title: '', description: '' });
    const isCombined = !!graph?.deep_feed_id;
    const svgRef = useRef(null);
    const dragRef = useRef(null);
    const touchRef = useRef(null);
    const wasDraggingRef = useRef(false);
    const cameraRef = useRef(null);
    const navigate = useNavigate();

    const nonMainChannels = (channels || []).filter(c => c?.channel_name !== 'Main' && c?.channel_id);

    useEffect(() => { cameraRef.current = camera; }, [camera]);

    useEffect(() => {
        if (!selectedNode?.post_id || editMode) { setLessonPreview(null); return; }
        setPreviewLoading(true);
        api.get(`/knowledge/node/${selectedNode.node_id}/preview`)
            .then(res => { if (res.data.success) setLessonPreview(res.data.lesson); })
            .catch(() => setLessonPreview(null))
            .finally(() => setPreviewLoading(false));
    }, [selectedNode?.node_id, selectedNode?.post_id, editMode]);

    // When selecting a node in edit mode, populate the edit form
    useEffect(() => {
        if (editMode && selectedNode) {
            setEditForm({
                title: selectedNode.title || '',
                description: selectedNode.description || '',
                topic_id: selectedNode.topic_id || '',
                prerequisites: selectedNode.prerequisites || []
            });
        }
    }, [selectedNode?.node_id, editMode]);

    const { initialViewBox, positions, edges, initCam, subjectColorMap, subjectColumns } = useMemo(() => {
        if (!graph?.nodes?.length) {
            const iv = '0 0 400 300';
            return { initialViewBox: iv, positions: {}, edges: [], initCam: { x: 0, y: 0, w: 400, h: 300 }, subjectColorMap: {}, subjectColumns: [] };
        }
        const isCombined = !!graph.deep_feed_id;
        const pos = isCombined ? computeLayoutCombined(graph.nodes) : computeLayout(graph.nodes);

        // Build subject colour + column header info for combined graphs
        const subjectColorMap = {};
        const subjectColumns = [];
        if (isCombined) {
            const subjKeys = [];
            for (const n of graph.nodes) {
                if (n.topic_id && !subjKeys.includes(n.topic_id)) subjKeys.push(n.topic_id);
            }
            subjKeys.forEach((k, idx) => {
                subjectColorMap[k] = idx;
                const nodesForSubj = graph.nodes.filter(n => n.topic_id === k);
                const allX = nodesForSubj.map(n => pos[n.node_id]?.x ?? 0);
                const clusterCenterX = (Math.min(...allX) + Math.max(...allX)) / 2 + NODE_W / 2;
                subjectColumns.push({ topic_id: k, colorIdx: idx, name: nodesForSubj[0]?.topic_name || '', colX: clusterCenterX });
            });
        }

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
                        fromNodeId: pid,
                        toNodeId: node.node_id,
                        x1: from.x + NODE_W / 2, y1: from.y + NODE_H,
                        x2: to.x + NODE_W / 2,   y2: to.y,
                        fromTopicId: fromNode?.topic_id,
                        toTopicId: node.topic_id,
                    });
                }
            }
        }
        return { initialViewBox: `${x} ${y} ${w} ${h}`, positions: pos, edges: edgeList, initCam: { x, y, w, h }, subjectColorMap, subjectColumns };
    }, [graph]);

    useEffect(() => { setCamera(null); }, [graph?.graph_id]);

    const activeNodeId = hoveredNodeId || selectedNode?.node_id;
    const connectedNodeIds = new Set();
    if (activeNodeId) {
        for (const edge of edges) {
            if (edge.fromNodeId === activeNodeId) connectedNodeIds.add(edge.toNodeId);
            if (edge.toNodeId === activeNodeId) connectedNodeIds.add(edge.fromNodeId);
        }
    }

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
        setAddingNode(false);
        setEditingGraph(false);
    };

    const lessonUrl = (lessonId, postId, node = null) => {
        const fn = graph.feed_name || feedNameProp || node?.feed_name;
        const cn = graph.channel_name || channelNameProp || node?.channel_name || 'Main';
        if (!fn) return null;
        const id = lessonId || postId;
        return id ? `/s/${fn}/${cn}/${id}` : null;
    };

    const ungeneratedCount = (graph?.nodes || []).filter(n => !n.post_id && !n.is_generating).length;

    const handleGenerateAll = useCallback(async () => {
        if (generating) return;
        setGenerating(true);
        setGenerateAllStatus(null);
        try {
            const res = await api.post(`/knowledge/${graph.graph_id}/generate_all`);
            setGenerateAllStatus(res.data.queued > 0 ? `Creating ${res.data.queued} lesson${res.data.queued !== 1 ? 's' : ''} in the background` : 'All lessons already created');
        } catch (err) {
            console.error('Failed to queue lesson generation:', err);
            setGenerateAllStatus('Failed to start lesson creation');
        } finally {
            setGenerating(false);
        }
    }, [generating, graph]);

    const handleStartLesson = useCallback(async (node) => {
        if (generating) return;
        setGenerating(true);
        try {
            const res = await api.post('/generate_lesson', {
                prompt: node.title,
                graphId: graph.graph_id,
                graphNodeId: node.node_id
            }, { timeout: 310000 });
            if (res.data.success) {
                setProgress(prev => ({ ...prev, [node.node_id]: { ...prev[node.node_id], status: 'in_progress' } }));
                localStorage.removeItem("lessonsFeedMeta");
                const url = lessonUrl(res.data.lesson_id, res.data.post_id, node);
                if (url) { onNavigate?.(); navigate(url); }
            }
        } catch (err) {
            if (err.response?.status === 409) {
                alert('This lesson is currently being created. Please try again in a moment.');
            } else {
                console.error('Failed to create lesson:', err);
                alert('Failed to create lesson. Please try again.');
            }
        } finally {
            setGenerating(false);
        }
    }, [generating, graph, navigate, setProgress]);

    const handleViewLesson = useCallback((node) => {
        const url = lessonUrl(node.lesson_id, node.post_id, node);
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

    // ============================================================
    // Edit mode handlers
    // ============================================================
    const updateGraphNodes = (updater) => {
        if (!setGraph) return;
        setGraph(prev => ({ ...prev, nodes: updater(prev.nodes) }));
    };

    const handleSaveNode = async () => {
        if (!selectedNode || saving) return;
        setSaving(true);
        try {
            await api.put(`/knowledge/${graph.graph_id}/nodes/${selectedNode.node_id}`, editForm);
            const topicName = nonMainChannels.find(c => c.channel_id === editForm.topic_id)?.channel_name || null;
            updateGraphNodes(nodes => nodes.map(n =>
                n.node_id === selectedNode.node_id
                    ? { ...n, ...editForm, topic_name: topicName }
                    : n
            ));
            setSelectedNode(prev => ({ ...prev, ...editForm, topic_name: topicName }));
        } catch (err) {
            console.error('Failed to save node:', err);
            alert('Failed to save changes.');
        } finally {
            setSaving(false);
        }
    };

    const handleSaveCombinedConnections = async () => {
        if (!selectedNode || saving) return;
        setSaving(true);
        try {
            await api.put(`/knowledge/deep_feed/${graph.deep_feed_id}/nodes/${selectedNode.node_id}/connections`, { prerequisites: editForm.prerequisites || [] });
            updateGraphNodes(nodes => nodes.map(n =>
                n.node_id === selectedNode.node_id
                    ? { ...n, prerequisites: editForm.prerequisites || [] }
                    : n
            ));
            setSelectedNode(prev => ({ ...prev, prerequisites: editForm.prerequisites || [] }));
        } catch (err) {
            console.error('Failed to save connections:', err);
            alert('Failed to save connections.');
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteNode = async () => {
        if (!selectedNode || saving) return;
        if (!window.confirm(`Delete node "${selectedNode.title}"? This cannot be undone.`)) return;
        setSaving(true);
        try {
            await api.delete(`/knowledge/${graph.graph_id}/nodes/${selectedNode.node_id}`);
            const deletedId = selectedNode.node_id;
            updateGraphNodes(nodes =>
                nodes
                    .filter(n => n.node_id !== deletedId)
                    .map(n => ({
                        ...n,
                        prerequisites: (n.prerequisites || []).filter(id => id !== deletedId)
                    }))
            );
            setSelectedNode(null);
        } catch (err) {
            console.error('Failed to delete node:', err);
            alert('Failed to delete node.');
        } finally {
            setSaving(false);
        }
    };

    const handleAddNode = async () => {
        if (!newNodeForm.title.trim() || saving) return;
        setSaving(true);
        try {
            const res = await api.post(`/knowledge/${graph.graph_id}/nodes`, newNodeForm);
            if (res.data.success) {
                const topicName = nonMainChannels.find(c => c.channel_id === newNodeForm.topic_id)?.channel_name || null;
                updateGraphNodes(nodes => [...nodes, {
                    node_id: res.data.node_id,
                    title: newNodeForm.title,
                    description: newNodeForm.description,
                    topic_id: newNodeForm.topic_id || null,
                    topic_name: topicName,
                    post_id: null,
                    lesson_id: null,
                    depth: 0,
                    prerequisites: newNodeForm.prerequisites,
                    is_generating: false
                }]);
                setNewNodeForm({ title: '', description: '', topic_id: '', prerequisites: [] });
                setAddingNode(false);
            }
        } catch (err) {
            console.error('Failed to add node:', err);
            alert('Failed to add node.');
        } finally {
            setSaving(false);
        }
    };

    const handleSaveGraph = async () => {
        if (saving) return;
        setSaving(true);
        try {
            await api.put(`/knowledge/${graph.graph_id}`, graphForm);
            if (setGraph) setGraph(prev => ({ ...prev, title: graphForm.title, description: graphForm.description }));
            setEditingGraph(false);
        } catch (err) {
            console.error('Failed to save graph:', err);
            alert('Failed to save graph.');
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteGraph = async () => {
        if (saving) return;
        if (!window.confirm(`Delete the entire graph "${graph.title}"? This cannot be undone.`)) return;
        setSaving(true);
        try {
            await api.delete(`/knowledge/${graph.graph_id}`);
            if (setGraph) setGraph(null);
            navigate('/knowledge');
        } catch (err) {
            console.error('Failed to delete graph:', err);
            alert('Failed to delete graph.');
        } finally {
            setSaving(false);
        }
    };

    const togglePrerequisite = (nodeId, setter) => {
        setter(prev => {
            const prereqs = prev.prerequisites || [];
            return {
                ...prev,
                prerequisites: prereqs.includes(nodeId)
                    ? prereqs.filter(id => id !== nodeId)
                    : [...prereqs, nodeId]
            };
        });
    };

    const truncateText = (text, maxLen = 18) => {
        if (!text) return '';
        return text.length > maxLen ? text.slice(0, maxLen - 1) + '\u2026' : text;
    };

    // ============================================================
    // Render helpers
    // ============================================================
    const renderTopicSelect = (value, onChange) => (
        <select className="edit-select" value={value} onChange={e => onChange(e.target.value)}>
            <option value="">No topic</option>
            {nonMainChannels.map(c => (
                <option key={c.channel_id} value={c.channel_id}>{c.channel_name}</option>
            ))}
        </select>
    );

    const renderPrerequisitesList = (currentPrereqs, currentNodeId, onToggle) => {
        const available = (graph?.nodes || []).filter(n => n.node_id !== currentNodeId);
        if (!available.length) return <p className="edit-hint">No other nodes available</p>;
        return (
            <div className="prereq-list">
                {available.map(n => (
                    <label key={n.node_id} className="prereq-item">
                        <input
                            type="checkbox"
                            checked={(currentPrereqs || []).includes(n.node_id)}
                            onChange={() => onToggle(n.node_id)}
                        />
                        <span>{n.title}</span>
                    </label>
                ))}
            </div>
        );
    };

    const renderEditPanel = () => (
        <div className="node-detail-panel edit-panel">
            <button className="close-btn" onClick={() => setSelectedNode(null)}>&times;</button>
            <h3>Edit Node</h3>
            <label className="edit-label">Title</label>
            <input className="edit-input" value={editForm.title || ''} onChange={e => setEditForm(prev => ({ ...prev, title: e.target.value }))} maxLength={200} />
            <label className="edit-label">Description</label>
            <textarea className="edit-textarea" value={editForm.description || ''} onChange={e => setEditForm(prev => ({ ...prev, description: e.target.value }))} maxLength={1000} rows={3} />
            <label className="edit-label">Topic</label>
            {renderTopicSelect(editForm.topic_id || '', v => setEditForm(prev => ({ ...prev, topic_id: v })))}
            <label className="edit-label">Prerequisites</label>
            {renderPrerequisitesList(editForm.prerequisites, selectedNode?.node_id, (nodeId) => togglePrerequisite(nodeId, setEditForm))}
            <div className="detail-actions">
                <button className="action-btn primary" onClick={handleSaveNode} disabled={saving}>
                    {saving ? 'Saving...' : 'Save'}
                </button>
                <button className="action-btn danger" onClick={handleDeleteNode} disabled={saving}>
                    Delete
                </button>
            </div>
        </div>
    );

    const renderCombinedEditPanel = () => (
        <div className="node-detail-panel edit-panel">
            <button className="close-btn" onClick={() => setSelectedNode(null)}>&times;</button>
            <h3>{selectedNode.title}</h3>
            {selectedNode.topic_name && <p className="node-detail-topic" style={{ color: SUBJECT_COLORS[subjectColorMap[selectedNode.topic_id] % SUBJECT_COLORS.length] }}>{selectedNode.topic_name}</p>}
            <label className="edit-label">Connections (prerequisites)</label>
            <p className="edit-hint">Select which nodes this node depends on</p>
            {renderPrerequisitesList(editForm.prerequisites, selectedNode?.node_id, (nodeId) => togglePrerequisite(nodeId, setEditForm))}
            <div className="detail-actions">
                <button className="action-btn primary" onClick={handleSaveCombinedConnections} disabled={saving}>
                    {saving ? 'Saving...' : 'Save'}
                </button>
            </div>
        </div>
    );

    const renderAddNodePanel = () => (
        <div className="node-detail-panel edit-panel">
            <button className="close-btn" onClick={() => setAddingNode(false)}>&times;</button>
            <h3>Add Node</h3>
            <label className="edit-label">Title</label>
            <input className="edit-input" value={newNodeForm.title} onChange={e => setNewNodeForm(prev => ({ ...prev, title: e.target.value }))} maxLength={200} placeholder="Node title" />
            <label className="edit-label">Description</label>
            <textarea className="edit-textarea" value={newNodeForm.description} onChange={e => setNewNodeForm(prev => ({ ...prev, description: e.target.value }))} maxLength={1000} rows={3} placeholder="Brief description" />
            <label className="edit-label">Topic</label>
            {renderTopicSelect(newNodeForm.topic_id, v => setNewNodeForm(prev => ({ ...prev, topic_id: v })))}
            <label className="edit-label">Prerequisites</label>
            {renderPrerequisitesList(newNodeForm.prerequisites, null, (nodeId) => togglePrerequisite(nodeId, setNewNodeForm))}
            <div className="detail-actions">
                <button className="action-btn primary" onClick={handleAddNode} disabled={saving || !newNodeForm.title.trim()}>
                    {saving ? 'Adding...' : 'Add Node'}
                </button>
            </div>
        </div>
    );

    const renderEditGraphPanel = () => (
        <div className="node-detail-panel edit-panel">
            <button className="close-btn" onClick={() => setEditingGraph(false)}>&times;</button>
            <h3>Edit Graph</h3>
            <label className="edit-label">Title</label>
            <input className="edit-input" value={graphForm.title} onChange={e => setGraphForm(prev => ({ ...prev, title: e.target.value }))} maxLength={200} />
            <label className="edit-label">Description</label>
            <textarea className="edit-textarea" value={graphForm.description} onChange={e => setGraphForm(prev => ({ ...prev, description: e.target.value }))} maxLength={500} rows={3} />
            <div className="detail-actions">
                <button className="action-btn primary" onClick={handleSaveGraph} disabled={saving}>
                    {saving ? 'Saving...' : 'Save'}
                </button>
                <button className="action-btn danger" onClick={handleDeleteGraph} disabled={saving}>
                    Delete Graph
                </button>
            </div>
        </div>
    );

    const renderViewPanel = () => (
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
                            <RichText text={lessonPreview.preview} />
                        </p>
                    )
            )}
            {(() => {
                const cp = progress[selectedNode.node_id]?.course_progress;
                if (!cp || cp.total_parts === 0) return null;
                return (
                    <div style={{ fontSize: '12px', color: 'var(--light)' }}>
                        {cp.is_completed
                            ? <span style={{ color: 'var(--color-success)' }}>Completed</span>
                            : <span>{cp.completed_parts} / {cp.total_parts} parts completed</span>
                        }
                    </div>
                );
            })()}
            <div className="detail-actions">
                {selectedNode.post_id ? (
                    <>
                        <button className="action-btn primary" onClick={() => handleViewLesson(selectedNode)}>
                            {progress[selectedNode.node_id]?.course_progress?.completed_parts > 0 ? 'Continue Lesson' : 'View Lesson'}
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
    );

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
                <button onClick={() => setCamera(null)} title="Reset view">&#8962;</button>
                <button onClick={() => zoomBy(1.3)} title="Zoom out">&#8722;</button>
            </div>

            {canEdit && (
                <div className="graph-edit-controls">
                    {!editMode && ungeneratedCount > 0 && (
                        <button
                            className="edit-action-btn"
                            onClick={handleGenerateAll}
                            disabled={generating}
                            title={`Create lessons for ${ungeneratedCount} ungenerated node${ungeneratedCount !== 1 ? 's' : ''}`}
                        >
                            {generating ? 'Queuing...' : `Create All (${ungeneratedCount})`}
                        </button>
                    )}
                    {generateAllStatus && <span className="graph-generate-status">{generateAllStatus}</span>}
                    <button className={`edit-toggle-btn${editMode ? ' active' : ''}`} onClick={() => { setEditMode(!editMode); setSelectedNode(null); setAddingNode(false); setEditingGraph(false); }}>
                        {editMode ? 'Exit Edit Mode' : 'Edit'}
                    </button>
                    {editMode && (
                        <>
                            {!isCombined && (
                                <button className="edit-action-btn" onClick={() => { setAddingNode(true); setSelectedNode(null); setEditingGraph(false); }}>
                                    + Add Node
                                </button>
                            )}
                            <button className="edit-action-btn" onClick={() => {
                                setEditingGraph(true);
                                setGraphForm({ title: graph.title || '', description: graph.description || '' });
                                setSelectedNode(null);
                                setAddingNode(false);
                            }}>
                                Edit Graph
                            </button>
                        </>
                    )}
                </div>
            )}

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
                {/* Subject column headers for combined graphs */}
                {subjectColumns.map(({ colorIdx, name, colX }) => {
                    const colNodes = graph.nodes.filter(n => n.topic_id === subjectColumns[colorIdx]?.topic_id);
                    const minY = colNodes.length ? Math.min(...colNodes.map(n => positions[n.node_id]?.y ?? 0)) : 0;
                    return (
                        <text
                            key={colX}
                            x={colX}
                            y={minY - 16}
                            className="subject-column-header"
                            style={{ fill: SUBJECT_COLORS[colorIdx % SUBJECT_COLORS.length] }}
                        >
                            {name}
                        </text>
                    );
                })}
                {edges.map(edge => {
                    const topicDimmed = highlightTopicId && edge.fromTopicId !== highlightTopicId && edge.toTopicId !== highlightTopicId;
                    const isConnected = activeNodeId && (edge.fromNodeId === activeNodeId || edge.toNodeId === activeNodeId);
                    const hoverDimmed = activeNodeId && !isConnected;
                    return (
                        <line
                            key={edge.key}
                            x1={edge.x1} y1={edge.y1}
                            x2={edge.x2} y2={edge.y2}
                            className={`graph-edge${topicDimmed ? ' edge-dimmed' : ''}${hoverDimmed ? ' edge-hover-dimmed' : ''}${isConnected ? ' edge-hover-connected' : ''}`}
                            markerEnd="url(#arrowhead)"
                        />
                    );
                })}
                {graph?.nodes?.map(node => {
                    const pos = positions[node.node_id];
                    if (!pos) return null;
                    const status = getStatus(node.node_id);
                    const isSelected = selectedNode?.node_id === node.node_id;
                    const subjectColorIdx = subjectColorMap[node.topic_id];
                    const subjectColor = subjectColorIdx !== undefined ? SUBJECT_COLORS[subjectColorIdx % SUBJECT_COLORS.length] : null;
                    const isNodeDimmed = activeNodeId && node.node_id !== activeNodeId && !connectedNodeIds.has(node.node_id);
                    const isNodeConnected = activeNodeId && connectedNodeIds.has(node.node_id);
                    return (
                        <g
                            key={node.node_id}
                            className={`graph-node status-${status}${isSelected ? ' selected' : ''}${highlightTopicId && node.topic_id !== highlightTopicId ? ' topic-dimmed' : ''}${isNodeDimmed ? ' hover-dimmed' : ''}${isNodeConnected ? ' hover-connected' : ''}${editMode ? ' edit-mode' : ''}`}
                            onClick={(e) => { e.stopPropagation(); handleNodeClick(node); }}
                            onMouseEnter={() => { if (!dragRef.current && !touchRef.current) setHoveredNodeId(node.node_id); }}
                            onMouseLeave={() => setHoveredNodeId(null)}
                            transform={`translate(${pos.x}, ${pos.y})`}
                        >
                            <rect width={NODE_W} height={NODE_H} rx={10} ry={10} style={{ fill: 'var(--darkest)', opacity: 0.82, stroke: 'none', strokeWidth: 0 }} />
                            <rect width={NODE_W} height={NODE_H} rx={10} ry={10} />
                            {subjectColor && (
                                <line
                                    x1={5} y1={10} x2={5} y2={NODE_H - 10}
                                    stroke={subjectColor} strokeWidth={3} strokeLinecap="round"
                                />
                            )}
                            {(() => {
                                const lines = wrapWords(node.title || '', 22);
                                const lineH = 16;
                                const topicReserve = node.topic_name ? 30 : 0;
                                const centerY = (NODE_H - topicReserve) / 2;
                                const startY = centerY - ((lines.length - 1) * lineH) / 2;
                                return (
                                    <text x={NODE_W / 2}>
                                        {lines.map((line, i) => (
                                            <tspan key={i} x={NODE_W / 2} y={startY + i * lineH}>{line}</tspan>
                                        ))}
                                    </text>
                                );
                            })()}
                            {node.topic_name && (
                                <text x={NODE_W / 2} y={NODE_H - 20} className="node-topic-label" style={subjectColor ? { fill: subjectColor } : undefined}>
                                    {truncateText(node.topic_name, 28)}
                                </text>
                            )}
                            {(() => {
                                const cp = progress[node.node_id]?.course_progress;
                                if (!cp || cp.total_parts === 0) return null;
                                const pct = cp.is_completed ? 1 : cp.completed_parts / cp.total_parts;
                                const barW = NODE_W - 20;
                                return (
                                    <>
                                        <rect x={10} y={NODE_H - 10} width={barW} height={4} rx={2} fill="rgba(255,255,255,0.15)" />
                                        <rect x={10} y={NODE_H - 10} width={barW * pct} height={4} rx={2} fill={cp.is_completed ? 'rgba(16,185,129,0.8)' : 'rgba(59,130,246,0.8)'} />
                                    </>
                                );
                            })()}
                        </g>
                    );
                })}
            </svg>

            {editMode && selectedNode && (isCombined ? renderCombinedEditPanel() : renderEditPanel())}
            {editMode && !isCombined && addingNode && renderAddNodePanel()}
            {editMode && editingGraph && renderEditGraphPanel()}
            {!editMode && selectedNode && renderViewPanel()}
        </div>
    );
};

export default GraphViewer;
