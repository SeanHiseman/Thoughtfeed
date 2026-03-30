import api from '../api';
import { AuthContext } from '../components/authContext';
import ContentWidget from '../components/content/contentWidget';
import { FaDumbbell } from 'react-icons/fa';
import RepostIndicator from '../components/content/repostIndicator';
import SwipeableAside from '../components/swipeableAside';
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
    const [errorMessage, setErrorMessage] = useState('');
    const [practiceLoading, setPracticeLoading] = useState(false);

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

    const fetchLessons = async () => {
        if (isCacheValid()) {
            const cached = JSON.parse(localStorage.getItem('lessonsFeedPosts') || '[]');
            if (cached.length) return cached;
        }
        const response = await api.get('/knowledge/lessons_queue');
        const posts = Array.isArray(response.data?.posts) ? response.data.posts : [];
        if (posts.length) {
            localStorage.setItem('lessonsFeedPosts', JSON.stringify(posts));
            localStorage.setItem('lessonsFeedMeta', JSON.stringify({ generated_at: response.data?.generated_at || Date.now() }));
        }
        return posts;
    };

    const { data: posts = [], isLoading } = useQuery({
        queryKey: ['lessonsFeed'],
        queryFn: fetchLessons,
        enabled: isAuthenticated,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        initialData: () => {
            try {
                const cached = JSON.parse(localStorage.getItem('lessonsFeedPosts') || 'null');
                if (cached?.length && isCacheValid()) return cached;
            } catch {}
            return undefined;
        },
    });

    // Scroll tracking and dismiss logic
    const itemRefs = useRef([]);
    const newLessonRef = useRef(null);
    const viewedPostsRef = useRef(new Set());
    const interactedPostsRef = useRef(new Set());
    const dismissQueueRef = useRef([]);
    const bottomSentinelRefs = useRef([]);

    // Listen for lesson interactions (upvote, part complete, etc.)
    useEffect(() => {
        const handleInteraction = (e) => {
            const { post_id } = e.detail || {};
            if (post_id) interactedPostsRef.current.add(post_id);
        };
        window.addEventListener('lessonInteraction', handleInteraction);
        return () => window.removeEventListener('lessonInteraction', handleInteraction);
    }, []);

    // Batch sync dismissed lessons on unmount or page close
    useEffect(() => {
        const syncDismissed = () => {
            const queue = dismissQueueRef.current;
            if (!queue.length) return;
            const blob = new Blob([JSON.stringify({ postIds: queue })], { type: 'application/json' });
            navigator.sendBeacon('/api/knowledge/dismiss_lessons', blob);
            dismissQueueRef.current = [];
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
                const postId = entry.target.dataset.postId;
                if (entry.isIntersecting) {
                    if (!isNaN(idx) && idx > maxIndex) maxIndex = idx;
                    if (postId) viewedPostsRef.current.add(postId);
                } else if (entry.boundingClientRect.top < 0 && postId) {
                    if (viewedPostsRef.current.has(postId) && !interactedPostsRef.current.has(postId)) {
                        dismissQueueRef.current.push(postId);
                        viewedPostsRef.current.delete(postId);
                        try {
                            const cached = JSON.parse(localStorage.getItem('lessonsFeedPosts') || '[]');
                            const updated = cached.filter(p => p.post_id !== postId);
                            localStorage.setItem('lessonsFeedPosts', JSON.stringify(updated));
                        } catch {}
                    }
                }
            });
            localStorage.setItem('lessonsLastViewedIndex', String(maxIndex));
        }, { root: scrollRef.current, threshold: 0.1 });
        return () => observerRef.current?.disconnect();
    }, []);

    // Observe each post item
    useEffect(() => {
        if (!observerRef.current) return;
        const observer = observerRef.current;
        itemRefs.current.forEach(el => { if (el) observer.observe(el); });
        return () => observer.disconnect();
    }, [posts.length]);

    // IntersectionObserver for "fully viewed" detection (bottom of post reached)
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

    // Observe bottom sentinels for fully-viewed tracking
    useEffect(() => {
        if (!fullyViewedObserverRef.current) return;
        const observer = fullyViewedObserverRef.current;
        bottomSentinelRefs.current.forEach(el => { if (el) observer.observe(el); });
        return () => observer.disconnect();
    }, [posts.length]);

    const wasAlreadyMounted = useRef(false);
    const hasRestoredScroll = useRef(false);

    // Handle navigation from lesson creation
    useEffect(() => {
        if (location.state?.newLessonIndex === undefined) return;
        const insertIndex = location.state.newLessonIndex;
        // Bump lessonsLastViewedIndex to account for shifted indices
        const lastViewed = parseInt(localStorage.getItem('lessonsLastViewedIndex') || '-1', 10);
        if (lastViewed >= insertIndex) {
            localStorage.setItem('lessonsLastViewedIndex', String(lastViewed + 1));
        }
        queryClient.setQueryData(['lessonsFeed'], () => {
            return JSON.parse(localStorage.getItem('lessonsFeedPosts') || '[]');
        });
        newLessonRef.current = insertIndex;
        window.history.replaceState({}, '');
    }, [location.state, queryClient]);

    // Scroll an element's top to the top of the scroll container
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
        if (!posts.length) return;
        if (newLessonRef.current !== null) {
            const idx = newLessonRef.current;
            const el = itemRefs.current[idx];
            if (el) {
                scrollToElement(el);
                // Re-correct scroll as lazy-loaded content above the target resizes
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
    }, [posts, scrollToElement]);

    const generatePractice = async () => {
        setPracticeLoading(true);
        try {
            const res = await api.post('/generate_review_lesson', {});
            if (res.data?.success) {
                const cName = res.data.channel_name || 'Main';
                window.location.href = `/u/${res.data.feed_name}/${cName}/${res.data.post_id}`;
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.error || 'Failed to create practice session');
            setTimeout(() => setErrorMessage(''), 5000);
        } finally {
            setPracticeLoading(false);
        }
    };

    document.title = 'Lessons';
    return (
        <><div className="standard-container">
            <div ref={scrollRef} className="channel-feed">
                {isLoading ? (
                    <p className="large-text faded-text">Loading posts...</p>
                ) : posts.length > 0 ? (
                    <div className="flex flex-col w-99">
                        {posts.map((post, idx) => {
                            return post ? (
                                <div key={post?.post_id || Math.random()} ref={el => { itemRefs.current[idx] = el; }} data-index={idx} data-post-id={post?.post_id}>
                                    {post?.is_repost && (
                                        <RepostIndicator
                                            reposter={{ feed_id: post?.reposted_by, feed_name: post?.reposted_by_name || 'Unknown' }}
                                            repostedAt={post?.reposted_at}
                                        />
                                    )}
                                    {post?.parentPost && (
                                        <ContentWidget post={post?.parentPost} showAsParent />
                                    )}
                                    <ContentWidget post={post} parent={post?.parentPost || null} />
                                    <div ref={el => { bottomSentinelRefs.current[idx] = el; }} data-index={idx} aria-hidden="true" style={{ height: 1, marginTop: -1 }} />
                                </div>
                            ) : null;
                        })}
                    </div>
                ) : (
                    <p className="large-text faded-text">No lessons yet. Follow some subjects to get started.</p>
                )}
            </div>
            <SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === "right"} onClose={closeDrawers}>
                <div className="channel-name-section">
                    <div className="channel-name">
                        <p className="large-text bold">Lessons</p>
                    </div>
                    <div className="small-text faded-text">{errorMessage}</div>
                    {isAuthenticated && (
                        <button className="small-icon" onClick={generatePractice} disabled={practiceLoading} title="Practice weak areas across all topics">
                            <FaDumbbell /><p className="icon-text">{practiceLoading ? 'Building...' : 'Practice'}</p>
                        </button>
                    )}
                </div>
            </SwipeableAside>
        </div></>
    );
};

export default LessonsFeed;
