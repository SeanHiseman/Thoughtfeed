import api from '../api';
import { AuthContext } from '../components/authContext';
import ContentWidget from '../components/content/contentWidget';
import LessonBranchCanvas from '../components/lessons/lessonBranchCanvas';
import { Link } from 'react-router-dom';
import MembershipModal from '../components/modals/membershipModal';
import RepostIndicator from '../components/content/repostIndicator';
import SwipeableAside from '../components/swipeableAside';
import WidgetCard from '../components/widgets/widgetCard';
import { FaCircleNotch, FaCodeBranch, FaBars } from 'react-icons/fa';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom';

const calcXPProgress = (totalXp, level) => {
    const xpForLevel = (level - 1) * (level - 1) * 25;
    const xpForNextLevel = level * level * 25;
    const span = xpForNextLevel - xpForLevel;
    return span > 0 ? Math.min(100, Math.round(((totalXp - xpForLevel) / span) * 100)) : 100;
};

const LessonsFeed = () => {
    const { isAuthenticated, user } = useContext(AuthContext);
    const navigate = useNavigate();
    useEffect(() => {
        if (user && !user.has_onboarded) navigate('/onboarding', { replace: true });
    }, [user, navigate]);
    const location = useLocation();
    const queryClient = useQueryClient();
    const scrollRef = useRef(null);
    const { rightClasses, closeDrawers, mobileOpen } = useOutletContext();

    // Lock body scroll so only channel-feed scrolls, not the whole page
    useEffect(() => {
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = ''; };
    }, []);

    const isMobile = () => window.matchMedia("(max-width:768px)").matches;
    const computedRightClasses = [
        rightClasses,
        isMobile() && mobileOpen === "right" ? "open" : ""
    ].filter(Boolean).join(" ");

    // Always fetch fresh from server; localStorage is only used for instant first render
    const fetchOffsetRef = useRef(0);
    const initialOffsetSetRef = useRef(false);

    const fetchFeedItems = async () => {
        const response = await api.get('/knowledge/lessons_queue');
        const serverItems = Array.isArray(response.data?.feed_items) ? response.data.feed_items
            : (response.data?.posts || []).map(p => ({ feed_item_type: 'lesson', ...p }));
        fetchOffsetRef.current = serverItems.filter(i => i.feed_item_type === 'lesson' && !i.is_review).length;
        initialOffsetSetRef.current = true;
        if (!response.data?.has_more) setNoMoreQueue(true);
        // Preserve locally-inserted lessons (e.g. just created) that aren't in the server response yet
        const serverPostIds = new Set(serverItems.filter(i => i.post_id).map(i => i.post_id));
        const existingCached = (() => { try { return JSON.parse(localStorage.getItem('lessonsFeedItems') || '[]'); } catch { return []; } })();
        const localOnly = existingCached.filter(i => i.feed_item_type === 'lesson' && i.post_id && !serverPostIds.has(i.post_id));
        const items = localOnly.length ? [...localOnly, ...serverItems] : serverItems;
        localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
        return items;
    };

    const { data: feedItems = [], isLoading } = useQuery({
        queryKey: ['lessonsFeed'],
        queryFn: fetchFeedItems,
        enabled: isAuthenticated,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        staleTime: 0,
        initialData: () => {
            try {
                const cached = JSON.parse(localStorage.getItem('lessonsFeedItems') || 'null');
                if (Array.isArray(cached) && cached.length) return cached;
            } catch {}
            return undefined;
        },
    });

    // Set initial offset from cached data if fresh fetch hasn't run yet
    useEffect(() => {
        if (!initialOffsetSetRef.current && feedItems.length > 0) {
            fetchOffsetRef.current = feedItems.filter(i => i.feed_item_type === 'lesson' && !i.is_review).length;
        }
    }, [feedItems]);

    const [viewMode, setViewMode] = useState('linear');
    const [showBranchMembershipModal, setShowBranchMembershipModal] = useState(false);
    const [panToPostId, setPanToPostId] = useState(null);
    const [parentMap, setParentMap] = useState(new Map());
    const [prevParentMap, setPrevParentMap] = useState(new Map());
    const parentMapRef = useRef(new Map());
    const prevParentMapRef = useRef(new Map());
    useEffect(() => { parentMapRef.current = parentMap; }, [parentMap]);
    useEffect(() => { prevParentMapRef.current = prevParentMap; }, [prevParentMap]);

    const [generatingMore, setGeneratingMore] = useState(false);
    const [generatingMoreProgress, setGeneratingMoreProgress] = useState(null);
    const [noMoreNodes, setNoMoreNodes] = useState(false);
    const generateMoreTriggeredRef = useRef(false);
    const [noMoreQueue, setNoMoreQueue] = useState(false);
    const [fetchingMore, setFetchingMore] = useState(false);
    const fetchMoreTriggeredRef = useRef(false);

    const [xpStats, setXpStats] = useState(() => {
        try { return JSON.parse(localStorage.getItem('xpStats') || 'null'); } catch { return null; }
    });

    useEffect(() => {
        api.get('/my_xp_stats').then(res => {
            if (res.data?.success) {
                setXpStats(res.data);
                localStorage.setItem('xpStats', JSON.stringify(res.data));
            }
        }).catch(() => {});
    }, []);

    useEffect(() => {
        const handler = (e) => {
            const amount = e.detail?.amount;
            if (!amount) return;
            setXpStats(prev => {
                if (!prev) return prev;
                const newTotal = (prev.totalXp || 0) + amount;
                const newLevel = Math.floor(Math.sqrt(newTotal / 25)) + 1;
                const xpForLevel = (newLevel - 1) * (newLevel - 1) * 25;
                const xpForNextLevel = newLevel * newLevel * 25;
                const updated = { ...prev, totalXp: newTotal, level: newLevel, xpForLevel, xpForNextLevel };
                localStorage.setItem('xpStats', JSON.stringify(updated));
                return updated;
            });
        };
        window.addEventListener('xpEarned', handler);
        return () => window.removeEventListener('xpEarned', handler);
    }, []);
    const endSentinelRef = useRef(null);
    const scrollBehaviorRef = useRef('instant');
    const generatingLessonRef = useRef(false);

    const removeBranchNode = useCallback((postId) => {
        const pMap = parentMapRef.current;
        const ppMap = prevParentMapRef.current;
        const getDesc = (id) => {
            const s = String(id);
            const r = [];
            for (const [c, p] of pMap) { if (String(p) === s) { r.push(c); r.push(...getDesc(c)); } }
            for (const [c, p] of ppMap) { if (String(p) === s) { r.push(c); r.push(...getDesc(c)); } }
            return r;
        };
        const toRemove = new Set([String(postId), ...getDesc(postId).map(String)]);
        queryClient.setQueryData(['lessonsFeed'], (old) => {
            const items = (Array.isArray(old) ? old : []).filter(i => !toRemove.has(String(i.post_id)));
            localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
            return items;
        });
        setParentMap(prev => { const m = new Map(prev); for (const [k] of pMap) { if (toRemove.has(String(k))) m.delete(k); } return m; });
        setPrevParentMap(prev => { const m = new Map(prev); for (const [k] of ppMap) { if (toRemove.has(String(k))) m.delete(k); } return m; });
    }, [queryClient]);

    const handlePrevLesson = useCallback(async (lesson, currentPostId) => {
        if (!lesson?.post_id) return;
        const mode = viewMode;
        const currentItems = queryClient.getQueryData(['lessonsFeed']) || [];
        const pidStr = String(lesson.post_id);
        const curStr = String(currentPostId);
        const pMap = parentMapRef.current;
        const ppMap = prevParentMapRef.current;
        const isDirectlyConnected = [...ppMap.entries()].some(([k, v]) => String(k) === pidStr && String(v) === curStr);
        const isReverseConnected = [...pMap.entries()].some(([k, v]) => String(k) === curStr && String(v) === pidStr);
        if (isDirectlyConnected || isReverseConnected) {
            if (mode === 'branch') {
                isDirectlyConnected ? removeBranchNode(lesson.post_id) : setPanToPostId(lesson.post_id);
            } else {
                const existingIdx = currentItems.findIndex(item => String(item.post_id) === pidStr);
                if (existingIdx !== -1) { scrollBehaviorRef.current = 'smooth'; newLessonRef.current = existingIdx; }
            }
            return;
        }
        const postRes = await api.get(`/knowledge/lesson_post/${lesson.post_id}`).catch(() => null);
        const feedItem = postRes?.data?.post
            ? { ...postRes.data.post, feed_item_type: 'lesson' }
            : { feed_item_type: 'lesson', is_lesson: true, post_id: lesson.post_id, title: lesson.title || '' };
        setPrevParentMap(prev => new Map([...prev, [lesson.post_id, currentPostId]]));
        if (mode === 'branch') {
            queryClient.setQueryData(['lessonsFeed'], (old) => {
                const items = Array.isArray(old) ? [...old, feedItem] : [feedItem];
                localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
                return items;
            });
            setPanToPostId(lesson.post_id);
        } else {
            let actualIdx = 0;
            queryClient.setQueryData(['lessonsFeed'], (old) => {
                const items = Array.isArray(old) ? [...old] : [];
                const latestIdx = items.findIndex(i => i.feed_item_type === 'lesson' && i.post_id === currentPostId);
                actualIdx = latestIdx === -1 ? 0 : latestIdx;
                items.splice(actualIdx, 0, feedItem);
                localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
                return items;
            });
            scrollBehaviorRef.current = 'smooth';
            newLessonRef.current = actualIdx;
        }
    }, [queryClient, viewMode, removeBranchNode]);

    const handleNextLesson = useCallback(async (lesson, currentPostId) => {
        const mode = viewMode;
        const currentItems = queryClient.getQueryData(['lessonsFeed']) || [];
        const currentIdx = currentItems.findIndex(item =>
            item.feed_item_type === 'lesson' && item.post_id === currentPostId
        );
        if (currentIdx === -1) return;
        const currentItem = currentItems[currentIdx];

        const buildFeedItem = (postId, d = {}) => ({
            feed_item_type: 'lesson',
            is_lesson: true,
            parent_id: null,
            post_id: postId,
            title: d.title || lesson.title || '',
            feed_id: d.feed_id || lesson.feed_id || currentItem.feed_id || null,
            channel_id: d.channel_id || lesson.channel_id || currentItem.channel_id || null,
            poster_id: d.feed_id || lesson.feed_id || currentItem.feed_id || null,
            parentChannel: {
                channel_id: d.channel_id || lesson.channel_id || currentItem.channel_id || null,
                channel_name: d.channel_name || lesson.channel_name || currentItem.parentChannel?.channel_name || null,
                feed: {
                    feed_id: d.feed_id || lesson.feed_id || currentItem.feed_id || null,
                    feed_name: d.feed_name || lesson.feed_name || currentItem.parentChannel?.feed?.feed_name || null,
                    feed_photo: d.feed_photo || lesson.feed_photo || currentItem.parentChannel?.feed?.feed_photo || null,
                    is_group: true,
                },
            },
        });

        if (lesson.post_id) {
            const pidStr = String(lesson.post_id);
            const curStr = String(currentPostId);
            const pMap = parentMapRef.current;
            const ppMap = prevParentMapRef.current;
            const isDirectlyConnected = [...pMap.entries()].some(([k, v]) => String(k) === pidStr && String(v) === curStr);
            const isReverseConnected = [...ppMap.entries()].some(([k, v]) => String(k) === curStr && String(v) === pidStr);
            if (isDirectlyConnected || isReverseConnected) {
                if (mode === 'branch') {
                    isDirectlyConnected ? removeBranchNode(lesson.post_id) : setPanToPostId(lesson.post_id);
                } else {
                    const existingIdx = currentItems.findIndex(item => String(item.post_id) === pidStr);
                    if (existingIdx !== -1) { scrollBehaviorRef.current = 'smooth'; newLessonRef.current = existingIdx; }
                }
                return;
            }
            const postRes = await api.get(`/knowledge/lesson_post/${lesson.post_id}`).catch(() => null);
            const feedItem = postRes?.data?.post
                ? { ...postRes.data.post, feed_item_type: 'lesson' }
                : buildFeedItem(lesson.post_id);
            setParentMap(prev => new Map([...prev, [lesson.post_id, currentPostId]]));
            if (mode === 'branch') {
                queryClient.setQueryData(['lessonsFeed'], (old) => {
                    const items = Array.isArray(old) ? [...old, feedItem] : [feedItem];
                    localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
                    return items;
                });
                setPanToPostId(lesson.post_id);
            } else {
                let actualIdx = currentIdx + 1;
                queryClient.setQueryData(['lessonsFeed'], (old) => {
                    const items = Array.isArray(old) ? [...old] : [];
                    const latestIdx = items.findIndex(i => i.feed_item_type === 'lesson' && i.post_id === currentPostId);
                    actualIdx = latestIdx === -1 ? items.length : latestIdx + 1;
                    items.splice(actualIdx, 0, feedItem);
                    localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
                    return items;
                });
                scrollBehaviorRef.current = 'smooth';
                newLessonRef.current = actualIdx;
            }
        } else {
            if (generatingLessonRef.current) return;
            generatingLessonRef.current = true;
            const lessonRes = await api.post('/generate_lesson', {
                graphNodeId: lesson.node_id || undefined,
                graphId: lesson.graph_id || undefined,
                prompt: lesson.title,
                addToSubject: !!lesson.graph_id,
                feed_id: lesson.feed_id || currentItem.feed_id || undefined,
                channel_id: lesson.channel_id || currentItem.channel_id || undefined,
            }).catch(() => null).finally(() => { generatingLessonRef.current = false; });
            if (!lessonRes?.data?.post_id) return;
            const newItem = buildFeedItem(lessonRes.data.post_id, lessonRes.data);
            setParentMap(prev => new Map([...prev, [lessonRes.data.post_id, currentPostId]]));
            if (mode === 'branch') {
                queryClient.setQueryData(['lessonsFeed'], (old) => {
                    const items = Array.isArray(old) ? [...old, newItem] : [newItem];
                    localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
                    return items;
                });
                setPanToPostId(lessonRes.data.post_id);
            } else {
                let actualIdx = currentIdx + 1;
                queryClient.setQueryData(['lessonsFeed'], (old) => {
                    const items = Array.isArray(old) ? [...old] : [];
                    const latestIdx = items.findIndex(i => i.feed_item_type === 'lesson' && i.post_id === currentPostId);
                    actualIdx = latestIdx === -1 ? items.length : latestIdx + 1;
                    items.splice(actualIdx, 0, newItem);
                    localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
                    return items;
                });
                scrollBehaviorRef.current = 'smooth';
                newLessonRef.current = actualIdx;
            }
        }
    }, [queryClient, viewMode, removeBranchNode]);

    const handleRemoveBranches = useCallback((postId) => {
        const getDescendants = (id, pMap, ppMap) => {
            const result = [];
            for (const [child, parent] of pMap) { if (parent === id) { result.push(child); result.push(...getDescendants(child, pMap, ppMap)); } }
            for (const [child, parent] of ppMap) { if (parent === id) { result.push(child); result.push(...getDescendants(child, pMap, ppMap)); } }
            return result;
        };
        const toRemove = new Set(getDescendants(postId, parentMap, prevParentMap));
        if (!toRemove.size) return;
        queryClient.setQueryData(['lessonsFeed'], (old) => {
            const items = (Array.isArray(old) ? old : []).filter(i => !toRemove.has(i.post_id));
            localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
            return items;
        });
        setParentMap(prev => { const m = new Map(prev); for (const id of toRemove) m.delete(id); return m; });
        setPrevParentMap(prev => { const m = new Map(prev); for (const id of toRemove) m.delete(id); return m; });
    }, [parentMap, prevParentMap, queryClient]);

    const generateMore = useCallback(async () => {
        if (generatingMore || noMoreNodes || generateMoreTriggeredRef.current) return;
        generateMoreTriggeredRef.current = true;
        setGeneratingMore(true);
        try {
            const res = await api.post('/knowledge/generate_more');
            const nodes = res.data?.nodes || [];
            if (!nodes.length) {
                setNoMoreNodes(true);
                generateMoreTriggeredRef.current = false;
                return;
            }
            const total = nodes.length;
            for (let i = 0; i < total; i++) {
                setGeneratingMoreProgress({ current: i + 1, total });
                const n = nodes[i];
                const lessonRes = await api.post('/generate_lesson', {
                    graphNodeId: n.node_id, graphId: n.graph_id, prompt: n.title, addToSubject: true
                }).catch(() => null);
                if (lessonRes?.data?.post_id) {
                    const d = lessonRes.data;
                    const newItem = {
                        feed_item_type: 'lesson',
                        is_lesson: true,
                        parent_id: null,
                        post_id: d.post_id,
                        title: d.title || '',
                        feed_id: d.feed_id,
                        channel_id: d.channel_id,
                        poster_id: null,
                        parentChannel: {
                            channel_id: d.channel_id,
                            channel_name: d.channel_name,
                            feed: {
                                feed_id: d.feed_id,
                                feed_name: d.feed_name,
                                feed_photo: d.feed_photo || null,
                                is_group: d.is_subject,
                            },
                        },
                    };
                    queryClient.setQueryData(['lessonsFeed'], (old) => {
                        const current = Array.isArray(old) ? old : [];
                        const updated = [...current, newItem];
                        localStorage.setItem('lessonsFeedItems', JSON.stringify(updated));
                        return updated;
                    });
                }
            }
            generateMoreTriggeredRef.current = false;
        } catch {
            generateMoreTriggeredRef.current = false;
        } finally {
            setGeneratingMore(false);
            setGeneratingMoreProgress(null);
        }
    }, [generatingMore, noMoreNodes, queryClient]);

    const fetchMoreFromQueue = useCallback(async () => {
        if (fetchingMore || noMoreQueue || fetchMoreTriggeredRef.current) return;
        fetchMoreTriggeredRef.current = true;
        setFetchingMore(true);
        try {
            const res = await api.get('/knowledge/lessons_queue', { params: { offset: fetchOffsetRef.current } });
            const newItems = Array.isArray(res.data?.feed_items) ? res.data.feed_items : [];
            const newLessons = newItems.filter(i => i.feed_item_type === 'lesson');
            if (newLessons.length > 0) {
                fetchOffsetRef.current += newLessons.length;
                queryClient.setQueryData(['lessonsFeed'], (old) => {
                    const updated = [...(Array.isArray(old) ? old : []), ...newItems];
                    localStorage.setItem('lessonsFeedItems', JSON.stringify(updated));
                    return updated;
                });
            }
            if (!res.data?.has_more || newLessons.length === 0) setNoMoreQueue(true);
        } catch {
            // allow retry on next scroll
        } finally {
            setFetchingMore(false);
            fetchMoreTriggeredRef.current = false;
        }
    }, [fetchingMore, noMoreQueue, queryClient]);

    const handleEndReached = useCallback(() => {
        if (!noMoreQueue) fetchMoreFromQueue();
        else generateMore();
    }, [noMoreQueue, fetchMoreFromQueue, generateMore]);

    // Scroll tracking and dismiss logic
    const itemRefs = useRef([]);
    const newLessonRef = useRef(null);
    const viewedItemsRef = useRef(new Set());
    const interactedItemsRef = useRef(new Set());
    const dismissQueueRef = useRef([]);
    const widgetDismissQueueRef = useRef([]);
    const bottomSentinelRefs = useRef([]);

    // Listen for lesson/widget interactions
    useEffect(() => {
        const handleInteraction = (e) => {
            const { post_id } = e.detail || {};
            if (post_id) interactedItemsRef.current.add(post_id);
        };
        window.addEventListener('lessonInteraction', handleInteraction);
        return () => window.removeEventListener('lessonInteraction', handleInteraction);
    }, []);

    // Remove all items from a feed when the user unfollows it
    useEffect(() => {
        const handleUnfollow = (e) => {
            const { feedId } = e.detail || {};
            if (!feedId) return;
            queryClient.setQueryData(['lessonsFeed'], (old) => {
                const updated = (Array.isArray(old) ? old : []).filter(item =>
                    item.feed_id !== feedId
                );
                localStorage.setItem('lessonsFeedItems', JSON.stringify(updated));
                return updated;
            });
        };
        window.addEventListener('feedUnfollowed', handleUnfollow);
        return () => window.removeEventListener('feedUnfollowed', handleUnfollow);
    }, [queryClient]);

    // Remove completed lessons from local cache so they don't repeat
    useEffect(() => {
        const handleCompleted = (e) => {
            const { post_id } = e.detail || {};
            if (!post_id) return;
            try {
                const cached = JSON.parse(localStorage.getItem('lessonsFeedItems') || '[]');
                const updated = cached.filter(item => item.post_id !== post_id);
                localStorage.setItem('lessonsFeedItems', JSON.stringify(updated));
            } catch {}
        };
        window.addEventListener('lessonCompleted', handleCompleted);
        return () => window.removeEventListener('lessonCompleted', handleCompleted);
    }, []);

    // Batch sync dismissed lessons and widgets on unmount or page close
    useEffect(() => {
        const syncDismissed = () => {
            const lessonQueue = dismissQueueRef.current;
            if (lessonQueue.length) {
                const blob = new Blob([JSON.stringify({ postIds: lessonQueue })], { type: 'application/json' });
                navigator.sendBeacon('/api/knowledge/dismiss_lessons', blob);
                dismissQueueRef.current = [];
            }
            const widgetQueue = widgetDismissQueueRef.current;
            if (widgetQueue.length) {
                const blob = new Blob([JSON.stringify({ widgetIds: widgetQueue })], { type: 'application/json' });
                navigator.sendBeacon('/api/widget/dismiss', blob);
                widgetDismissQueueRef.current = [];
            }
        };
        window.addEventListener('beforeunload', syncDismissed);
        return () => {
            syncDismissed();
            window.removeEventListener('beforeunload', syncDismissed);
        };
    }, []);

    // IntersectionObserver for scroll-past detection
    const observerRef = useRef(null);
    useEffect(() => {
        if (!scrollRef.current) return;
        observerRef.current = new IntersectionObserver((entries) => {
            let maxIndex = parseInt(localStorage.getItem('lessonsLastViewedIndex') || '-1', 10);
            entries.forEach(entry => {
                const idx = parseInt(entry.target.dataset.index, 10);
                const itemId = entry.target.dataset.itemId;
                const itemType = entry.target.dataset.itemType;
                if (entry.isIntersecting) {
                    if (!isNaN(idx) && idx > maxIndex) maxIndex = idx;
                    if (itemId) viewedItemsRef.current.add(itemId);
                } else if (entry.boundingClientRect.top < 0 && itemId) {
                    if (viewedItemsRef.current.has(itemId) && !interactedItemsRef.current.has(itemId)) {
                        if (itemType === 'widget') {
                            widgetDismissQueueRef.current.push(itemId);
                        } else {
                            dismissQueueRef.current.push(itemId);
                        }
                        viewedItemsRef.current.delete(itemId);
                        try {
                            const cached = JSON.parse(localStorage.getItem('lessonsFeedItems') || '[]');
                            const updated = cached.filter(item => {
                                const id = item.feed_item_type === 'widget' ? item.widget_id : item.post_id;
                                return id !== itemId;
                            });
                            localStorage.setItem('lessonsFeedItems', JSON.stringify(updated));
                        } catch {}
                    }
                }
            });
            localStorage.setItem('lessonsLastViewedIndex', String(maxIndex));
        }, { root: scrollRef.current, threshold: 0.1 });
        return () => observerRef.current?.disconnect();
    }, []);

    // Observe each feed item
    useEffect(() => {
        if (!observerRef.current) return;
        const observer = observerRef.current;
        itemRefs.current.forEach(el => { if (el) observer.observe(el); });
        return () => observer.disconnect();
    }, [feedItems.length]);

    // IntersectionObserver for "fully viewed" detection
    const fullyViewedObserverRef = useRef(null);
    useEffect(() => {
        if (!scrollRef.current) return;
        fullyViewedObserverRef.current = new IntersectionObserver((entries) => {
            let maxFullyViewed = parseInt(localStorage.getItem('lessonsLastFullyViewedIndex') || '-1', 10);
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    const idx = parseInt(entry.target.dataset.index, 10);
                    if (!isNaN(idx) && idx > maxFullyViewed) maxFullyViewed = idx;
                }
            });
            localStorage.setItem('lessonsLastFullyViewedIndex', String(maxFullyViewed));
        }, { root: scrollRef.current, threshold: 1.0 });
        return () => fullyViewedObserverRef.current?.disconnect();
    }, []);

    // Observe bottom sentinels
    useEffect(() => {
        if (!fullyViewedObserverRef.current) return;
        const observer = fullyViewedObserverRef.current;
        bottomSentinelRefs.current.forEach(el => { if (el) observer.observe(el); });
        return () => observer.disconnect();
    }, [feedItems.length]);

    // Observe end-of-feed sentinel to trigger fetch or generation
    useEffect(() => {
        if (!endSentinelRef.current || (noMoreQueue && noMoreNodes)) return;
        const margin = Math.max(window.innerHeight, 800);
        const observer = new IntersectionObserver((entries) => {
            if (entries[0]?.isIntersecting) handleEndReached();
        }, { rootMargin: `0px 0px ${margin}px 0px`, threshold: 0 });
        observer.observe(endSentinelRef.current);
        return () => observer.disconnect();
    }, [handleEndReached, noMoreQueue, noMoreNodes, feedItems.length]);

    const wasAlreadyMounted = useRef(false);
    const hasRestoredScroll = useRef(false);

    const pendingNewPostId = useRef(null);

    // Handle navigation from lesson creation — find post by ID, don't rely on a fixed index
    useEffect(() => {
        const newPostId = location.state?.newPostId;
        if (!newPostId) return;
        window.history.replaceState({}, '');
        pendingNewPostId.current = newPostId;
        // Seed query cache from localStorage so the new post is visible immediately
        queryClient.setQueryData(['lessonsFeed'], () => {
            return JSON.parse(localStorage.getItem('lessonsFeedItems') || '[]');
        });
    }, [location.state, queryClient]);

    const scrollToElement = useCallback((el, behavior = 'instant') => {
        const container = scrollRef.current;
        if (!container || !el) return;
        const containerRect = container.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const scrollOffset = elRect.top - containerRect.top + container.scrollTop;
        container.scrollTo({ top: scrollOffset, behavior });
    }, []);

    // Scroll to newly inserted lesson
    useEffect(() => {
        if (!feedItems.length) return;
        // Resolve a pending new post ID to an index once it's in the rendered list
        if (pendingNewPostId.current && newLessonRef.current === null) {
            const idx = feedItems.findIndex(item => item.post_id === pendingNewPostId.current);
            if (idx >= 0) {
                pendingNewPostId.current = null;
                newLessonRef.current = idx;
            }
        }
        if (newLessonRef.current !== null) {
            const idx = newLessonRef.current;
            const behavior = scrollBehaviorRef.current;
            scrollBehaviorRef.current = 'instant';
            newLessonRef.current = null;
            hasRestoredScroll.current = true;
            wasAlreadyMounted.current = true;
            const el = itemRefs.current[idx];
            if (el) {
                scrollToElement(el, behavior);
                // ResizeObserver keeps position pinned as lazy content loads above —
                // only needed for instant restores, not smooth next-lesson scrolls
                if (behavior !== 'smooth') {
                    const container = scrollRef.current;
                    if (container) {
                        const ro = new ResizeObserver(() => {
                            const target = itemRefs.current[idx];
                            if (target) scrollToElement(target);
                        });
                        Array.from(container.querySelectorAll('[data-index]')).forEach(child => {
                            if (parseInt(child.dataset.index, 10) <= idx) ro.observe(child);
                        });
                        return () => ro.disconnect();
                    }
                }
            }
        }
    }, [feedItems, scrollToElement]);

    const getItemId = (item) => item.feed_item_type === 'widget' ? item.widget_id : item.post_id;

    document.title = 'Lessons';
    return (
        <><div className="standard-container">
            <div ref={scrollRef} className={`channel-feed${viewMode === 'branch' ? ' branch-mode' : ''}`}>
                {viewMode === 'branch' ? (
                    <LessonBranchCanvas
                        feedItems={feedItems}
                        onEndReached={handleEndReached}
                        onNextLesson={handleNextLesson}
                        onPanDone={() => setPanToPostId(null)}
                        onPrevLesson={handlePrevLesson}
                        onRemoveBranches={handleRemoveBranches}
                        panToPostId={panToPostId}
                        parentMap={parentMap}
                        prevParentMap={prevParentMap}
                    />
                ) : isLoading ? (
                    <p className="large-text faded-text">Loading posts...</p>
                ) : feedItems.length > 0 ? (
                    <>
                    <div className="flex flex-col w-99">
                        {feedItems.map((item, idx) => {
                            if (!item) return null;
                            const itemId = getItemId(item);
                            const isWidget = item.feed_item_type === 'widget';
                            return (
                                <div
                                    key={itemId || idx}
                                    className="large-mar-bottom"
                                    ref={el => { itemRefs.current[idx] = el; }}
                                    data-index={idx}
                                    data-item-id={itemId}
                                    data-item-type={item.feed_item_type}
                                >
                                    {isWidget ? (
                                        <WidgetCard widget={item} />
                                    ) : (
                                        <>
                                            {item.is_review && (
                                                <div className="lesson-review-banner">
                                                    {item.review_reason === 'revisit'
                                                        ? 'Revisit — you skipped this earlier'
                                                        : item.review_concepts?.length
                                                            ? `Review — ${item.review_concepts.slice(0, 3).join(', ')}`
                                                            : 'Review — refresh what you learned'}
                                                </div>
                                            )}
                                            {item.is_repost && (
                                                <RepostIndicator
                                                    reposter={{ feed_id: item.reposted_by, feed_name: item.reposted_by_name || 'Unknown' }}
                                                    repostedAt={item.reposted_at}
                                                />
                                            )}
                                            {item.parentPost && (
                                                <ContentWidget post={item.parentPost} showAsParent />
                                            )}
                                            <ContentWidget collapsed={item.feed_item_type === 'lesson'} post={item} parent={item.parentPost || null} onNextLesson={item.feed_item_type === 'lesson' ? (lesson) => handleNextLesson(lesson, item.post_id) : undefined} onPrevLesson={item.feed_item_type === 'lesson' ? (lesson) => handlePrevLesson(lesson, item.post_id) : undefined} openNextIds={item.feed_item_type === 'lesson' ? new Set([...parentMap.entries()].filter(([, v]) => String(v) === String(item.post_id)).map(([k]) => String(k))) : undefined} openPrevIds={item.feed_item_type === 'lesson' ? new Set([...prevParentMap.entries()].filter(([, v]) => String(v) === String(item.post_id)).map(([k]) => String(k))) : undefined} prevLessons={item.feed_item_type === 'lesson' ? (() => { const pid = parentMap.get(item.post_id); if (!pid) return undefined; const p = feedItems.find(i => i.post_id === pid); return p ? [{ post_id: p.post_id, title: p.title || '' }] : undefined; })() : undefined} />
                                        </>
                                    )}
                                    <div
                                        ref={el => { bottomSentinelRefs.current[idx] = el; }}
                                        data-index={idx}
                                        aria-hidden="true"
                                        style={{ height: 1, marginTop: -1 }}
                                    />
                                </div>
                            );
                        })}
                    </div>
                    <div ref={endSentinelRef} style={{ padding: '24px 0', textAlign: 'center' }}>
                        {fetchingMore && (
                            <p className="small-text faded-text" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--small-margin)' }}>
                                <FaCircleNotch className="spinner" />
                                Loading more lessons...
                            </p>
                        )}
                        {generatingMore && !fetchingMore && (
                            <p className="small-text faded-text" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--small-margin)' }}>
                                <FaCircleNotch className="spinner" />
                                {generatingMoreProgress
                                    ? `Creating lesson...`
                                    : 'Creating more lessons...'}
                            </p>
                        )}
                        {noMoreQueue && noMoreNodes && !generatingMore && !fetchingMore && (
                            <p className="small-text faded-text">You're up to date. Follow more subjects in the explore feed.</p>
                        )}
                    </div>
                    </>
                ) : (
                    <p className="large-text faded-text">No lessons yet. Find subjects in the explore feed.</p>
                )}
            </div>
            <SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === "right"} onClose={closeDrawers}>
                <div className="channel-name-section">
                    <div className="channel-name">
                        <p className="large-text bold">Lessons</p>
                    </div>
                    <div className="lessons-view-toggle">
                        <button
                            className={`lessons-view-btn${viewMode === 'linear' ? ' active' : ''}`}
                            onClick={() => setViewMode('linear')}
                            title="Linear view"
                        >
                            <FaBars /> Linear
                        </button>
                        <button
                            className={`lessons-view-btn${viewMode === 'branch' ? ' active' : ''}`}
                            onClick={() => user?.has_membership ? setViewMode('branch') : setShowBranchMembershipModal(true)}
                            title="Branch view"
                        >
                            <FaCodeBranch /> Branch
                        </button>
                    </div>
                </div>
                {xpStats && (
                    <Link to="/progress" className="lessons-xp-panel">
                        <div className="lessons-xp-top">
                            <span className="level-badge">Lv.{xpStats.level}</span>
                            <span className="small-text faded-text">{xpStats.totalXp.toLocaleString()} XP</span>
                        </div>
                        <div className="progress-xp-bar">
                            <div className="progress-xp-fill" style={{ width: `${calcXPProgress(xpStats.totalXp, xpStats.level)}%` }} />
                        </div>
                        <p className="tiny-text faded-text">View progress</p>
                    </Link>
                )}
            </SwipeableAside>
        </div>
        {showBranchMembershipModal && (
            <MembershipModal isOpen onClose={() => setShowBranchMembershipModal(false)} message="Get membership to use branch view." />
        )}
        </>
    );
};

export default LessonsFeed;
