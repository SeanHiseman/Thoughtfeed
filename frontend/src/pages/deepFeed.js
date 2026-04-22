import api from '../api';
import { AuthContext } from '../components/authContext';
import '../css/feed.css';
import ConfirmModal from '../components/modals/confirmModal';
import ContentWidget from '../components/content/contentWidget';
import { FaArrowDown, FaArrowUp, FaEdit, FaGlobe, FaLock, FaMinus, FaPlus, FaRegWindowClose, FaSave, FaTrash, FaUsers } from 'react-icons/fa';
import FeedItem from '../components/channels/feedItem';
import { FormatNumber } from '../functions/formatNumber';
import { Link } from 'react-router-dom';
import RepostIndicator from '../components/content/repostIndicator';
import SwipeableAside from '../components/swipeableAside';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ValidateTextInput } from '../functions/validateTextInput';

const FETCH_LIMIT = 50;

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
    const [isEditingDescription, setIsEditingDescription] = useState(false);
    const [isEditingName, setIsEditingName] = useState(false);
    const [isFollowing, setIsFollowing] = useState(false);
    const [isNewNameValid, setIsNewNameValid] = useState(false);
    const [newName, setNewName] = useState('');
    const [refreshTrigger, setRefreshTrigger] = useState(0);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const scrollRef = useRef(null);
    const lastFetchTimeRef = useRef(0);
    const filterChangeTimeRef = useRef(0);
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
                const cached = localStorage.getItem(`deepFeedContents_${deep_feed_id}`);
                if (cached) setContents(JSON.parse(cached));
                else setErrorMessage(error.response?.data?.message || 'Failed to load contents.');
                setTimeout(() => setErrorMessage(''), 5000);
            }
        };
        fetchContents();
    }, [deep_feed_id]);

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

    const moveContent = async (contentId, direction) => {
        const idx = contents.findIndex(c => c.content_id === contentId);
        if (idx === -1) return;
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= contents.length) return;
        const reordered = [...contents];
        [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];
        setContents(reordered);
        try {
            await api.post('/deep_feed_content/reorder', {
                deepFeedId: deep_feed_id,
                orderedContentIds: reordered.map(c => c.content_id)
            });
            localStorage.setItem(`deepFeedContents_${deep_feed_id}`, JSON.stringify(reordered));
        } catch {
            setContents(contents); // revert on failure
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
                if (!isSubjectPath) queryClient.invalidateQueries(['deepFeedPosts', deep_feed_id]);
            } catch (error) {
                const cached = localStorage.getItem(`deepFeedContents_${deep_feed_id}`);
                if (cached) setContents(JSON.parse(cached));
            }
        };
        window.addEventListener('deepFeedUpdated', handleUpdate);
        return () => window.removeEventListener('deepFeedUpdated', handleUpdate);
    }, [deep_feed_id, isSubjectPath, queryClient]);

    // ── Post aggregator (users type) ──────────────────────────
    const getPosts = async ({ pageParam = 0 }) => {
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
            const posts = Array.isArray(response.data?.posts) ? response.data.posts : [];
            if (pageParam === 0 && response.data?.message) setErrorMessage(response.data.message);
            return posts;
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error fetching posts');
            setTimeout(() => setErrorMessage(''), 5000);
            return [];
        }
    };

    const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } = useInfiniteQuery({
        queryKey: ['deepFeedPosts', deep_feed_id],
        queryFn: getPosts,
        enabled: !isSubjectPath,
        getNextPageParam: (lastPage, allPages) => {
            if (!Array.isArray(lastPage) || lastPage.length === 0) return undefined;
            return allPages.length * FETCH_LIMIT;
        },
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
    });

    const handleScroll = useCallback(() => {
        const element = scrollRef.current;
        if (!element || isFetchingNextPage || !hasNextPage) return;
        const now = Date.now();
        if (now - lastFetchTimeRef.current < 500) return;
        if (now - filterChangeTimeRef.current < 1000) return;
        const distanceRemaining = element.scrollHeight - element.scrollTop - element.clientHeight;
        if (distanceRemaining <= window.innerHeight * 1.5) {
            lastFetchTimeRef.current = now;
            fetchNextPage();
        }
    }, [fetchNextPage, isFetchingNextPage, hasNextPage]);

    useEffect(() => {
        const element = scrollRef.current;
        if (!element) return;
        element.addEventListener('scroll', handleScroll);
        return () => element.removeEventListener('scroll', handleScroll);
    }, [handleScroll]);

    useEffect(() => {
        if (refreshTrigger === 0) return;
        queryClient.invalidateQueries(['deepFeedPosts', deep_feed_id]);
    }, [refreshTrigger, queryClient, deep_feed_id]);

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
            {isOwner && (
                <button className="small-icon" onClick={togglePublish} title={deepFeed?.is_public ? 'Make private' : 'Publish publicly'}>
                    {deepFeed?.is_public ? <FaLock /> : <FaGlobe />}
                    <p className="icon-text">{deepFeed?.is_public ? 'Unpublish' : 'Publish'}</p>
                </button>
            )}
            {deepFeed?.is_public && (
                <p className="tiny-text faded-text">
                    <FaUsers style={{ marginRight: 4, verticalAlign: 'middle' }} />
                    {FormatNumber(deepFeed?.follower_count || 0)} {deepFeed?.follower_count === 1 ? 'follower' : 'followers'}
                </p>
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
            {isOwner && contents.length > 0 && (
                <ul className="feed-list">
                    {contents.map((item, idx) => (
                        <li key={item?.feed?.feed_id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                                <button className="small-icon" disabled={idx === 0} onClick={() => moveContent(item.content_id, 'up')} title="Move up">
                                    <FaArrowUp />
                                </button>
                                <button className="small-icon" disabled={idx === contents.length - 1} onClick={() => moveContent(item.content_id, 'down')} title="Move down">
                                    <FaArrowDown />
                                </button>
                            </div>
                            <FeedItem id={item?.feed?.feed_id?.toString()} feed={item?.feed} isChat={false} parentDeepFeedId={deep_feed_id} />
                            <button className="small-icon" onClick={() => removeFeed(item?.feed?.feed_id)} title="Remove">
                                <FaMinus />
                            </button>
                        </li>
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

    // ── Subject path main view ────────────────────────────────
    const renderSubjectPath = () => (
        <div className="standard-container">
            <div className="channel-feed subject-path-feed">
                <div className="subject-path-header">
                    <div className="subject-path-title-row">
                        <h1 className="large-text bold">{deepFeed?.name}</h1>
                        {deepFeed?.is_public && !isOwner && isAuthenticated && (
                            <button className="main-button" onClick={isFollowing ? unfollowPath : followPath}>
                                {isFollowing ? 'Unfollow' : 'Follow'}
                            </button>
                        )}
                    </div>
                    {description && <p className="small-text faded-text">{description}</p>}
                    {deepFeed?.is_public && (
                        <p className="tiny-text faded-text">
                            {FormatNumber(deepFeed?.follower_count || 0)} {deepFeed?.follower_count === 1 ? 'follower' : 'followers'}
                        </p>
                    )}
                </div>
                {contents.length === 0 ? (
                    <p className="large-text faded-text">No subjects added yet</p>
                ) : (
                    <div className="subject-path-list">
                        {contents.map((item, idx) => {
                            const feed = item?.feed;
                            if (!feed) return null;
                            const pct = item.completion_pct;
                            return (
                                <div className="subject-path-card" key={feed.feed_id}>
                                    <div className="subject-path-index">{idx + 1}</div>
                                    <Link className="subject-path-link" to={`/s/${feed.feed_name}/Main`}>
                                        <img
                                            alt={feed.feed_name}
                                            className="subject-path-photo"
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
                                        <div className="subject-path-order-btns">
                                            <button className="small-icon" disabled={idx === 0} onClick={() => moveContent(item.content_id, 'up')} title="Move up">
                                                <FaArrowUp />
                                            </button>
                                            <button className="small-icon" disabled={idx === contents.length - 1} onClick={() => moveContent(item.content_id, 'down')} title="Move down">
                                                <FaArrowDown />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
            <SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === 'right'} onClose={closeDrawers}>
                {renderSubjectSidebar()}
            </SwipeableAside>
        </div>
    );

    // ── User combined feed main view ──────────────────────────
    const visiblePosts = data?.pages?.flat() ?? [];

    const renderUserFeed = () => (
        <div className="standard-container">
            <div ref={scrollRef} className="channel-feed">
                {isLoading ? (
                    <p className="large-text faded-text">Loading posts...</p>
                ) : visiblePosts.length > 0 ? (
                    <div className="flex flex-col w-99">
                        {visiblePosts.map((post) => post ? (
                            <div key={post?.post_id || Math.random()}>
                                {post?.is_repost && (
                                    <RepostIndicator
                                        reposter={{ feed_id: post?.reposted_by, feed_name: post?.reposted_by_name || 'Unknown' }}
                                        repostedAt={post?.reposted_at}
                                    />
                                )}
                                {post?.parentPost && <ContentWidget post={post.parentPost} showAsParent />}
                                <ContentWidget post={post} parent={post?.parentPost || null} />
                            </div>
                        ) : null)}
                        {isFetchingNextPage && <p className="large-text faded-text">Loading more posts...</p>}
                    </div>
                ) : (
                    <p className="large-text faded-text">No posts yet</p>
                )}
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
