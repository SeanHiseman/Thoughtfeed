import api from '../api';
import { AuthContext } from '../components/authContext';
import CreateSubjectModal from '../components/modals/createSubjectModal';
import MembershipModal from '../components/modals/membershipModal';
import { FaArrowRight, FaBookOpen, FaCheck, FaGraduationCap, FaPlus, FaRoute, FaSearch } from 'react-icons/fa';
import { FormatNumber } from '../functions/formatNumber';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import '../css/onboarding.css';

const BATCH_SIZE = 60;

const Onboarding = () => {
    const { setUser, user, viewer } = useContext(AuthContext);
    const { updateFeeds } = useOutletContext();
    const navigate = useNavigate();
    const [followedIds, setFollowedIds] = useState(new Set());
    const [hasMore, setHasMore] = useState(true);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showMembershipModal, setShowMembershipModal] = useState(false);
    const [subjects, setSubjects] = useState([]);
    const [step, setStep] = useState('subjects');
    const searchTimerRef = useRef(null);
    const sentinelRef = useRef(null);

    const hasMembership = user?.has_membership;

    const fetchSubjects = useCallback(async (offset = 0) => {
        try {
            const { data } = await api.post('/explore_feeds', { subjectsOnly: true, limit: BATCH_SIZE, offset });
            if (data.success) {
                const feeds = data.feeds || [];
                setSubjects(prev => offset === 0 ? feeds : [...prev, ...feeds]);
                setHasMore(data.hasMore);
                if (offset === 0) {
                    const alreadyFollowed = new Set(feeds.filter(f => f.isFollower).map(f => f.feed_id));
                    setFollowedIds(alreadyFollowed);
                } else {
                    setFollowedIds(prev => {
                        const next = new Set(prev);
                        feeds.filter(f => f.isFollower).forEach(f => next.add(f.feed_id));
                        return next;
                    });
                }
            }
        } catch {}
    }, []);

    useEffect(() => {
        fetchSubjects(0).then(() => setLoading(false));
    }, [fetchSubjects]);

    // Infinite scroll via IntersectionObserver
    useEffect(() => {
        if (!sentinelRef.current || !hasMore || step !== 'subjects' || searchQuery) return;
        const observer = new IntersectionObserver(async ([entry]) => {
            if (entry.isIntersecting && !loadingMore && hasMore) {
                setLoadingMore(true);
                await fetchSubjects(subjects.length);
                setLoadingMore(false);
            }
        }, { threshold: 0.1 });
        observer.observe(sentinelRef.current);
        return () => observer.disconnect();
    }, [fetchSubjects, hasMore, loadingMore, searchQuery, step, subjects.length]);

    const SUBJECT_FOLLOW_LIMIT = 20;

    const toggleFollow = async (feed) => {
        const isFollowing = followedIds.has(feed.feed_id);
        if (!isFollowing && !hasMembership && followedIds.size >= SUBJECT_FOLLOW_LIMIT) {
            setShowMembershipModal(true);
            return;
        }
        try {
            const url = isFollowing ? 'unfollow_feed' : 'follow_feed';
            await api.post(`/${url}`, { followerId: viewer?.feed_id, followedFeedId: feed.feed_id });
            setFollowedIds(prev => {
                const next = new Set(prev);
                if (isFollowing) {
                    next.delete(feed.feed_id);
                } else {
                    next.add(feed.feed_id);
                }
                return next;
            });
            setSubjects(prev => prev.map(f =>
                f.feed_id === feed.feed_id
                    ? { ...f, follower_count: (f.follower_count || 0) + (isFollowing ? -1 : 1) }
                    : f
            ));
            // Update localStorage
            const cached = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
            if (isFollowing) {
                localStorage.setItem('followedFeeds', JSON.stringify(cached.filter(f => f.feed_id !== feed.feed_id)));
            } else {
                if (!cached.some(f => f.feed_id === feed.feed_id)) {
                    cached.push({ feed_id: feed.feed_id, feed_name: feed.feed_name, feed_photo: feed.feed_photo, is_group: true });
                    localStorage.setItem('followedFeeds', JSON.stringify(cached));
                }
            }
            localStorage.removeItem('lessonsFeedMeta');
            if (updateFeeds) updateFeeds();
        } catch {}
    };

    const handleSubjectCreated = (created, description) => {
        if (!hasMembership && followedIds.size >= SUBJECT_FOLLOW_LIMIT) {
            setShowMembershipModal(true);
            return;
        }
        const newSubject = {
            feed_id: created?.feed_id,
            feed_name: created?.feed_name,
            feed_photo: created?.feed_photo,
            description,
            follower_count: 1,
            isFollower: true,
        };
        setSubjects(prev => [newSubject, ...prev]);
        setFollowedIds(prev => new Set(prev).add(created?.feed_id));
        const followedFeeds = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
        localStorage.setItem('followedFeeds', JSON.stringify([...followedFeeds, { feed_id: created?.feed_id, feed_name: created?.feed_name, feed_photo: created?.feed_photo, is_group: true }]));
        localStorage.removeItem('lessonsFeedMeta');
        if (updateFeeds) updateFeeds();
        setShowCreateModal(false);
    };

    const EXCLUDED_PATHS = ['/login', '/join', '/register', '/welcome', '/auth', '/verify-email', '/forgot-password', '/reset-password', '/profile-setup', '/onboarding'];

    const completeOnboarding = async () => {
        try {
            await api.post('/complete_onboarding');
            const storedUser = JSON.parse(localStorage.getItem('user') || '{}');
            storedUser.has_onboarded = true;
            localStorage.setItem('user', JSON.stringify(storedUser));
            setUser(prev => ({ ...prev, has_onboarded: true }));
        } catch {}
        const storedPath = localStorage.getItem('authRedirectPath');
        localStorage.removeItem('authRedirectPath');
        const isExcluded = EXCLUDED_PATHS.some(p => storedPath?.startsWith(p));
        navigate((storedPath && !isExcluded) ? storedPath : '/lessons', { replace: true });
    };

    // Debounced backend search
    const handleSearch = (query) => {
        setSearchQuery(query);
        if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
        if (!query.trim()) {
            setSearchResults([]);
            return;
        }
        searchTimerRef.current = setTimeout(async () => {
            try {
                const { data } = await api.post('/explore_feeds', { subjectsOnly: true, search: query.trim(), limit: BATCH_SIZE });
                if (data.success) {
                    setSearchResults(data.feeds || []);
                    // Sync follow state for search results
                    setFollowedIds(prev => {
                        const next = new Set(prev);
                        (data.feeds || []).filter(f => f.isFollower).forEach(f => next.add(f.feed_id));
                        return next;
                    });
                }
            } catch {}
        }, 400);
    };

    // Merge local filter with backend search results (deduplicated)
    const filteredSubjects = (() => {
        if (!searchQuery) return subjects;
        const localMatches = subjects.filter(f => f.feed_name?.toLowerCase().includes(searchQuery.toLowerCase()));
        const localIds = new Set(localMatches.map(f => f.feed_id));
        const remoteOnly = searchResults.filter(f => !localIds.has(f.feed_id));
        return [...localMatches, ...remoteOnly];
    })();

    document.title = 'Get started';
    return (
        <div className="standard-container">
            <div className="channel-feed">
                <div className="onboarding-page">
                    {step === 'subjects' && (
                        <>
                            <div className="onboarding-scrollable">
                                <div className="onboarding-header">
                                    <h1 className="onboarding-title">What do you want to learn?</h1>
                                    <p className="onboarding-subtitle">Follow subjects you're interested in. You can always change these later.</p>
                                </div>
                                <div className="onboarding-search">
                                    <FaSearch className="onboarding-search-icon" />
                                    <input
                                        className="onboarding-search-input"
                                        placeholder="Search subjects..."
                                        value={searchQuery}
                                        onChange={e => handleSearch(e.target.value)}
                                    />
                                </div>
                                {loading ? (
                                    <p className="faded-text">Loading subjects...</p>
                                ) : (
                                    <>
                                        <div className="onboarding-subjects-grid">
                                            <button className="onboarding-subject-card onboarding-create-card" onClick={() => setShowCreateModal(true)}>
                                                <div className="onboarding-create-icon"><FaPlus /></div>
                                                <div className="onboarding-subject-info">
                                                    <p className="onboarding-subject-name">Create a subject</p>
                                                    <p className="onboarding-subject-desc">Can't find what you're looking for?</p>
                                                </div>
                                            </button>
                                            {filteredSubjects.map(feed => (
                                                <button
                                                    key={feed.feed_id}
                                                    className={`onboarding-subject-card ${followedIds.has(feed.feed_id) ? 'selected' : ''}`}
                                                    onClick={() => toggleFollow(feed)}
                                                >
                                                    <img
                                                        className="small-feed-photo"
                                                        src={feed.feed_photo}
                                                        onError={(e) => e.currentTarget.src = '/media/site_images/blank-profile.png'}
                                                        loading="lazy"
                                                    />
                                                    <div className="onboarding-subject-info">
                                                        <p className="onboarding-subject-name">{feed.feed_name}</p>
                                                        {feed.description && <p className="onboarding-subject-desc">{feed.description}</p>}
                                                        <p className="onboarding-subject-followers">{FormatNumber(feed.follower_count)} {feed.follower_count === 1 ? 'follower' : 'followers'}</p>
                                                    </div>
                                                    {followedIds.has(feed.feed_id) && (
                                                        <span className="onboarding-check"><FaCheck /></span>
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                        {!searchQuery && hasMore && <div ref={sentinelRef} style={{ height: 1 }} />}
                                        {loadingMore && <p className="faded-text">Loading more...</p>}
                                    </>
                                )}
                            </div>
                            <div className="onboarding-actions">
                                <button className="onboarding-next-btn" onClick={() => setStep('tutorial')}>
                                    Next <FaArrowRight />
                                </button>
                                {followedIds.size === 0 && <p className="onboarding-hint">You can skip this, but following subjects gives you lessons to learn from</p>}
                            </div>
                        </>
                    )}
                    {step === 'tutorial' && (
                        <>
                            <div className="onboarding-header">
                                <h1 className="onboarding-title">How it works</h1>
                                <p className="onboarding-subtitle">Here's what you need to know to get started.</p>
                            </div>
                            <div className="onboarding-tutorial-steps">
                                <div className="onboarding-tutorial-step">
                                    <div className="onboarding-step-icon"><FaGraduationCap /></div>
                                    <div className="onboarding-step-content">
                                        <p className="onboarding-step-title">Create lessons on anything</p>
                                        <p className="onboarding-step-text">
                                            Type any topic into the search bar at the top and a personalised lesson will be created for you.
                                            Each lesson includes text, images, quizzes, and key takeaways.
                                        </p>
                                    </div>
                                </div>
                                <div className="onboarding-tutorial-step">
                                    <div className="onboarding-step-icon"><FaBookOpen /></div>
                                    <div className="onboarding-step-content">
                                        <p className="onboarding-step-title">Follow subjects</p>
                                        <p className="onboarding-step-text">
                                            Subjects organise lessons by topic. When you follow a subject, its lessons
                                            appear in your feed. You can also create lessons directly from a subject's learning path.
                                        </p>
                                    </div>
                                </div>
                                <div className="onboarding-tutorial-step">
                                    <div className="onboarding-step-icon"><FaRoute /></div>
                                    <div className="onboarding-step-content">
                                        <p className="onboarding-step-title">Track your progress</p>
                                        <p className="onboarding-step-text">
                                            Each subject has a knowledge graph that maps out what you've learned and what's next.
                                            Your progress is tracked automatically as you complete lessons and answer questions.
                                        </p>
                                    </div>
                                </div>
                            </div>
                            <div className="onboarding-actions">
                                <button className="onboarding-back-btn" onClick={() => setStep('subjects')}>
                                    Back
                                </button>
                                <button className="onboarding-next-btn" onClick={completeOnboarding}>
                                    Get started <FaArrowRight />
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
            <div className="right-aside" />
            <MembershipModal
                isOpen={showMembershipModal}
                onClose={() => setShowMembershipModal(false)}
                message={`Get membership for unlimited subjects.`}
            />
            <CreateSubjectModal
                isOpen={showCreateModal}
                onClose={() => setShowCreateModal(false)}
                onCreated={handleSubjectCreated}
                initialName={searchQuery}
                hasMembership={hasMembership}
                onMembershipRequired={() => {}}
                user={user}
                viewer={viewer}
            />
        </div>
    );
};

export default Onboarding;
