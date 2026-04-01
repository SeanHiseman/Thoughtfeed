import api from '../api';
import { AuthContext } from '../components/authContext';
import ContentWidget from '../components/content/contentWidget';
import RepostIndicator from '../components/content/repostIndicator';
import SwipeableAside from '../components/swipeableAside';
import WidgetCard from '../components/widgets/widgetCard';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom';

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

    const isMobile = () => window.matchMedia("(max-width:768px)").matches;
    const computedRightClasses = [
        rightClasses,
        isMobile() && mobileOpen === "right" ? "open" : ""
    ].filter(Boolean).join(" ");

    // Cache validation — stale after 24 hours
    const isCacheValid = useCallback(() => {
        try {
            const meta = JSON.parse(localStorage.getItem('lessonsFeedMeta') || 'null');
            if (!meta?.generated_at) return false;
            return Date.now() - meta.generated_at < 24 * 60 * 60 * 1000;
        } catch { return false; }
    }, []);

    const fetchFeedItems = async () => {
        if (isCacheValid()) {
            const cached = JSON.parse(localStorage.getItem('lessonsFeedItems') || 'null');
            if (cached?.length) return cached;
            // Fallback: try legacy cache key
            const legacyPosts = JSON.parse(localStorage.getItem('lessonsFeedPosts') || '[]');
            if (legacyPosts.length) {
                // Migrate: wrap legacy posts as lesson items
                const migrated = legacyPosts.map(p => ({ feed_item_type: 'lesson', ...p }));
                localStorage.setItem('lessonsFeedItems', JSON.stringify(migrated));
                localStorage.removeItem('lessonsFeedPosts');
                return migrated;
            }
        }
        const response = await api.get('/knowledge/lessons_queue');
        const feedItems = Array.isArray(response.data?.feed_items) ? response.data.feed_items : [];
        // Fallback for backward compat if server returns only posts
        const items = feedItems.length
            ? feedItems
            : (response.data?.posts || []).map(p => ({ feed_item_type: 'lesson', ...p }));
        if (items.length) {
            localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
            localStorage.removeItem('lessonsFeedPosts');
            localStorage.setItem('lessonsFeedMeta', JSON.stringify({ generated_at: response.data?.generated_at || Date.now() }));
        }
        return items;
    };

    const { data: feedItems = [], isLoading } = useQuery({
        queryKey: ['lessonsFeed'],
        queryFn: fetchFeedItems,
        enabled: isAuthenticated,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        initialData: () => {
            try {
                const cached = JSON.parse(localStorage.getItem('lessonsFeedItems') || 'null');
                if (cached?.length && isCacheValid()) return cached;
                // Legacy fallback
                const legacy = JSON.parse(localStorage.getItem('lessonsFeedPosts') || 'null');
                if (legacy?.length && isCacheValid()) return legacy.map(p => ({ feed_item_type: 'lesson', ...p }));
            } catch {}
            return undefined;
        },
    });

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

    const wasAlreadyMounted = useRef(false);
    const hasRestoredScroll = useRef(false);

    // Handle navigation from lesson creation
    useEffect(() => {
        if (location.state?.newLessonIndex === undefined) return;
        const insertIndex = location.state.newLessonIndex;
        const lastViewed = parseInt(localStorage.getItem('lessonsLastViewedIndex') || '-1', 10);
        if (lastViewed >= insertIndex) {
            localStorage.setItem('lessonsLastViewedIndex', String(lastViewed + 1));
        }
        queryClient.setQueryData(['lessonsFeed'], () => {
            return JSON.parse(localStorage.getItem('lessonsFeedItems') || '[]');
        });
        newLessonRef.current = insertIndex;
        window.history.replaceState({}, '');
    }, [location.state, queryClient]);

    const scrollToElement = useCallback((el, behavior = 'instant') => {
        const container = scrollRef.current;
        if (!container || !el) return;
        const containerRect = container.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const scrollOffset = elRect.top - containerRect.top + container.scrollTop;
        container.scrollTo({ top: scrollOffset, behavior });
    }, []);

    // Scroll to newly inserted lesson or restore scroll position
    useEffect(() => {
        if (!feedItems.length) return;
        if (newLessonRef.current !== null) {
            const idx = newLessonRef.current;
            const el = itemRefs.current[idx];
            if (el) {
                scrollToElement(el);
                const container = scrollRef.current;
                if (container) {
                    const ro = new ResizeObserver(() => {
                        const target = itemRefs.current[idx];
                        if (target) scrollToElement(target);
                    });
                    Array.from(container.querySelectorAll('[data-index]')).forEach(child => {
                        if (parseInt(child.dataset.index, 10) <= idx) ro.observe(child);
                    });
                    newLessonRef.current = null;
                    return () => ro.disconnect();
                }
                newLessonRef.current = null;
            }
            hasRestoredScroll.current = true;
            wasAlreadyMounted.current = true;
            return;
        }
        if (!hasRestoredScroll.current) {
            const savedIndex = parseInt(localStorage.getItem('lessonsLastViewedIndex') || '-1', 10);
            if (savedIndex > 0 && itemRefs.current[savedIndex]) {
                scrollToElement(itemRefs.current[savedIndex]);
            }
            hasRestoredScroll.current = true;
            wasAlreadyMounted.current = true;
        }
    }, [feedItems, scrollToElement]);

    const getItemId = (item) => item.feed_item_type === 'widget' ? item.widget_id : item.post_id;

    document.title = 'Lessons';
    return (
        <><div className="standard-container">
            <div ref={scrollRef} className="channel-feed">
                {isLoading ? (
                    <p className="large-text faded-text">Loading posts...</p>
                ) : feedItems.length > 0 ? (
                    <div className="flex flex-col w-99">
                        {feedItems.map((item, idx) => {
                            if (!item) return null;
                            const itemId = getItemId(item);
                            const isWidget = item.feed_item_type === 'widget';

                            return (
                                <div
                                    key={itemId || idx}
                                    ref={el => { itemRefs.current[idx] = el; }}
                                    data-index={idx}
                                    data-item-id={itemId}
                                    data-item-type={item.feed_item_type}
                                >
                                    {isWidget ? (
                                        <WidgetCard widget={item} />
                                    ) : (
                                        <>
                                            {item.is_repost && (
                                                <RepostIndicator
                                                    reposter={{ feed_id: item.reposted_by, feed_name: item.reposted_by_name || 'Unknown' }}
                                                    repostedAt={item.reposted_at}
                                                />
                                            )}
                                            {item.parentPost && (
                                                <ContentWidget post={item.parentPost} showAsParent />
                                            )}
                                            <ContentWidget post={item} parent={item.parentPost || null} />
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
                ) : (
                    <p className="large-text faded-text">No lessons yet. Find subjects in the explore feed.</p>
                )}
            </div>
            <SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === "right"} onClose={closeDrawers}>
                <div className="channel-name-section">
                    <div className="channel-name">
                        <p className="large-text bold">Lessons</p>
                    </div>
                </div>
            </SwipeableAside>
        </div></>
    );
};

export default LessonsFeed;
