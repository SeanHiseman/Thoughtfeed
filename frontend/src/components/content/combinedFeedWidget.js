import api from '../../api';
import { AuthContext } from '../authContext';
import { FaUsers } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { useCallback, useContext, useRef, useState } from 'react';

const CombinedFeedWidget = ({ feed, onFollowChange }) => {
    const { isAuthenticated, viewer } = useContext(AuthContext);
    const [isFollowing, setIsFollowing] = useState(!!feed?.is_following);
    const [followerCount, setFollowerCount] = useState(feed?.follower_count || 0);
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [error, setError] = useState('');
    const dropdownRef = useRef(null);

    const isOwner = viewer && feed?.owner_id === viewer?.feed_id;

    const handleFollow = useCallback(async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isAuthenticated || isOwner) return;
        setError('');
        const wasFollowing = isFollowing;
        setIsFollowing(!wasFollowing);
        setFollowerCount(c => wasFollowing ? Math.max(0, c - 1) : c + 1);
        // Optimistic localStorage removal on unfollow
        let removedDeepFeed = null;
        let removedContents = null;
        if (wasFollowing) {
            const stored = JSON.parse(localStorage.getItem('deepFeeds') || '[]');
            removedDeepFeed = stored.find(d => d.deep_feed_id === feed.deep_feed_id) || null;
            localStorage.setItem('deepFeeds', JSON.stringify(stored.filter(d => d.deep_feed_id !== feed.deep_feed_id)));
            const contentsKey = `deepFeedContents_${feed.deep_feed_id}`;
            removedContents = localStorage.getItem(contentsKey);
            localStorage.removeItem(contentsKey);
            onFollowChange?.();
        }
        try {
            if (wasFollowing) {
                await api.delete(`/deep_feed/${feed.deep_feed_id}/follow`);
            } else {
                const res = await api.post(`/deep_feed/${feed.deep_feed_id}/follow`);
                if (res.data?.deepFeed && res.data?.contents) {
                    const df = res.data.deepFeed;
                    const stored = JSON.parse(localStorage.getItem('deepFeeds') || '[]');
                    if (!stored.some(d => d.deep_feed_id === df.deep_feed_id)) {
                        stored.push(df);
                        localStorage.setItem('deepFeeds', JSON.stringify(stored));
                    }
                    localStorage.setItem(`deepFeedContents_${df.deep_feed_id}`, JSON.stringify(res.data.contents));
                    if (Array.isArray(res.data.newlyFollowedFeeds) && res.data.newlyFollowedFeeds.length) {
                        const followed = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
                        res.data.newlyFollowedFeeds.forEach(f => {
                            if (!followed.some(x => x.feed_id === f.feed_id)) followed.push(f);
                        });
                        localStorage.setItem('followedFeeds', JSON.stringify(followed));
                    }
                }
                onFollowChange?.();
            }
        } catch (err) {
            setIsFollowing(wasFollowing);
            setFollowerCount(c => wasFollowing ? c + 1 : Math.max(0, c - 1));
            if (wasFollowing && removedDeepFeed) {
                const stored = JSON.parse(localStorage.getItem('deepFeeds') || '[]');
                stored.push(removedDeepFeed);
                localStorage.setItem('deepFeeds', JSON.stringify(stored));
                if (removedContents) localStorage.setItem(`deepFeedContents_${feed.deep_feed_id}`, removedContents);
                onFollowChange?.();
            }
            setError(err.response?.data?.message || 'Failed to update follow');
        }
    }, [isAuthenticated, isFollowing, isOwner, feed, onFollowChange]);

    const subjects = (feed?.contents || []).map(c => c.feed).filter(Boolean);

    return (
        <div className="explore-block bg-gray-800 rounded-lg flex flex-col items-flex-start feed-widget-container combined-feed-widget">
            <div className="feed-widget-info">
                <Link className="feed-widget-link" to={`/deep_feed/${feed?.deep_feed_id}`}>
                    <FaUsers className="combined-feed-icon" />
                    <p className="feed-list-text feed-widget-name">{feed?.feed_name || '(Unknown)'}</p>
                </Link>
                <div className="combined-feed-meta">
                    <p className="small-text faded-text feed-widget-type">Subject Path</p>
                    <button
                        className="combined-feed-subjects-btn small-text faded-text"
                        onClick={e => { e.preventDefault(); setDropdownOpen(o => !o); }}
                    >
                        {subjects.length} {subjects.length === 1 ? 'subject' : 'subjects'}
                    </button>
                </div>
            </div>
            <p className="description">{feed?.description}</p>
            <div className="combined-feed-footer">
                <p className="small-text faded-text">{followerCount} {followerCount === 1 ? 'follower' : 'followers'}</p>
                {isAuthenticated && !isOwner && (
                    <button
                        className={`follow-button${isFollowing ? ' following' : ''}`}
                        onClick={handleFollow}
                    >
                        {isFollowing ? 'Unfollow' : 'Follow'}
                    </button>
                )}
            </div>
            {dropdownOpen && (
                <div ref={dropdownRef} className="combined-feed-dropdown">
                    {subjects.length === 0 ? (
                        <p className="small-text faded-text">No subjects</p>
                    ) : subjects.map(s => (
                        <Link
                            key={s.feed_id}
                            className="combined-feed-dropdown-item"
                            to={`/s/${s.feed_name}/Main`}
                            onClick={e => e.stopPropagation()}
                        >
                            <img
                                alt={s.feed_name}
                                className="small-feed-photo"
                                loading="lazy"
                                onError={e => { e.currentTarget.src = '/media/site_images/blank-group-icon.jpg'; }}
                                src={s.feed_photo || '/media/site_images/blank-group-icon.jpg'}
                            />
                            <span className="small-text">{s.feed_name}</span>
                        </Link>
                    ))}
                </div>
            )}
        </div>
    );
};

export default CombinedFeedWidget;
