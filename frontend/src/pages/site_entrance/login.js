import api from '../../api';
import { useContext, useEffect, useState } from 'react';
import { FaEye, FaEyeSlash } from 'react-icons/fa';
import { FcGoogle } from 'react-icons/fc';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ThemeContext } from '../../themeProvider';
import '../../css/authentication.css';
import '../../css/basicStyles.css';

const Login = () => {
    const [usernameOrEmail, setUsernameOrEmail] = useState('');
    const [password, setPassword] = useState('');
    const [errorMessage, setErrorMessage] = useState('');
    const { refreshTheme } = useContext(ThemeContext);
    const [showPassword, setShowPassword] = useState(false);
    const [isLinkedInInApp, setIsLinkedInInApp] = useState(false);
    const location = useLocation();
    const navigate = useNavigate();
    const isDisabled = !password || !usernameOrEmail;

    useEffect(() => {
		const userAgent = navigator.userAgent || '';
		if (/LinkedIn/i.test(userAgent)) {
			setIsLinkedInInApp(true);
		}
	}, []);

    const handleLogin = async (event) => {
        event.preventDefault();
        try {
            console.log('[LOGIN] Submitting login request');
            const response = await api.post('/login', { password, usernameOrEmail }); //Username can also be email
            console.log('[LOGIN] Response status:', response.status, 'success:', response.data?.success);
            if (response.data?.success) {
                localStorage.setItem("algorithms", JSON.stringify(response.data?.algorithms || []));
                localStorage.setItem("connections", JSON.stringify(response.data?.connections || []));
                localStorage.setItem("connectionChats", JSON.stringify(response.data?.connectionChats || {}));
                localStorage.setItem("deepFeeds", JSON.stringify(response.data?.deepFeeds || []));
                localStorage.setItem("followedFeeds", JSON.stringify(response.data?.followedFeeds));
                localStorage.setItem("recentUpvotes", JSON.stringify(response.data?.recentUpvotes));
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
                await refreshTheme();
                const storedPath = localStorage.getItem('authRedirectPath');
                localStorage.removeItem('authRedirectPath');
                const excludedPaths = ['/login', '/join', '/register', '/welcome', '/auth', '/verify-email', '/forgot-password', '/reset-password'];
                const isExcluded = excludedPaths.some(path => storedPath?.startsWith(path));
                const stateFrom = location.state?.from;
                const isStateFromExcluded = excludedPaths.some(path => stateFrom?.startsWith(path));
                const from = (storedPath && !isExcluded) ? storedPath : (!isStateFromExcluded && stateFrom) || '/lessons';
                // Prefetch lessons queue so the feed is ready on arrival
                try {
                    const meta = JSON.parse(localStorage.getItem('lessonsFeedMeta') || 'null');
                    const cacheValid = meta?.generated_at && Date.now() - meta.generated_at < 24 * 60 * 60 * 1000;
                    if (!cacheValid) {
                        console.log('[LOGIN] Prefetching lessons queue...');
                        const lq = await api.get('/knowledge/lessons_queue');
                        const posts = Array.isArray(lq.data?.posts) ? lq.data.posts : [];
                        console.log('[LOGIN] Lessons queue returned', posts.length, 'posts');
                        if (posts.length) {
                            localStorage.setItem('lessonsFeedPosts', JSON.stringify(posts));
                            localStorage.setItem('lessonsFeedMeta', JSON.stringify({ generated_at: lq.data?.generated_at || Date.now() }));
                        }
                    } else {
                        console.log('[LOGIN] Lessons cache still valid, skipping prefetch');
                    }
                } catch (err) {
                    console.error('[LOGIN] Lessons prefetch failed:', err.message);
                }
                console.log('[LOGIN] Navigating to:', from);
                navigate(from, { replace: true });
            } else {
                console.warn('[LOGIN] Response success was falsy:', response.data);
            }
        } catch (error) {
            console.error('[LOGIN] Error:', error.response?.status, error.response?.data, error.message);
            const message = error.response?.data?.message;
            setErrorMessage(message || 'Error logging in');
            setTimeout(() => setErrorMessage(''), 5000);
            if (message && message.includes('verify your email')) {
                navigate(`/verify-email`);
            }
        }
    };

    const handleGoogleLogin = () => {
        const from = location.state?.from || location.pathname;
        localStorage.setItem('authRedirectPath', from);
        const userAgent = navigator.userAgent || '';
        const isLinkedInInApp = /LinkedIn/i.test(userAgent);
        const googleAuthUrl = `${window.location.origin}/api/auth/google`;
        if (isLinkedInInApp) {
            window.open(googleAuthUrl, '_blank', 'noopener,noreferrer');
        } else {
            window.location.href = googleAuthUrl;
        }
    };

    const togglePasswordVisibility = () => {
        setShowPassword(!showPassword);
    };

    //Store redirect path when login page loads
    useEffect(() => {
        const excludedPaths = ['/login', '/join', '/register', '/welcome', '/auth', '/verify-email', '/forgot-password', '/reset-password'];
        if (location.state?.from) {
            localStorage.setItem('authRedirectPath', location.state.from);
        } else if (document.referrer) {
            //Use referrer if no state.from is provided
            const referrerUrl = new URL(document.referrer);
            const currentUrl = new URL(window.location.href);
            //Only use referrer if it's from the same origin
            if (referrerUrl.origin === currentUrl.origin) {
                const referrerPath = referrerUrl.pathname;
                const isExcluded = excludedPaths.some(path => referrerPath.startsWith(path));
                if (!isExcluded) {
                    localStorage.setItem('authRedirectPath', referrerPath);
                } else {
                    localStorage.removeItem('authRedirectPath');
                }
            }
        } else {
            // No state or referrer — clear any stale stored path
            const storedPath = localStorage.getItem('authRedirectPath');
            if (storedPath) {
                const isExcluded = excludedPaths.some(path => storedPath.startsWith(path));
                if (isExcluded) localStorage.removeItem('authRedirectPath');
            }
        }
    }, [location.state]);

    //Helps with autofill
    useEffect(() => {
        const usernameInput = document.querySelector('input[name="username"]');
        const passwordInput = document.querySelector('input[name="password"]');
        setTimeout(() => {
            if (usernameInput?.value && !usernameOrEmail) setUsernameOrEmail(usernameInput.value);
            if (passwordInput?.value && !password) setPassword(passwordInput.value);
        }, 300);
    }, []);

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        if (params.get('error') === 'auth_failed') {
            setErrorMessage('Google authentication failed. Please try again.');
        }
    }, [location]);

    document.title = "Login";
    return (
        <div className="authentication-container">
            <Link to="/welcome">
                <p className="welcome-text pointer">Welcome to Thoughtfeed</p>
            </Link>
            <div className="authentication-box">
                <div className="login-register">
                    <p className="large-text">Login</p>
                    <Link to="/join">
                        <p className="link">Join</p>
                    </Link>
                </div>
                <p className="error-message">{errorMessage}</p>
                {isLinkedInInApp ? (
                    <div className="tiny-text">
                        Google sign-in is not supported inside LinkedIn. Please open this page in your browser to continue.
                    </div>
                ) : (
                    <button type="button" onClick={handleGoogleLogin} className="google-oauth-button" style={{ width: '100%' }}>
                        <FcGoogle size={20} />
                        <span>Login with Google</span>
                    </button>
                )}
                <div className="divider-container">
                    <div className="divider-line" />
                    <span className="divider-text">or</span>
                    <div className="divider-line" />
                </div>
                <form method="post" autoComplete="on" onSubmit={handleLogin}>
                    <input
                        className="authentication-input-box"
                        name="username"
                        autoComplete="username"
                        placeholder="Username or email"
                        required
                        value={usernameOrEmail}
                        onChange={(e) => {
                            const input = e.target.value;
                            if (input.length <= 320) {
                                setUsernameOrEmail(input);
                                setErrorMessage('');
                            } else {
                                setErrorMessage('Cannot exceed 320 characters');
                            }
                        }}
                    />
                    <div className="password-container">
                        <input
                            type={showPassword ? "text" : "password"}
                            className="authentication-input-box"
                            name="password"
                            autoComplete="current-password"
                            placeholder="Password"
                            required
                            value={password}
                            onChange={(e) => {
                                const input = e.target.value;
                                if (input.length <= 50) {
                                    setPassword(input);
                                    setErrorMessage('');
                                } else {
                                    setErrorMessage('Password cannot exceed 50 characters');
                                }
                            }}
                        />
                        <button type="button" className="small-icon" onClick={togglePasswordVisibility} title={showPassword ? "Hide password" : "Show password"}>
                            {showPassword ? <FaEyeSlash /> : <FaEye />}
                        </button>
                    </div>
                    <input className={`submit${isDisabled ? ' disabled' : ''}`} disabled={isDisabled} type="submit" value="Login" />
                    <Link to="/forgot-password">
                        <p className="small-text underline">Forgot password?</p>
                    </Link>
                </form>
            </div>
        </div>
    );
}

export default Login;