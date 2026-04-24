import api from '../api';
import { AuthContext } from '../components/authContext';
import '../css/feed.css';
import '../css/knowledgeGraph.css';
import ConfirmModal from '../components/modals/confirmModal';
import ContentWidget from '../components/content/contentWidget';
import WidgetCard from '../components/widgets/widgetCard';
import { FaEdit, FaGlobe, FaLock, FaMinus, FaRegWindowClose, FaSave, FaSitemap, FaTrash, FaUsers } from 'react-icons/fa';
import FeedItem from '../components/channels/feedItem';
import { FormatNumber } from '../functions/formatNumber';
import GraphViewer from './knowledgeGraph/graphViewer';
import { Link } from 'react-router-dom';
import RepostIndicator from '../components/content/repostIndicator';
import SwipeableAside from '../components/swipeableAside';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ValidateTextInput } from '../functions/validateTextInput';

const FETCH_LIMIT = 50;

const SubjectCard = ({ item, idx, isOwner, onRemove }) => {
    const feed = item?.feed;
    if (!feed) return null;
    const pct = item.completion_pct;
    return (
        <div className="subject-path-card">
            <div className="subject-path-index">{idx + 1}</div>
            <Link className="subject-path-link" to={`/s/${feed.feed_name}/Main`}>
                <img
                    alt={feed.feed_name}
                    className="small-feed-photo"
                    onError={(e) => { e.currentTarget.src = '/media/site_images/blank-profile.png'; }}
                    src={feed.feed_photo}
                />
                <div className="subject-path-info">
                    <p className="small-text bold">{feed.feed_name}</p>
                    {pct !== null && pct !== undefined && (
                        <>
                            <div className="subject-path-bar-bg">
                                <div className="subject-path-bar-fill" style={{ width: `${pct}%` }} />
                            </div>
                            <p className="tiny-text faded-text">{pct}% complete</p>
                        </>
                    )}
                </div>
            </Link>
            {isOwner && (
                <button className="small-icon" onClick={() => onRemove(feed.feed_id)} title="Remove">
                    <FaMinus />
                </button>
            )}
        </div>
    );
};

