import { useContext, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FcGoogle } from 'react-icons/fc';
import api from '../../api';
import { ThemeContext } from '../../themeProvider';
import '../../css/authentication.css';
import '../../css/basicStyles.css';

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
            const errorParam = searchParams.get('error');
            if (errorParam) {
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
                    localStorage.setItem("followedFeeds", JSON.stringify(response.data?.followedFeeds || []));
                    localStorage.setItem("recentUpvotes", JSON.stringify(response.data?.recentUpvotes || []));
                    localStorage.setItem("savedChannels", JSON.stringify(response.data?.savedChannels || []));
                    localStorage.setItem("user", JSON.stringify(response.data?.user));
                    //Store feed channels
                    const feedChannels = response.data?.feedChannels || {};
                    Object.keys(feedChannels).forEach(feedId => {
                        localStorage.setItem(`feedChannels_${feedId}`, JSON.stringify(feedChannels[feedId]));
                    });
                    //Store channel view history for unread indicators
                    const channelViews = response.data?.channelViews || {};
                    localStorage.setItem('feedChannelViews', JSON.stringify(channelViews));
                    //Store followed subjects and their topics
                    const followedSubjects = response.data?.followedSubjects || [];
                    localStorage.setItem('followedSubjects', JSON.stringify(followedSubjects));
                    followedSubjects.forEach(subject => {
                        localStorage.setItem(`subjectTopics_${subject.subject_id}`, JSON.stringify(subject.topics || []));
                    });
                    await refreshTheme();
                    const storedPath = localStorage.getItem('authRedirectPath');
                    localStorage.removeItem('authRedirectPath');
                    const excludedPaths = ['/login', '/join', '/register', '/welcome', '/auth', '/verify-email', '/forgot-password', '/reset-password', '/onboarding'];
                    const isExcluded = excludedPaths.some(path => storedPath?.startsWith(path));
                    const isNewUser = !response.data?.user?.has_onboarded;
                    let redirectPath = isNewUser ? '/onboarding' : '/lessons';
                    if (!isNewUser && storedPath && !isExcluded) {
                        redirectPath = storedPath;
                    }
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
            } catch (error) {
                setError('Authentication failed. Please try again.');
                setTimeout(() => navigate('/login'), 2000);
            }
        };

        handleGoogleAuth();
    }, []);

    return (
        <div className="authentication-container">
            <div className="authentication-box" style={{ textAlign: 'center', padding: '40px' }}>
                {error ? (
                    <>
                        <p style={{ color: '#e74c3c', marginBottom: '20px', fontSize: '16px' }}>{error}</p>
                        <p style={{ color: '#666' }}>Redirecting to login...</p>
                    </>
                ) : (
                    <>
                        <div className="auth-success-icon" style={{ marginBottom: '20px' }}>
                            <FcGoogle size={48} />
                        </div>
                        <p style={{ fontSize: '18px', marginBottom: '20px', fontWeight: '500' }}>
                            Completing authentication...
                        </p>
                        <div className="spinner" />
                    </>
                )}
            </div>
        </div>
    );
};

export default GoogleAuthSuccess;