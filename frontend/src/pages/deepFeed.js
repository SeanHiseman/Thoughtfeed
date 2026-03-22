import api from '../api';
import { AuthContext } from '../components/authContext';
import ConfirmModal from '../components/modals/confirmModal';
import ContentWidget from '../components/content/contentWidget';
import { FaDumbbell, FaEdit, FaMinus, FaRegWindowClose, FaSave, FaTrash } from 'react-icons/fa';
import FeedItem from '../components/channels/feedItem';
import RepostIndicator from '../components/content/repostIndicator';
import SwipeableAside from '../components/swipeableAside';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useOutletContext, useLocation, useParams } from 'react-router-dom';
import { ValidateTextInput } from '../functions/validateTextInput';

const FETCH_LIMIT = 50;

//Handles combined feeds, as well as the following feed
const DeepFeed = () => {
    const { isAuthenticated } = useContext(AuthContext);
    const [contents, setContents] = useState([]);
    const { deep_feed_id: urlParam } = useParams();
    const location = useLocation();
    const deep_feed_id = location.pathname === '/lessons' ? 'lessons' : urlParam;
    const isLessons = deep_feed_id === 'lessons' ? true : false;
    const [deepFeed, setDeepFeed] = useState(() => {
        if (isLessons) {
            return { deep_feed_id: 'lessons', name: 'Lessons', owner_id: 'system', parent_id: null };
        }
        const stored = JSON.parse(localStorage.getItem("deepFeeds") || "[]");
        const match = stored.find(df => df.deep_feed_id === deep_feed_id);
        return match || { deep_feed_id, name: '', owner_id: null, parent_id: null };
    });
    const [errorMessage, setErrorMessage] = useState('');
    const [isEditingName, setIsEditingName] = useState(false);
    const [isNewNameValid, setIsNewNameValid] = useState(false);
    const [newName, setNewName] = useState('');
    const [refreshTrigger, setRefreshTrigger] = useState(0);
    const [practiceLoading, setPracticeLoading] = useState(false);
    const scrollRef = useRef(null);
    const lastFetchTimeRef = useRef(0);
    const filterChangeTimeRef = useRef(0);
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { rightClasses, updateFeeds, closeDrawers, mobileOpen } = useOutletContext();
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    
    const isMobile = () => window.matchMedia("(max-width:768px)").matches;
    
    const computedRightClasses = [
        rightClasses,
        isMobile() && mobileOpen === "right" ? "open" : ""
    ].filter(Boolean).join(" ");

    useEffect(() => {
        if (!deep_feed_id || isLessons) return;
        const fetchContents = async () => {
            try {
                const { data } = await api.get(`/deep_feed_contents/${deep_feed_id}`);
                const fetched = data?.contents || [];
                setContents(fetched);
                localStorage.setItem(`deepFeedContents_${deep_feed_id}`, JSON.stringify(fetched));
            } catch (error) {
                const cached = localStorage.getItem(`deepFeedContents_${deep_feed_id}`);
                if (cached) {
                    setContents(JSON.parse(cached));
                } else {
                    setErrorMessage(error.response?.data?.message || 'Failed to load contents.');
                    setContents([]);
                }
                setTimeout(() => setErrorMessage(''), 5000);
            }
        };
        fetchContents();
    }, [deep_feed_id]);

    const sortedContents = [...contents].sort((a, b) => {
        const nameA = a?.feed?.feed_name;
        const nameB = b?.feed?.feed_name;
        return nameA.localeCompare(nameB);
    });

    const cancelDelete = () => { setShowDeleteConfirm(false) };

    const confirmDelete = async () => {
        setShowDeleteConfirm(false);
        try {
            if (deepFeed?.name === 'Lessons') {
                setErrorMessage("Lessons cannot be deleted.");
                setTimeout(() => { setErrorMessage(''); }, 5000);
                return;
            }
            const response = await api.delete('/delete_deep_feed', { data: { deepFeedId: deep_feed_id } });
            if (response.data?.success) {
                setDeepFeed((prev) => {
                    const updated = { name: 'Lessons' };
                    for (const key in prev) {
                        if (key !== 'name') {
                            updated[key] = null;
                        }
                    }
                    return updated;
                });                    
                setErrorMessage('');
                const storedDeepFeeds = JSON.parse(localStorage.getItem("deepFeeds") || "[]");
                const updatedDeepFeeds = storedDeepFeeds.filter(df => df.deep_feed_id !== deep_feed_id);
                localStorage.setItem("deepFeeds", JSON.stringify(updatedDeepFeeds));
                updateFeeds();
                navigate('/explore');
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error deleting combined feed');
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    };

    const deleteClick = () => { setShowDeleteConfirm(true) };

    const changeDeepFeedName = async (event) => {
        event.preventDefault();
        if (isLessons) return;
        try {
            const response = await api.post('/change_deep_feed_name', {
                deepFeedId: deep_feed_id,
                newName
            });
            if (response?.status === 200) {
                setErrorMessage('');
                setIsEditingName(false);
                setNewName('');
                setDeepFeed((prev) => ({ ...prev, name: newName }));
                document.title = newName;
                const storedDeepFeeds = JSON.parse(localStorage.getItem("deepFeeds") || "[]");
                const updatedDeepFeeds = storedDeepFeeds.map(df =>
                    df.deep_feed_id === deep_feed_id ? { ...df, name: newName } : df
                );
                localStorage.setItem("deepFeeds", JSON.stringify(updatedDeepFeeds));
                updateFeeds();
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || "Error changing name");
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    };

    const generatePractice = async () => {
        setPracticeLoading(true);
        try {
            const res = await api.post('/generate_review_lesson', {});
            if (res.data?.success) {
                const cName = res.data.channel_name || 'Main';
                navigate(`/u/${res.data.feed_name}/${cName}/${res.data.post_id}`);
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.error || 'Failed to create practice session');
            setTimeout(() => setErrorMessage(''), 5000);
        } finally {
            setPracticeLoading(false);
        }
    };

    const getPosts = async ({ pageParam = 0 }) => {
        try {
            let followedFeedIds;
            let normalisedDeepFeedId = deep_feed_id;
            if (deep_feed_id !== 'lessons' && !deep_feed_id.startsWith('deep_')) {
                normalisedDeepFeedId = `deep_${deep_feed_id}`;
            }
            if (deep_feed_id === 'lessons') {
                const followedFeeds = JSON.parse(localStorage.getItem("followedFeeds") || "[]");
                followedFeedIds = followedFeeds.map(f => f.feed_id);
            } else {
                followedFeedIds = [];
            }
            const recentUpvotes = JSON.parse(localStorage.getItem("recentUpvotes") || "[]");
            const response = await api.post('/deep_feed_posts', {
                deepFeedId: normalisedDeepFeedId,
                followedFeedIds: followedFeedIds,
                limit: FETCH_LIMIT,
                offset: pageParam,
                recentUpvotes
            });
            if (pageParam === 0 && response.data?.deepFeed) {
                setDeepFeed(response.data?.deepFeed);
                document.title = response.data?.deepFeed?.name;
            } else if (deep_feed_id === 'lessons') {
                setDeepFeed({
                    deep_feed_id: 'lessons',
                    name: 'Lessons',
                    owner_id: 'system',
                    parent_id: null,
                });
                document.title = 'Lessons';
            }
            const posts = Array.isArray(response.data?.posts) ? response.data.posts : [];
            const message = response.data?.message;
            if (pageParam === 0 && message) {
                setErrorMessage(message);
            }
            if (isLessons && pageParam === 0) {
                localStorage.setItem('lessonsFeedPosts', JSON.stringify(posts));
                localStorage.setItem('lessonsLastViewedIndex', '-1');
            }
            return posts;
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error fetching posts');
            setTimeout(() => { setErrorMessage(''); }, 5000);
            return [];
        }
    };

    const { data, error, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading, status } = useInfiniteQuery({
        queryKey: ['deepFeedPosts', deep_feed_id],
        queryFn: getPosts,
        getNextPageParam: (lastPage, allPages) => {
            if (!Array.isArray(lastPage)) {
                return undefined;
            }
            //Only stop when 0 posts
            if (lastPage.length === 0) {
                return undefined;
            }
            const nextOffset = allPages.length * FETCH_LIMIT;
            return nextOffset;
        },
        refetchOnWindowFocus: false, //Don't refetch when clicking back to window
        refetchOnReconnect: false, //Don't refetch on network reconnect
        initialData: () => {
            if (!isLessons) return undefined;
            try {
                const cached = JSON.parse(localStorage.getItem('lessonsFeedPosts') || 'null');
                if (cached?.length) return { pages: [cached], pageParams: [0] };
            } catch {}
            return undefined;
        },
    });

    const removeFeed = async (feedId) => {
        try {
            const response = await api.post('/remove_from_deep_feed', {
                deepFeedId: deep_feed_id,
                feedId
            });
            if (response.data?.success) {
                const updated = contents.filter(item => item?.feed?.feed_id !== feedId);
                setContents(updated);
                localStorage.setItem(
                    `deepFeedContents_${deep_feed_id}`,
                    JSON.stringify(updated)
                );
                const storedDeepFeeds = JSON.parse(localStorage.getItem("deepFeeds") || "[]");
                const updatedDeepFeeds = storedDeepFeeds.map(df => {
                    if (df.deep_feed_id === deep_feed_id) {
                        return {
                            ...df,
                            feeds: updated
                        };
                    }
                    return df;
                });
                localStorage.setItem("deepFeeds", JSON.stringify(updatedDeepFeeds));
                window.dispatchEvent(new CustomEvent('deepFeedUpdated', {
                    detail: { deepFeedId: deep_feed_id }
                }));
            } else {
                setErrorMessage('Failed to remove feed');
                setTimeout(() => setErrorMessage(''), 5000);
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error removing feed');
            setTimeout(() => setErrorMessage(''), 5000);
        }
    };

    useEffect(() => {
        const handleUpdate = async (event) => {
            if (event.detail.deepFeedId === deep_feed_id) {
                try {
                    const { data } = await api.get(`/deep_feed_contents/${deep_feed_id}`);
                    const fetched = data?.contents || [];
                    setContents(fetched);
                    localStorage.setItem(`deepFeedContents_${deep_feed_id}`, JSON.stringify(fetched));
                    queryClient.invalidateQueries(['deepFeedPosts', deep_feed_id]);
                } catch (error) {
                    const cached = localStorage.getItem(`deepFeedContents_${deep_feed_id}`);
                    if (cached) {
                        setContents(JSON.parse(cached));
                    }
                }
            }
        };
        window.addEventListener('deepFeedUpdated', handleUpdate);
        return () => window.removeEventListener('deepFeedUpdated', handleUpdate);
    }, [deep_feed_id, queryClient]);


    const visiblePosts = data?.pages?.flat() ?? [];

    // Track last-viewed lesson index via IntersectionObserver
    const itemRefs = useRef([]);
    const observerRef = useRef(null);
    const newLessonRef = useRef(null);

    useEffect(() => {
        if (!isLessons || !scrollRef.current) return;
        observerRef.current = new IntersectionObserver((entries) => {
            let maxIndex = parseInt(localStorage.getItem('lessonsLastViewedIndex') || '-1', 10);
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    const idx = parseInt(entry.target.dataset.index, 10);
                    if (!isNaN(idx) && idx > maxIndex) maxIndex = idx;
                }
            });
            localStorage.setItem('lessonsLastViewedIndex', String(maxIndex));
        }, { root: scrollRef.current, threshold: 0.1 });
        return () => observerRef.current?.disconnect();
    }, [isLessons]);

    // Observe each post item
    useEffect(() => {
        if (!isLessons || !observerRef.current) return;
        const observer = observerRef.current;
        itemRefs.current.forEach(el => { if (el) observer.observe(el); });
        return () => observer.disconnect();
    }, [isLessons, visiblePosts.length]);

    // Handle navigation from lesson creation — reload from updated localStorage cache
    useEffect(() => {
        if (!isLessons || location.state?.newLessonIndex === undefined) return;
        const insertIndex = location.state.newLessonIndex;
        queryClient.setQueryData(['deepFeedPosts', 'lessons'], () => {
            const cached = JSON.parse(localStorage.getItem('lessonsFeedPosts') || '[]');
            return { pages: [cached], pageParams: [0] };
        });
        localStorage.setItem('lessonsLastViewedIndex', String(insertIndex));
        newLessonRef.current = insertIndex;
        // Clear location state so this doesn't re-trigger
        window.history.replaceState({}, '');
    }, [isLessons, location.state, queryClient]);

    // Scroll to newly inserted lesson after render
    useEffect(() => {
        if (newLessonRef.current !== null && itemRefs.current[newLessonRef.current]) {
            itemRefs.current[newLessonRef.current].scrollIntoView({ behavior: 'smooth', block: 'start' });
            newLessonRef.current = null;
        }
    }, [visiblePosts]);

    // Restore scroll position on mount from cached index
    const hasRestoredScroll = useRef(false);
    useEffect(() => {
        if (!isLessons || hasRestoredScroll.current || !visiblePosts.length) return;
        const savedIndex = parseInt(localStorage.getItem('lessonsLastViewedIndex') || '-1', 10);
        if (savedIndex > 0 && itemRefs.current[savedIndex]) {
            itemRefs.current[savedIndex].scrollIntoView({ block: 'start' });
            hasRestoredScroll.current = true;
        }
    }, [isLessons, visiblePosts]);

    const handleScroll = useCallback(() => {
        const element = scrollRef.current;
        if (!element || isFetchingNextPage || !hasNextPage) {
            return;
        }
        const now = Date.now();
        // Prevent fetching too frequently (debounce)
        if (now - lastFetchTimeRef.current < 500) return;
        // Don't fetch right after filter change (prevents spam when page height changes)
        if (now - filterChangeTimeRef.current < 1000) return;
        const totalHeight = element.scrollHeight;
        const scrolledDistance = element.scrollTop;
        const visibleHeight = element.clientHeight;
        const distanceRemaining = totalHeight - scrolledDistance - visibleHeight;
        const threshold = window.innerHeight * 1.5;
        if (distanceRemaining <= threshold) {
            lastFetchTimeRef.current = now;
            fetchNextPage();
        }
    }, [fetchNextPage, isFetchingNextPage, hasNextPage]);

    useEffect(() => {
        const element = scrollRef.current;
        if (!element) return;
        const scrollHandler = () => {
            handleScroll();
        };
        element.addEventListener('scroll', scrollHandler);
        return () => element.removeEventListener('scroll', scrollHandler);
    }, [handleScroll]);

    //Refresh posts upon algorithm change
    useEffect(() => {
        if (refreshTrigger === 0) return;  //Skip initial mount
        queryClient.invalidateQueries(['deepFeedPosts', deep_feed_id]);
    }, [refreshTrigger, queryClient, deep_feed_id]);

    document.title = deepFeed?.name || 'Combined feed';
    return (
        <><div className="standard-container">
            <div ref={scrollRef} className="channel-feed">
                {isLoading ? (
                    <p className="large-text faded-text">Loading posts...</p>
                ) : visiblePosts.length > 0 ? (
                    <div className="flex flex-col w-99">
                        {visiblePosts.map((post, idx) => {
                            return post ? (
                                <div key={post?.post_id || Math.random()} ref={el => { if (isLessons) itemRefs.current[idx] = el; }} data-index={idx}>
                                    {post?.is_repost && (
                                        <RepostIndicator
                                            reposter={{ feed_id: post?.reposted_by, feed_name: post?.reposted_by_name || 'Unknown' }}
                                            repostedAt={post?.reposted_at}
                                        />
                                    )}
                                    {/* Display parent post above reply if this post is a reply */}
                                    {post?.parentPost && (
                                        <ContentWidget post={post?.parentPost} showAsParent />
                                    )}
                                    <ContentWidget post={post} parent={post?.parentPost || null} />
                                </div>
                            ) : null;
                        })}
                        {isFetchingNextPage && (
                            <div className="flex justify-center py-4">
                                <p className="large-text faded-text">Loading more posts...</p>
                            </div>
                        )}
                    </div>
                ) : (
                    <p className="large-text faded-text">No posts yet</p>
                )}
            </div>
            <SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === "right"} onClose={closeDrawers}>
                <div className="channel-name-section">
                    {isEditingName ? (
                        <div className="change-name">
                            <textarea
                                className="change-name-area"
                                onChange={(e) => {
                                    const input = e.target.value;
                                    setNewName(input);
                                    if (input) {
                                        if (input.trim().toLowerCase() === 'lessons') {
                                            setErrorMessage("Cannot be named 'Lessons'");
                                        } else {
                                            const result = ValidateTextInput(input, 1, 30);
                                            if (result.valid) {
                                                setErrorMessage("");
                                                setIsNewNameValid(true);
                                            } else {
                                                setErrorMessage(result.error);
                                                setIsNewNameValid(true);
                                            }
                                        }
                                    } else {
                                        setErrorMessage("");
                                        setIsNewNameValid(true);
                                    }
                                } }
                                placeholder="New name"
                                value={newName} />
                            <div className="cancel-save">
                                <button className="small-icon" onClick={() => { setIsEditingName(false); setNewName(""); setErrorMessage(""); } } title="Cancel">
                                    <FaRegWindowClose />
                                </button>
                                <button className={!isNewNameValid ? "small-icon disabled" : "small-icon"} onClick={changeDeepFeedName} title="Save">
                                    <FaSave />
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="channel-name">
                            <p className="large-text bold">{deepFeed?.name}</p>
                            <div className="button-group">
                                {deepFeed?.name !== "Lessons" && (
                                    <>
                                        <button
                                            className="small-icon"
                                            onClick={() => {
                                                setIsEditingName(true);
                                                setNewName(deepFeed?.name);
                                            } }
                                            title="Edit name"
                                        >
                                            <FaEdit />
                                        </button>
                                        <button className="small-icon" onClick={deleteClick} title="Delete Combined Feed">
                                            <FaTrash />
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                    <div className="small-text faded-text">{errorMessage}</div>
                    {isLessons && isAuthenticated && (
                        <button className="small-icon" onClick={generatePractice} disabled={practiceLoading} title="Practice weak areas across all topics">
                            <FaDumbbell /><p className="icon-text">{practiceLoading ? 'Building...' : 'Practice'}</p>
                        </button>
                    )}
                    {sortedContents.length > 0 && (
                        <ul className="feed-list">
                            {sortedContents.map(item => {
                                return (
                                    <li key={item?.feed?.feed_id} style={{ display: 'flex', alignItems: 'center' }}>
                                        <button className="small-icon" onClick={() => removeFeed(item?.feed?.feed_id)} title="Remove from combined feed">
                                            <FaMinus />
                                        </button>
                                        <FeedItem id={item?.feed?.feed_id.toString()} feed={item?.feed} isChat={false} parentDeepFeedId={deep_feed_id} />
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            </SwipeableAside>
        </div>
        <ConfirmModal isOpen={showDeleteConfirm} onConfirm={confirmDelete} onCancel={cancelDelete} title={`Delete ${deepFeed?.name}`} message={`Are you sure you want to delete ${deepFeed?.name}?`} /></>
    );
}

export default DeepFeed;