const DeepFeed = () => {
    const [contents, setContents] = useState([]);
    const { deep_feed_id } = useParams();
    const [deepFeed, setDeepFeed] = useState(() => {
        const stored = JSON.parse(localStorage.getItem('deepFeeds') || '[]');
        return stored.find(df => df.deep_feed_id === deep_feed_id) || { deep_feed_id, name: '', owner_id: null };
    });
    const [description, setDescription] = useState('');
    const [editDescription, setEditDescription] = useState('');
    const [errorMessage, setErrorMessage] = useState('');
    const [isPrivate, setIsPrivate] = useState(false);
    const [isEditingDescription, setIsEditingDescription] = useState(false);
    const [isEditingName, setIsEditingName] = useState(false);
    const [isFollowing, setIsFollowing] = useState(false);
    const [isNewNameValid, setIsNewNameValid] = useState(false);
    const [newName, setNewName] = useState('');
    const [items, setItems] = useState([]);
    const [graphGenerating, setGraphGenerating] = useState(false);
    const [knowledgeGraph, setKnowledgeGraph] = useState(null);
    const [refreshTrigger, setRefreshTrigger] = useState(0);
    const [showKnowledgeGraph, setShowKnowledgeGraph] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const endSentinelRef = useRef(null);
    const parentMapRef = useRef(new Map());
    const scrollRef = useRef(null);
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { rightClasses, updateFeeds, closeDrawers, mobileOpen } = useOutletContext();
    const { isAuthenticated, viewer } = useContext(AuthContext);

    const isSubjectPath = deepFeed?.feed_type === 'subjects';
    const isOwner = deepFeed?.owner_id === viewer?.feed_id;
    const isMobile = () => window.matchMedia('(max-width:768px)').matches;
    const computedRightClasses = [rightClasses, isMobile() && mobileOpen === 'right' ? 'open' : ''].filter(Boolean).join(' ');

    // Fetch contents (and deep feed metadata for subject paths)
    useEffect(() => {
        if (!deep_feed_id) return;
        const fetchContents = async () => {
            try {
                const { data } = await api.get(`/deep_feed_contents/${deep_feed_id}`);
                const fetched = data?.contents || [];
                setContents(fetched);
                localStorage.setItem(`deepFeedContents_${deep_feed_id}`, JSON.stringify(fetched));
                if (data?.deepFeed) {
                    setDeepFeed(prev => ({ ...prev, ...data.deepFeed }));
                    setDescription(data.deepFeed.description || '');
                    setIsFollowing(data.deepFeed.is_following || false);
                }
            } catch (error) {
                if (error.response?.status === 403) {
                    setIsPrivate(true);
                    return;
                }
                const cached = localStorage.getItem(`deepFeedContents_${deep_feed_id}`);
                if (cached) setContents(JSON.parse(cached));
                else setErrorMessage(error.response?.data?.message || 'Failed to load contents.');
                setTimeout(() => setErrorMessage(''), 5000);
            }
        };
        fetchContents();
    }, [deep_feed_id]);

    useEffect(() => {
        if (!deep_feed_id || !isSubjectPath || isPrivate) return;
        let cancelled = false;
        const init = async () => {
            try {
                const needsRegen = localStorage.getItem(`deepFeedNeedsRegen_${deep_feed_id}`);
                if (needsRegen) {
                    localStorage.removeItem(`deepFeedNeedsRegen_${deep_feed_id}`);
                    await runGraphGeneration(cancelled);
                    return;
                }
                const { data } = await api.get(`/knowledge/deep_feed/${deep_feed_id}`);
                if (cancelled) return;
                if (data?.success && data.graph) {
                    setKnowledgeGraph({ ...data.graph });
                } else {
                    await runGraphGeneration(cancelled);
                }
            } catch {}
        };
        init();
        return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deep_feed_id, isSubjectPath]);

    const runGraphGeneration = async (cancelled = false) => {
        setGraphGenerating(true);
        try {
            const res = await api.post('/knowledge/deep_feed/create', { deepFeedId: deep_feed_id });
            if (cancelled) return;
            if (res.data?.success && res.data.graph_id) {
                const graphRes = await api.get(`/knowledge/${res.data.graph_id}`);
                if (!cancelled && graphRes.data?.success && graphRes.data.graph) {
                    setKnowledgeGraph({ ...graphRes.data.graph, progress: graphRes.data.progress || {} });
                    setShowKnowledgeGraph(true);
                }
            }
        } catch (error) {
            if (!cancelled) {
                setErrorMessage(error.response?.data?.error || 'Failed to create knowledge graph');
                setTimeout(() => setErrorMessage(''), 5000);
            }
        } finally {
            if (!cancelled) setGraphGenerating(false);
        }
    };

    const generateCombinedGraph = () => runGraphGeneration();

    const graphProgress = knowledgeGraph?.progress || {};
    const setGraphProgress = (updater) => {
        setKnowledgeGraph(prev => {
            if (!prev) return prev;
            const newProgress = typeof updater === 'function' ? updater(prev.progress || {}) : updater;
            return { ...prev, progress: newProgress };
        });
    };

    const cancelDelete = () => setShowDeleteConfirm(false);

    const confirmDelete = async () => {
        setShowDeleteConfirm(false);
        try {
            const response = await api.delete('/delete_deep_feed', { data: { deepFeedId: deep_feed_id } });
            if (response.data?.success) {
                const storedDeepFeeds = JSON.parse(localStorage.getItem('deepFeeds') || '[]');
                localStorage.setItem('deepFeeds', JSON.stringify(storedDeepFeeds.filter(df => df.deep_feed_id !== deep_feed_id)));
                updateFeeds();
                navigate('/explore');
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error deleting combined feed');
            setTimeout(() => setErrorMessage(''), 5000);
        }
    };

    const updateDeepFeed = async (updates) => {
        try {
            await api.put(`/deep_feed/${deep_feed_id}`, updates);
            setDeepFeed(prev => ({ ...prev, ...updates }));
            // Sync localStorage
            const storedDeepFeeds = JSON.parse(localStorage.getItem('deepFeeds') || '[]');
            localStorage.setItem('deepFeeds', JSON.stringify(
                storedDeepFeeds.map(df => df.deep_feed_id === deep_feed_id ? { ...df, ...updates } : df)
            ));
            updateFeeds();
            return true;
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error updating');
            setTimeout(() => setErrorMessage(''), 5000);
            return false;
        }
    };

    const changeDeepFeedName = async (event) => {
        event.preventDefault();
        if (!await updateDeepFeed({ name: newName })) return;
        setIsEditingName(false);
        setNewName('');
        document.title = newName;
    };

    const saveDescription = async () => {
        if (!await updateDeepFeed({ description: editDescription })) return;
        setDescription(editDescription);
        setIsEditingDescription(false);
    };

    const togglePublish = async () => {
        await updateDeepFeed({ is_public: !deepFeed?.is_public });
    };

    const followPath = async () => {
        try {
            await api.post(`/deep_feed/${deep_feed_id}/follow`);
            setIsFollowing(true);
            setDeepFeed(prev => ({ ...prev, follower_count: (prev.follower_count || 0) + 1 }));
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error following');
            setTimeout(() => setErrorMessage(''), 5000);
        }
    };

    const unfollowPath = async () => {
        try {
            await api.delete(`/deep_feed/${deep_feed_id}/follow`);
            setIsFollowing(false);
            setDeepFeed(prev => ({ ...prev, follower_count: Math.max(0, (prev.follower_count || 1) - 1) }));
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error unfollowing');
            setTimeout(() => setErrorMessage(''), 5000);
        }
    };

    const removeFeed = async (feedId) => {
        try {
            const response = await api.post('/remove_from_deep_feed', { deepFeedId: deep_feed_id, feedId });
            if (response.data?.success) {
                const updated = contents.filter(item => item?.feed?.feed_id !== feedId);
                setContents(updated);
                localStorage.setItem(`deepFeedContents_${deep_feed_id}`, JSON.stringify(updated));
                window.dispatchEvent(new CustomEvent('deepFeedUpdated', { detail: { deepFeedId: deep_feed_id } }));
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error removing feed');
            setTimeout(() => setErrorMessage(''), 5000);
        }
    };


    useEffect(() => {
        const handleUpdate = async (event) => {
            if (event.detail.deepFeedId !== deep_feed_id) return;
            try {
                const { data } = await api.get(`/deep_feed_contents/${deep_feed_id}`);
                const fetched = data?.contents || [];
                setContents(fetched);
                localStorage.setItem(`deepFeedContents_${deep_feed_id}`, JSON.stringify(fetched));
                queryClient.invalidateQueries(['deepFeedPosts', deep_feed_id]);
            } catch (error) {
                const cached = localStorage.getItem(`deepFeedContents_${deep_feed_id}`);
                if (cached) setContents(JSON.parse(cached));
            }
            if (isSubjectPath && localStorage.getItem(`deepFeedNeedsRegen_${deep_feed_id}`)) {
                localStorage.removeItem(`deepFeedNeedsRegen_${deep_feed_id}`);
                setKnowledgeGraph(null);
                setShowKnowledgeGraph(false);
                runGraphGeneration();
            }
        };
        window.addEventListener('deepFeedUpdated', handleUpdate);
        return () => window.removeEventListener('deepFeedUpdated', handleUpdate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deep_feed_id, isSubjectPath, queryClient]);

    // ── Subject path post fetching (mirrors lessonsFeed) ─────
    const fetchOffsetRef = useRef(0);
    const [noMoreQueue, setNoMoreQueue] = useState(false);
    const [fetchingMore, setFetchingMore] = useState(false);
    const fetchMoreTriggeredRef = useRef(false);

    const fetchLessons = async () => {
        const response = await api.get('/knowledge/lessons_queue', { params: { deepFeedId: deep_feed_id } });
        const serverItems = Array.isArray(response.data?.feed_items) ? response.data.feed_items : [];
        fetchOffsetRef.current = serverItems.filter(i => i.feed_item_type === 'lesson').length;
        if (!response.data?.has_more) setNoMoreQueue(true);
        return serverItems;
    };

    const fetchUserFeedPosts = async ({ pageParam = 0 }) => {
        try {
            let normalisedId = deep_feed_id;
            if (!deep_feed_id.startsWith('deep_')) normalisedId = `deep_${deep_feed_id}`;
            const recentUpvotes = JSON.parse(localStorage.getItem('recentUpvotes') || '[]');
            const response = await api.post('/deep_feed_posts', {
                deepFeedId: normalisedId,
                followedFeedIds: [],
                limit: FETCH_LIMIT,
                offset: pageParam,
                recentUpvotes
            });
            if (pageParam === 0 && response.data?.deepFeed) {
                setDeepFeed(response.data.deepFeed);
                document.title = response.data.deepFeed.name;
            }
            return Array.isArray(response.data?.posts) ? response.data.posts : [];
        } catch {
            return [];
        }
    };

    const { data: lessonData, isLoading: lessonsLoading } = useQuery({
        queryKey: ['deepFeedLessons', deep_feed_id],
        queryFn: fetchLessons,
        enabled: isSubjectPath && !!deep_feed_id && !isPrivate,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        staleTime: 0,
    });

    const { data: postData, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading: postsLoading } = useInfiniteQuery({
        queryKey: ['deepFeedPosts', deep_feed_id],
        queryFn: fetchUserFeedPosts,
        enabled: !isSubjectPath && !!deep_feed_id && !isPrivate,
        getNextPageParam: (lastPage, allPages) => {
            if (!Array.isArray(lastPage) || lastPage.length === 0) return undefined;
            return allPages.length * FETCH_LIMIT;
        },
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
    });

    const isLoading = isSubjectPath ? lessonsLoading : postsLoading;

    // Sync items — from lesson queue or post pages
    useEffect(() => {
        if (isSubjectPath && lessonData) setItems(lessonData);
    }, [isSubjectPath, lessonData]);

    useEffect(() => {
        if (!isSubjectPath && postData) setItems(postData.pages.flat());
    }, [isSubjectPath, postData]);

    // Fetch more from lesson queue when end sentinel is reached
    const fetchMoreFromQueue = useCallback(async () => {
        if (fetchingMore || noMoreQueue || fetchMoreTriggeredRef.current) return;
        fetchMoreTriggeredRef.current = true;
        setFetchingMore(true);
        try {
            const res = await api.get('/knowledge/lessons_queue', {
                params: { deepFeedId: deep_feed_id, offset: fetchOffsetRef.current }
            });
            const newItems = Array.isArray(res.data?.feed_items) ? res.data.feed_items : [];
            const newLessons = newItems.filter(i => i.feed_item_type === 'lesson');
            if (newLessons.length > 0) {
                fetchOffsetRef.current += newLessons.length;
                setItems(prev => [...prev, ...newItems]);
            }
            if (!res.data?.has_more || newLessons.length === 0) setNoMoreQueue(true);
        } catch {}
        finally {
            setFetchingMore(false);
            fetchMoreTriggeredRef.current = false;
        }
    }, [deep_feed_id, fetchingMore, noMoreQueue]);

    const handleEndReached = useCallback(() => {
        if (isSubjectPath) {
            if (!noMoreQueue) fetchMoreFromQueue();
        } else {
            if (hasNextPage && !isFetchingNextPage) fetchNextPage();
        }
    }, [isSubjectPath, noMoreQueue, fetchMoreFromQueue, hasNextPage, isFetchingNextPage, fetchNextPage]);

    // IntersectionObserver on end sentinel
    useEffect(() => {
        if (!endSentinelRef.current) return;
        const margin = Math.max(window.innerHeight, 800);
        const observer = new IntersectionObserver(
            ([entry]) => { if (entry.isIntersecting) handleEndReached(); },
            { rootMargin: `0px 0px ${margin}px 0px`, threshold: 0 }
        );
        observer.observe(endSentinelRef.current);
        return () => observer.disconnect();
    }, [handleEndReached, items.length]);

    const handleNextLesson = useCallback(async (lesson, currentPostId) => {
        if (!lesson?.post_id) return;
        if (items.some(i => String(i.post_id) === String(lesson.post_id))) return;
        const postRes = await api.get(`/knowledge/lesson_post/${lesson.post_id}`).catch(() => null);
        const feedItem = postRes?.data?.post
            ? { ...postRes.data.post, feed_item_type: 'lesson' }
            : { feed_item_type: 'lesson', is_lesson: true, post_id: lesson.post_id, title: lesson.title || '' };
        parentMapRef.current.set(lesson.post_id, currentPostId);
        setItems(prev => {
            const idx = prev.findIndex(i => i.post_id === currentPostId);
            const updated = [...prev];
            updated.splice(idx === -1 ? prev.length : idx + 1, 0, feedItem);
            return updated;
        });
    }, [items]);

    const handlePrevLesson = useCallback(async (lesson, currentPostId) => {
        if (!lesson?.post_id) return;
        if (items.some(i => String(i.post_id) === String(lesson.post_id))) return;
        const postRes = await api.get(`/knowledge/lesson_post/${lesson.post_id}`).catch(() => null);
        const feedItem = postRes?.data?.post
            ? { ...postRes.data.post, feed_item_type: 'lesson' }
            : { feed_item_type: 'lesson', is_lesson: true, post_id: lesson.post_id, title: lesson.title || '' };
        parentMapRef.current.set(currentPostId, lesson.post_id);
        setItems(prev => {
            const idx = prev.findIndex(i => i.post_id === currentPostId);
            const updated = [...prev];
            updated.splice(idx === -1 ? 0 : idx, 0, feedItem);
            return updated;
        });
    }, [items]);

    useEffect(() => {
        if (refreshTrigger === 0) return;
        if (isSubjectPath) queryClient.invalidateQueries(['deepFeedLessons', deep_feed_id]);
        else queryClient.invalidateQueries(['deepFeedPosts', deep_feed_id]);
    }, [refreshTrigger, queryClient, deep_feed_id, isSubjectPath]);

    document.title = deepFeed?.name || 'Combined feed';

    // ── Sidebar (shared between both types) ──────────────────
    const renderNameEditor = () => (
        isEditingName ? (
            <div className="change-name">
                <textarea
                    className="change-name-area"
                    onChange={(e) => {
                        const input = e.target.value;
                        setNewName(input);
                        if (input && input.trim().toLowerCase() !== 'lessons') {
                            const result = ValidateTextInput(input, 1, 30);
                            setIsNewNameValid(result.valid);
                            if (!result.valid) setErrorMessage(result.error);
                            else setErrorMessage('');
                        } else {
                            setIsNewNameValid(false);
                        }
                    }}
                    placeholder="New name"
                    value={newName}
                />
                <div className="cancel-save">
                    <button className="small-icon" onClick={() => { setIsEditingName(false); setNewName(''); setErrorMessage(''); }} title="Cancel">
                        <FaRegWindowClose />
                    </button>
                    <button className={!isNewNameValid ? 'small-icon disabled' : 'small-icon'} onClick={changeDeepFeedName} title="Save">
                        <FaSave />
                    </button>
                </div>
            </div>
        ) : (
            <div className="channel-name">
                <p className="large-text bold">{deepFeed?.name}</p>
                {isOwner && (
                    <div className="button-group">
                        <button className="small-icon" onClick={() => { setIsEditingName(true); setNewName(deepFeed?.name); }} title="Edit name">
                            <FaEdit />
                        </button>
                        <button className="small-icon" onClick={() => setShowDeleteConfirm(true)} title="Delete">
                            <FaTrash />
                        </button>
                    </div>
                )}
            </div>
        )
    );

    // ── Subject path sidebar ──────────────────────────────────
    const renderSubjectSidebar = () => (
        <div className="channel-name-section">
            {renderNameEditor()}
            {graphGenerating ? (
                <div className="small-icon disabled" title="Creating knowledge graph">
                    <FaSitemap /><p className="icon-text">Creating graph…</p>
                </div>
            ) : knowledgeGraph ? (
                <button className="small-icon" onClick={() => setShowKnowledgeGraph(prev => !prev)} title={showKnowledgeGraph ? 'Hide knowledge graph' : 'Show knowledge graph'}>
                    <FaSitemap /><p className="icon-text">{showKnowledgeGraph ? 'Hide Graph' : 'Knowledge Graph'}</p>
                </button>
            ) : (
                <button className="small-icon" onClick={generateCombinedGraph} title="Create combined knowledge graph">
                    <FaSitemap /><p className="icon-text">Create Graph</p>
                </button>
            )}
            {isOwner && (
                <button className="small-icon" onClick={togglePublish} title={deepFeed?.is_public ? 'Make private' : 'Publish publicly'}>
                    {deepFeed?.is_public ? <FaLock /> : <FaGlobe />}
                    <p className="icon-text">{deepFeed?.is_public ? 'Unpublish' : 'Publish'}</p>
                </button>
            )}
            {!!deepFeed?.is_public && (
                <div className="tiny-text faded-text" style={{ alignItems: 'center', display: 'flex', gap: 4 }}>
                    <FaUsers />
                    {FormatNumber(deepFeed?.follower_count || 0)} {deepFeed?.follower_count === 1 ? 'follower' : 'followers'}
                </div>
            )}
            {isOwner ? (
                isEditingDescription ? (
                    <div className="change-name">
                        <textarea
                            className="change-name-area"
                            maxLength={500}
                            onChange={(e) => setEditDescription(e.target.value)}
                            placeholder="Describe this learning path..."
                            value={editDescription}
                        />
                        <div className="cancel-save">
                            <button className="small-icon" onClick={() => setIsEditingDescription(false)} title="Cancel"><FaRegWindowClose /></button>
                            <button className="small-icon" onClick={saveDescription} title="Save"><FaSave /></button>
                        </div>
                    </div>
                ) : (
                    <div className="description" onClick={() => { setIsEditingDescription(true); setEditDescription(description); }} style={{ cursor: 'pointer' }}>
                        <p className="small-text">{description || <span className="faded-text">Add a description…</span>}</p>
                    </div>
                )
            ) : (
                description && <p className="small-text description">{description}</p>
            )}
            <div className="small-text faded-text">{errorMessage}</div>
            {contents.length > 0 && (
                <ul className="feed-list">
                    {contents.map((item, idx) => (
                        <SubjectCard
                            key={item?.feed?.feed_id}
                            idx={idx}
                            isOwner={isOwner}
                            item={item}
                            onRemove={removeFeed}
                        />
                    ))}
                </ul>
            )}
        </div>
    );

    // ── User combined feed sidebar ────────────────────────────
    const renderUserSidebar = () => (
        <div className="channel-name-section">
            {renderNameEditor()}
            <div className="small-text faded-text">{errorMessage}</div>
            {contents.length > 0 && (
                <ul className="feed-list">
                    {[...contents].sort((a, b) => (a?.feed?.feed_name || '').localeCompare(b?.feed?.feed_name || '')).map(item => (
                        <li key={item?.feed?.feed_id} style={{ display: 'flex', alignItems: 'center' }}>
                            <button className="small-icon" onClick={() => removeFeed(item?.feed?.feed_id)} title="Remove">
                                <FaMinus />
                            </button>
                            <FeedItem id={item?.feed?.feed_id?.toString()} feed={item?.feed} isChat={false} parentDeepFeedId={deep_feed_id} />
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );

    const renderItem = (item) => {
        if (!item) return null;
        const isWidget = item.feed_item_type === 'widget';
        const isLesson = item.feed_item_type === 'lesson';
        const key = isWidget ? item.widget_id : item.post_id;
        return (
            <div key={key || Math.random()}>
                {isWidget ? (
                    <WidgetCard widget={item} />
                ) : (
                    <>
                        {item?.is_repost && (
                            <RepostIndicator
                                reposter={{ feed_id: item.reposted_by, feed_name: item.reposted_by_name || 'Unknown' }}
                                repostedAt={item.reposted_at}
                            />
                        )}
                        {item?.parentPost && <ContentWidget post={item.parentPost} showAsParent />}
                        <ContentWidget
                            post={item}
                            parent={item?.parentPost || null}
                            onNextLesson={isLesson ? (lesson) => handleNextLesson(lesson, item.post_id) : undefined}
                            onPrevLesson={isLesson ? (lesson) => handlePrevLesson(lesson, item.post_id) : undefined}
                            openNextIds={isLesson ? new Set([...parentMapRef.current.entries()].filter(([, v]) => String(v) === String(item.post_id)).map(([k]) => String(k))) : undefined}
                            openPrevIds={isLesson ? new Set([...parentMapRef.current.entries()].filter(([k]) => String(k) === String(item.post_id)).map(([, v]) => String(v))) : undefined}
                        />
                    </>
                )}
            </div>
        );
    };

    const renderPostList = () => {
        if (isPrivate) return <p className="large-text faded-text">This combined feed is private.</p>;
        if (isLoading) return <p className="large-text faded-text">Loading posts...</p>;
        if (!items.length) return <p className="large-text faded-text">No posts yet</p>;
        return (
            <>
                <div className="flex flex-col w-99">
                    {items.map(renderItem)}
                </div>
                <div ref={endSentinelRef} style={{ padding: '24px 0', textAlign: 'center' }}>
                    {(fetchingMore || isFetchingNextPage) && <p className="small-text faded-text">Loading more...</p>}
                    {isSubjectPath && noMoreQueue && !fetchingMore && items.length > 0 && (
                        <p className="small-text faded-text">All lessons shown</p>
                    )}
                    {!isSubjectPath && !hasNextPage && !isFetchingNextPage && items.length > 0 && (
                        <p className="small-text faded-text">No more posts</p>
                    )}
                </div>
            </>
        );
    };

    // ── Subject path main view ────────────────────────────────
    const renderSubjectPath = () => (
        <div className="standard-container">
            <div ref={scrollRef} className="channel-feed" style={showKnowledgeGraph ? { alignItems: 'stretch' } : undefined}>
                {!!deepFeed?.is_public && !isOwner && isAuthenticated && (
                    <div className="subject-path-header">
                        {description && <p className="small-text faded-text">{description}</p>}
                        <div style={{ alignItems: 'center', display: 'flex', gap: 'var(--medium-margin)', justifyContent: 'space-between' }}>
                            <div className="tiny-text faded-text" style={{ alignItems: 'center', display: 'flex', gap: 4 }}>
                                <FaUsers />
                                {FormatNumber(deepFeed?.follower_count || 0)} {deepFeed?.follower_count === 1 ? 'follower' : 'followers'}
                            </div>
                            <button className="main-button" onClick={isFollowing ? unfollowPath : followPath}>
                                {isFollowing ? 'Unfollow' : 'Follow'}
                            </button>
                        </div>
                    </div>
                )}
                {graphGenerating && !knowledgeGraph ? (
                    <p className="large-text faded-text">Loading new graph…</p>
                ) : showKnowledgeGraph && knowledgeGraph ? (
                    <GraphViewer
                        graph={knowledgeGraph}
                        setGraph={setKnowledgeGraph}
                        progress={graphProgress}
                        setProgress={setGraphProgress}
                        onNavigate={() => setShowKnowledgeGraph(false)}
                        canEdit={isOwner}
                        channels={[]}
                        deepFeedId={deep_feed_id}
                    />
                ) : (
                    !showKnowledgeGraph && renderPostList()
                )}
            </div>
            <SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === 'right'} onClose={closeDrawers}>
                {renderSubjectSidebar()}
            </SwipeableAside>
        </div>
    );

    // ── User combined feed main view ──────────────────────────
    const renderUserFeed = () => (
        <div className="standard-container">
            <div ref={scrollRef} className="channel-feed">
                {renderPostList()}
            </div>
            <SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === 'right'} onClose={closeDrawers}>
                {renderUserSidebar()}
            </SwipeableAside>
        </div>
    );

    return (
        <>
            {isSubjectPath ? renderSubjectPath() : renderUserFeed()}
            <ConfirmModal
                isOpen={showDeleteConfirm}
                message={`Are you sure you want to delete ${deepFeed?.name}?`}
                onCancel={cancelDelete}
                onConfirm={confirmDelete}
                title={`Delete ${deepFeed?.name}`}
            />
        </>
    );
};

export default DeepFeed;
