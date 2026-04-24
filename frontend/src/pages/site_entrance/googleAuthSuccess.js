import api from '../../api';
import { ThemeContext } from '../../themeProvider';
import { FcGoogle } from 'react-icons/fc';
import { useContext, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import '../../css/authentication.css';
import '../../css/welcome.css';

const EXCLUDED_PATHS = ['/login', '/join', '/register', '/welcome', '/auth', '/verify-email', '/forgot-password', '/reset-password', '/onboarding'];

const GoogleAuthSuccess = () => {
    const navigate = useNavigate();
    const { refreshTheme } = useContext(ThemeContext);
    const [searchParams] = useSearchParams();
    const [error, setError] = useState('');
    const hasFetched = useRef(false);

    useEffect(() => {
        if (hasFetched.current) return;
        hasFetched.current = true;

        const handleGoogleAuth = async () => {
            if (searchParams.get('error')) {
                setError('Authentication failed. Please try again.');
                setTimeout(() => navigate('/login'), 2000);
                return;
            }
            try {
                const response = await api.get('/auth/google/data');
                if (response.data?.success) {
                    localStorage.setItem("algorithms", JSON.stringify(response.data?.algorithms || []));
                    localStorage.setItem("blueskyFollows", JSON.stringify(response.data?.blueskyFollows || []));
                    localStorage.setItem("connectedAccounts", JSON.stringify(response.data?.connectedAccounts || []));
                    localStorage.setItem("deepFeeds", JSON.stringify(response.data?.deepFeeds || []));
                    const deepFeedContentsMap = response.data?.deepFeedContentsMap || {};
                    for (const [id, contents] of Object.entries(deepFeedContentsMap)) {
                        localStorage.setItem(`deepFeedContents_${id}`, JSON.stringify(contents));
                    }
                    localStorage.setItem("followedFeeds", JSON.stringify(response.data?.followedFeeds || []));
                    localStorage.setItem("recentUpvotes", JSON.stringify(response.data?.recentUpvotes || []));
                    localStorage.setItem("savedChannels", JSON.stringify(response.data?.savedChannels || []));
                    localStorage.setItem("user", JSON.stringify(response.data?.user));
                    const feedChannels = response.data?.feedChannels || {};
                    Object.keys(feedChannels).forEach(feedId => {
                        localStorage.setItem(`feedChannels_${feedId}`, JSON.stringify(feedChannels[feedId]));
                    });
                    localStorage.setItem('feedChannelViews', JSON.stringify(response.data?.channelViews || {}));
                    const followedSubjects = response.data?.followedSubjects || [];
                    localStorage.setItem('followedSubjects', JSON.stringify(followedSubjects));
                    followedSubjects.forEach(subject => {
                        localStorage.setItem(`subjectTopics_${subject.subject_id}`, JSON.stringify(subject.topics || []));
                    });
                    await refreshTheme();
                    const storedPath = localStorage.getItem('authRedirectPath');
                    localStorage.removeItem('authRedirectPath');
                    const isExcluded = EXCLUDED_PATHS.some(p => storedPath?.startsWith(p));
                    const isNewUser = !response.data?.user?.has_onboarded;
                    let redirectPath = isNewUser ? '/onboarding' : '/lessons';
                    if (!isNewUser && storedPath && !isExcluded) redirectPath = storedPath;
                    try {
                        const meta = JSON.parse(localStorage.getItem('lessonsFeedMeta') || 'null');
                        const cacheValid = meta?.generated_at && Date.now() - meta.generated_at < 24 * 60 * 60 * 1000;
                        if (!cacheValid) {
                            const lq = await api.get('/knowledge/lessons_queue');
                            const items = Array.isArray(lq.data?.feed_items) ? lq.data.feed_items : (lq.data?.posts || []).map(p => ({ feed_item_type: 'lesson', ...p }));
                            if (items.length) {
                                localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
                                localStorage.setItem('lessonsFeedMeta', JSON.stringify({ generated_at: lq.data?.generated_at || Date.now() }));
                            }
                        }
                    } catch {}
                    navigate(redirectPath, { replace: true });
                } else {
                    setError('Failed to complete authentication');
                    setTimeout(() => navigate('/login'), 2000);
                }
            } catch {
                setError('Authentication failed. Please try again.');
                setTimeout(() => navigate('/login'), 2000);
            }
        };

        handleGoogleAuth();
    }, []);

    return (
        <>
            <div className="welcome-grid-bg" />
            <div className="auth-page-container">
            <div className="auth-card" style={{ textAlign: 'center' }}>
                {error ? (
                    <>
                        <p className="error-message">{error}</p>
                        <p className="auth-card-subtitle">Redirecting to login...</p>
                    </>
                ) : (
                    <>
                        <FcGoogle size={44} style={{ marginBottom: 16 }} />
                        <p className="auth-card-title">Completing authentication...</p>
                        <div className="spinner" style={{ margin: '16px auto 0' }} />
                    </>
                )}
            </div>
        </div>
        </>
    );
};

export default GoogleAuthSuccess;
