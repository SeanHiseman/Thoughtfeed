import ContentWidget from '../content/contentWidget';
import RepostIndicator from '../content/repostIndicator';
import { FaMinus, FaPlus, FaTimes } from 'react-icons/fa';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const H_GAP = 60;
const V_GAP = 40;
const SB_SIZE = 8;
const SB_GAP = 4;
const SB_MIN_THUMB = 24;
const RENDER_BUFFER = 1500; // world-px outside viewport to still render

const LessonBranchCanvas = ({
    feedItems, onEndReached, onNextLesson, onPanDone, onPrevLesson,
    onRemoveBranches, panToPostId, parentMap, prevParentMap,
}) => {
    const containerRef = useRef(null);
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [camera, setCamera] = useState({ x: 0, y: 40, scale: 1 });
    const cameraRef = useRef(camera);
    const [isDragging, setIsDragging] = useState(false);
    const dragRef = useRef(null);
    const sbDragRef = useRef(null);
    const [nodeHeights, setNodeHeights] = useState({});
    const nodeRefs = useRef({});
    const endReachedFiredRef = useRef(false);

    useEffect(() => { cameraRef.current = camera; }, [camera]);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const ro = new ResizeObserver(entries => {
            const { width, height } = entries[0].contentRect;
            setSize({ w: width, h: height });
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const nodeW = size.w > 0 ? size.w - 60 : 860;

    const lessonItems = useMemo(() =>
        feedItems.filter(i => i.feed_item_type === 'lesson'),
    [feedItems]);

    // Measure heights for rendered nodes
    useEffect(() => {
        const observers = {};
        lessonItems.forEach(item => {
            const el = nodeRefs.current[item.post_id];
            if (!el) return;
            const ro = new ResizeObserver(entries => {
                const h = entries[0].contentRect.height;
                setNodeHeights(prev => prev[item.post_id] === h ? prev : { ...prev, [item.post_id]: h });
            });
            ro.observe(el);
            observers[item.post_id] = ro;
        });
        return () => Object.values(observers).forEach(ro => ro.disconnect());
    }, [lessonItems]);

    const positions = useMemo(() => {
        const pos = {};
        const isNext = id => !!parentMap.get(id);
        const isPrev = id => !!prevParentMap.get(id);
        const mainChain = lessonItems.filter(l => !isNext(l.post_id) && !isPrev(l.post_id));
        const nextBranches = lessonItems.filter(l => isNext(l.post_id));
        const prevBranches = lessonItems.filter(l => isPrev(l.post_id));

        let y = 0;
        mainChain.forEach(item => {
            pos[item.post_id] = { x: 0, y };
            y += (nodeHeights[item.post_id] || 500) + V_GAP;
        });

        // Next branches: RIGHT, stacking down from parent y
        const nextYByParent = {};
        let remaining = nextBranches;
        let passes = 0;
        while (remaining.length && passes < 20) {
            const unresolved = [];
            remaining.forEach(item => {
                const parentId = parentMap.get(item.post_id);
                const parentPos = pos[parentId];
                if (!parentPos) { unresolved.push(item); return; }
                if (nextYByParent[parentId] === undefined) nextYByParent[parentId] = parentPos.y;
                pos[item.post_id] = { x: parentPos.x + nodeW + H_GAP, y: nextYByParent[parentId] };
                nextYByParent[parentId] += (nodeHeights[item.post_id] || 500) + V_GAP;
            });
            if (unresolved.length === remaining.length) break;
            remaining = unresolved;
            passes++;
        }
        remaining.forEach(item => { pos[item.post_id] = { x: nodeW + H_GAP, y: 0 }; });

        // Prev branches: LEFT, stacking down from parent y
        const prevYByParent = {};
        let remainingPrev = prevBranches;
        passes = 0;
        while (remainingPrev.length && passes < 20) {
            const unresolved = [];
            remainingPrev.forEach(item => {
                const parentId = prevParentMap.get(item.post_id);
                const parentPos = pos[parentId];
                if (!parentPos) { unresolved.push(item); return; }
                if (prevYByParent[parentId] === undefined) prevYByParent[parentId] = parentPos.y;
                pos[item.post_id] = { x: parentPos.x - nodeW - H_GAP, y: prevYByParent[parentId] };
                prevYByParent[parentId] += (nodeHeights[item.post_id] || 500) + V_GAP;
            });
            if (unresolved.length === remainingPrev.length) break;
            remainingPrev = unresolved;
            passes++;
        }
        remainingPrev.forEach(item => { pos[item.post_id] = { x: -(nodeW + H_GAP), y: 0 }; });

        return pos;
    }, [lessonItems, parentMap, prevParentMap, nodeHeights, nodeW]);

    const allPos = Object.values(positions);
    const minX = allPos.length ? Math.min(...allPos.map(p => p.x)) : 0;
    const minY = allPos.length ? Math.min(...allPos.map(p => p.y)) : 0;
    const maxX = allPos.length ? Math.max(...allPos.map(p => p.x)) : nodeW;
    const maxY = allPos.length ? Math.max(...allPos.map(p => p.y)) : 0;

    // Pan to a specific post when requested
    useEffect(() => {
        if (!panToPostId || !positions[panToPostId] || !size.w) return;
        const pos = positions[panToPostId];
        const h = nodeHeights[panToPostId] || 500;
        const cam = cameraRef.current;
        setCamera({
            x: size.w / 2 - (pos.x + nodeW / 2) * cam.scale,
            y: size.h / 2 - (pos.y + h / 2) * cam.scale,
            scale: cam.scale,
        });
        onPanDone?.();
    }, [panToPostId, positions, size, nodeW, nodeHeights, onPanDone]);

    // Trigger pagination when camera is near bottom of content
    useEffect(() => {
        if (!onEndReached || !size.h) return;
        const worldBottom = -camera.y / camera.scale + size.h / camera.scale;
        const contentBottom = maxY + 800;
        if (worldBottom >= contentBottom * 0.9) {
            if (!endReachedFiredRef.current) {
                endReachedFiredRef.current = true;
                onEndReached();
            }
        } else {
            endReachedFiredRef.current = false;
        }
    }, [camera.y, camera.scale, size.h, maxY, onEndReached]);

    const nodesWithBranches = useMemo(() => {
        const s = new Set();
        for (const v of parentMap.values()) s.add(v);
        for (const v of prevParentMap.values()) s.add(v);
        return s;
    }, [parentMap, prevParentMap]);

    const edges = useMemo(() => {
        const result = [];
        const isNext = id => !!parentMap.get(id);
        const isPrev = id => !!prevParentMap.get(id);
        const mainChain = lessonItems.filter(l => !isNext(l.post_id) && !isPrev(l.post_id));
        for (let i = 0; i < mainChain.length - 1; i++) {
            result.push({ from: mainChain[i].post_id, to: mainChain[i + 1].post_id, type: 'sequence' });
        }
        lessonItems.filter(l => isNext(l.post_id)).forEach(item => {
            result.push({ from: parentMap.get(item.post_id), to: item.post_id, type: 'next' });
        });
        lessonItems.filter(l => isPrev(l.post_id)).forEach(item => {
            result.push({ from: prevParentMap.get(item.post_id), to: item.post_id, type: 'prev' });
        });
        return result;
    }, [lessonItems, parentMap, prevParentMap]);

    const centeredRef = useRef(false);
    useEffect(() => {
        if (centeredRef.current || !size.w || !lessonItems.length) return;
        centeredRef.current = true;
        setCamera({ x: 30, y: 40, scale: 1 });
    }, [size.w, lessonItems.length]);

    const handleMouseDown = useCallback((e) => {
        if (e.button !== 0) return;
        setIsDragging(true);
        dragRef.current = { startX: e.clientX, startY: e.clientY, camX: cameraRef.current.x, camY: cameraRef.current.y };
    }, []);

    const handleMouseMove = useCallback((e) => {
        const drag = dragRef.current;
        if (!drag) return;
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        setCamera(c => ({ ...c, x: drag.camX + dx, y: drag.camY + dy }));
    }, []);

    const handleMouseUp = useCallback(() => { dragRef.current = null; setIsDragging(false); }, []);

    const handleWheel = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        const cam = cameraRef.current;
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const newScale = Math.min(2.5, Math.max(0.2, cam.scale * factor));
        const ratio = newScale / cam.scale;
        setCamera({ x: mx - (mx - cam.x) * ratio, y: my - (my - cam.y) * ratio, scale: newScale });
    }, []);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        el.addEventListener('wheel', handleWheel, { passive: false });
        return () => el.removeEventListener('wheel', handleWheel);
    }, [handleWheel]);

    useEffect(() => {
        const onMove = (e) => {
            const drag = sbDragRef.current;
            if (!drag) return;
            const delta = drag.axis === 'h' ? e.clientX - drag.startMouse : e.clientY - drag.startMouse;
            const newThumb = Math.max(0, Math.min(drag.scrollable, drag.startThumb + delta));
            const frac = drag.scrollable > 0 ? newThumb / drag.scrollable : 0;
            // frac 0 = top/left of content (maxCam), frac 1 = bottom/right (minCam)
            setCamera(c => drag.axis === 'h'
                ? { ...c, x: drag.maxCam - frac * (drag.maxCam - drag.minCam) }
                : { ...c, y: drag.maxCam - frac * (drag.maxCam - drag.minCam) }
            );
        };
        const onUp = () => { sbDragRef.current = null; };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    }, []);

    const zoom = useCallback((factor) => {
        setCamera(c => {
            const newScale = Math.min(2.5, Math.max(0.2, c.scale * factor));
            const ratio = newScale / c.scale;
            const cx = (containerRef.current?.clientWidth || 800) / 2;
            const cy = (containerRef.current?.clientHeight || 600) / 2;
            return { x: cx - (cx - c.x) * ratio, y: cy - (cy - c.y) * ratio, scale: newScale };
        });
    }, []);

    const touchRef = useRef(null);
    const handleTouchStart = useCallback((e) => {
        if (e.touches.length === 1) {
            touchRef.current = { startX: e.touches[0].clientX, startY: e.touches[0].clientY, camX: cameraRef.current.x, camY: cameraRef.current.y };
        }
    }, []);
    const handleTouchMove = useCallback((e) => {
        if (!touchRef.current || e.touches.length !== 1) return;
        e.preventDefault();
        const dx = e.touches[0].clientX - touchRef.current.startX;
        const dy = e.touches[0].clientY - touchRef.current.startY;
        setCamera(c => ({ ...c, x: touchRef.current.camX + dx, y: touchRef.current.camY + dy }));
    }, []);
    const handleTouchEnd = useCallback(() => { touchRef.current = null; }, []);

    if (!lessonItems.length) {
        return (
            <div className="branch-canvas-container">
                <p className="large-text faded-text">No lessons yet. Find subjects in the explore feed.</p>
            </div>
        );
    }

    const totalW = maxX - minX + nodeW + H_GAP * 2;
    const totalH = maxY - minY + 1200;

    // Camera bounds: maxCam = top/left of content visible, minCam = bottom/right visible
    const maxCamX = -minX * camera.scale + H_GAP * camera.scale;
    const minCamX = size.w - (maxX + nodeW + H_GAP) * camera.scale;
    const maxCamY = -minY * camera.scale + V_GAP * camera.scale;
    const minCamY = size.h - (maxY + 600) * camera.scale;

    // Scrollbar geometry — frac 0 = top/left thumb position
    const hTrackLen = size.w - SB_SIZE - SB_GAP * 3;
    const vTrackLen = size.h - SB_SIZE - SB_GAP * 3;
    const hThumbW = Math.max(SB_MIN_THUMB, hTrackLen * Math.min(1, size.w / Math.max(1, totalW * camera.scale)));
    const vThumbH = Math.max(SB_MIN_THUMB, vTrackLen * Math.min(1, size.h / Math.max(1, totalH * camera.scale)));
    const hScrollable = hTrackLen - hThumbW;
    const vScrollable = vTrackLen - vThumbH;
    const hFrac = maxCamX > minCamX ? Math.max(0, Math.min(1, (maxCamX - camera.x) / (maxCamX - minCamX))) : 0;
    const vFrac = maxCamY > minCamY ? Math.max(0, Math.min(1, (maxCamY - camera.y) / (maxCamY - minCamY))) : 0;
    const hThumbLeft = SB_GAP + hFrac * hScrollable;
    const vThumbTop = SB_GAP + vFrac * vScrollable;

    const startSbDrag = (axis, thumbOffset, e) => {
        e.stopPropagation();
        e.preventDefault();
        sbDragRef.current = {
            axis,
            startMouse: axis === 'h' ? e.clientX : e.clientY,
            startThumb: thumbOffset,
            scrollable: axis === 'h' ? hScrollable : vScrollable,
            minCam: axis === 'h' ? minCamX : minCamY,
            maxCam: axis === 'h' ? maxCamX : maxCamY,
        };
    };

    // Virtualization: only render nodes within viewport + buffer
    const worldViewLeft   = -camera.x / camera.scale - RENDER_BUFFER;
    const worldViewRight  = -camera.x / camera.scale + size.w / camera.scale + RENDER_BUFFER;
    const worldViewTop    = -camera.y / camera.scale - RENDER_BUFFER;
    const worldViewBottom = -camera.y / camera.scale + size.h / camera.scale + RENDER_BUFFER;

    // SVG bounds cover all content
    const pad = H_GAP * 2;
    const svgLeft = minX - pad;
    const svgTop = minY - pad;
    const svgW = maxX - minX + nodeW + pad * 2;
    const svgH = maxY - minY + 1200 + pad * 2;

    return (
        <div
            ref={containerRef}
            className={`branch-canvas-container${isDragging ? ' is-dragging' : ''}`}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
        >
            <div
                className="branch-canvas-world"
                style={{ transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`, transformOrigin: '0 0' }}
            >
                <svg
                    className="branch-canvas-edges"
                    style={{
                        position: 'absolute',
                        left: svgLeft,
                        top: svgTop,
                        width: svgW,
                        height: svgH,
                        pointerEvents: 'none',
                    }}
                    viewBox={`${svgLeft} ${svgTop} ${svgW} ${svgH}`}
                >
                    {edges.map((edge, i) => {
                        const from = positions[edge.from];
                        const to = positions[edge.to];
                        if (!from || !to) return null;
                        const fromH = nodeHeights[edge.from] || 500;
                        const toH = nodeHeights[edge.to] || 500;
                        if (edge.type === 'sequence') {
                            return (
                                <line key={i}
                                    x1={from.x + nodeW / 2} y1={from.y + fromH}
                                    x2={to.x + nodeW / 2}   y2={to.y}
                                    className="branch-edge-sequence"
                                />
                            );
                        }
                        if (edge.type === 'prev') {
                            return (
                                <line key={i}
                                    x1={from.x}       y1={from.y + fromH / 2}
                                    x2={to.x + nodeW} y2={to.y + toH / 2}
                                    className="branch-edge-branch"
                                />
                            );
                        }
                        return (
                            <line key={i}
                                x1={from.x + nodeW} y1={from.y + fromH / 2}
                                x2={to.x}           y2={to.y + toH / 2}
                                className="branch-edge-branch"
                            />
                        );
                    })}
                </svg>

                {lessonItems.map(item => {
                    const pos = positions[item.post_id];
                    if (!pos) return null;
                    const h = nodeHeights[item.post_id] || 500;
                    const inView = pos.x + nodeW > worldViewLeft && pos.x < worldViewRight
                                && pos.y + h > worldViewTop    && pos.y < worldViewBottom;
                    const hasBranches = nodesWithBranches.has(item.post_id);

                    // Off-screen placeholder preserves layout without rendering heavy ContentWidget
                    if (!inView) {
                        return (
                            <div
                                key={item.post_id}
                                ref={el => { nodeRefs.current[item.post_id] = el; }}
                                className="branch-canvas-node"
                                style={{ left: pos.x, top: pos.y, width: nodeW, height: h, minHeight: h }}
                            />
                        );
                    }

                    // prevLessons override: if this item was opened as a next-branch, show its
                    // opener as the "previous lesson" so the user can navigate back left
                    const openerParentId = parentMap.get(item.post_id);
                    const openerParent = openerParentId
                        ? feedItems.find(i => i.post_id === openerParentId)
                        : null;
                    const prevLessonsOverride = openerParent
                        ? [{ post_id: openerParent.post_id, title: openerParent.title || '' }]
                        : undefined;

                    return (
                        <div
                            key={item.post_id}
                            ref={el => { nodeRefs.current[item.post_id] = el; }}
                            className="branch-canvas-node"
                            style={{ left: pos.x, top: pos.y, width: nodeW }}
                            onMouseDown={e => e.stopPropagation()}
                            onTouchStart={e => e.stopPropagation()}
                        >
                            {hasBranches && onRemoveBranches && (
                                <button
                                    className="branch-node-close"
                                    onClick={e => { e.stopPropagation(); onRemoveBranches(item.post_id); }}
                                    aria-label="Collapse branches"
                                >
                                    <FaTimes />
                                </button>
                            )}
                            {item.is_repost && (
                                <RepostIndicator
                                    reposter={{ feed_id: item.reposted_by, feed_name: item.reposted_by_name || 'Unknown' }}
                                    repostedAt={item.reposted_at}
                                />
                            )}
                            {item.parentPost && <ContentWidget post={item.parentPost} showAsParent />}
                            <ContentWidget
                                post={item}
                                parent={item.parentPost || null}
                                collapsed
                                onNextLesson={(lesson) => onNextLesson(lesson, item.post_id)}
                                onPrevLesson={(lesson) => onPrevLesson(lesson, item.post_id)}
                                prevLessons={prevLessonsOverride}
                            />
                        </div>
                    );
                })}
            </div>

            <div className="branch-zoom-controls">
                <button onClick={() => zoom(1.2)} aria-label="Zoom in"><FaPlus /></button>
                <button onClick={() => zoom(1 / 1.2)} aria-label="Zoom out"><FaMinus /></button>
            </div>

            <div className="branch-scrollbar branch-scrollbar-h">
                <div
                    className="branch-scrollbar-thumb"
                    style={{ width: hThumbW, left: hThumbLeft }}
                    onMouseDown={e => startSbDrag('h', hThumbLeft - SB_GAP, e)}
                />
            </div>

            <div className="branch-scrollbar branch-scrollbar-v">
                <div
                    className="branch-scrollbar-thumb"
                    style={{ height: vThumbH, top: vThumbTop }}
                    onMouseDown={e => startSbDrag('v', vThumbTop - SB_GAP, e)}
                />
            </div>
        </div>
    );
};

export default LessonBranchCanvas;
