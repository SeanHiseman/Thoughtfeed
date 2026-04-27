import api from '../api';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useContext, useEffect, useState } from 'react';
import { FaEye, FaEyeSlash } from 'react-icons/fa';
import { FcGoogle } from 'react-icons/fc';
import { ThemeContext } from '../themeProvider';
import { ValidateEmail } from '../functions/validateEmail';
import { ValidateTextInput } from '../functions/validateTextInput';
import '../css/authentication.css';

const EXCLUDED_PATHS = ['/login', '/join', '/register', '/welcome', '/auth', '/verify-email', '/forgot-password', '/reset-password', '/onboarding'];

const AuthCard = ({ initialTab = 'login' }) => {
    // Auth
    const [authError, setAuthError] = useState('');
    const [authLoading, setAuthLoading] = useState(false);
    const [authTab, setAuthTab] = useState(initialTab);
    // Login
    const [loginPassword, setLoginPassword] = useState('');
    const [loginShowPassword, setLoginShowPassword] = useState(false);
    const [usernameOrEmail, setUsernameOrEmail] = useState('');
    // Join
    const [confirmPassword, setConfirmPassword] = useState('');
    const [email, setEmail] = useState('');
    const [joinPassword, setJoinPassword] = useState('');
    const [joinShowConfirmPassword, setJoinShowConfirmPassword] = useState(false);
    const [joinShowPassword, setJoinShowPassword] = useState(false);
    const [username, setUsername] = useState('');

    const { refreshTheme } = useContext(ThemeContext);
    const location = useLocation();
    const navigate = useNavigate();

    const joinDisabled = authLoading || !confirmPassword || !email || !username || !joinPassword || joinPassword !== confirmPassword || Boolean(authError);
    const loginDisabled = authLoading || !loginPassword || !usernameOrEmail;

    // Store redirect path for post-login navigation
    useEffect(() => {
        if (location.state?.from) {
            localStorage.setItem('authRedirectPath', location.state.from);
        } else if (document.referrer) {
            try {
                const referrerPath = new URL(document.referrer).pathname;
                const isExcluded = EXCLUDED_PATHS.some(p => referrerPath.startsWith(p));
                if (new URL(document.referrer).origin === window.location.origin && !isExcluded) {
                    localStorage.setItem('authRedirectPath', referrerPath);
                }
            } catch {}
        }
    }, [location.state]);

    // Check for Google OAuth error in URL
    useEffect(() => {
        const params = new URLSearchParams(location.search);
        if (params.get('error') === 'auth_failed') {
            setAuthError('Google authentication failed. Please try again.');
        }
    }, [location.search]);

    const switchTab = (tab) => {
        setAuthError('');
        setAuthTab(tab);
    };

    const handleGoogleAuth = () => {
        const suffix = authTab === 'join' ? '?origin=join' : '';
        const from = location.state?.from || location.pathname;
        localStorage.setItem('authRedirectPath', from);
        window.location.href = `${window.location.origin}/api/auth/google${suffix}`;
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        setAuthLoading(true);
        setAuthError('');
        try {
            const response = await api.post('/login', { password: loginPassword, usernameOrEmail });
            if (response.data?.success) {
                localStorage.setItem("algorithms", JSON.stringify(response.data?.algorithms || []));
                localStorage.setItem("connectionChats", JSON.stringify(response.data?.connectionChats || {}));
                localStorage.setItem("connections", JSON.stringify(response.data?.connections || []));
                localStorage.setItem("deepFeeds", JSON.stringify(response.data?.deepFeeds || []));
                const deepFeedContentsMap = response.data?.deepFeedContentsMap || {};
                for (const [id, contents] of Object.entries(deepFeedContentsMap)) {
                    localStorage.setItem(`deepFeedContents_${id}`, JSON.stringify(contents));
                }
                localStorage.setItem("followedFeeds", JSON.stringify(response.data?.followedFeeds));
                localStorage.setItem("recentUpvotes", JSON.stringify(response.data?.recentUpvotes));
                localStorage.setItem("savedChannels", JSON.stringify(response.data?.savedChannels || []));
                localStorage.setItem("user", JSON.stringify(response.data?.user));
                const feedChannels = response.data?.feedChannels || {};
                Object.keys(feedChannels).forEach(feedId => {
                    localStorage.setItem(`feedChannels_${feedId}`, JSON.stringify(feedChannels[feedId]));
                });
                localStorage.setItem('feedChannelViews', JSON.stringify(response.data?.channelViews || {}));
                await refreshTheme();
                if (!response.data?.user?.has_onboarded) {
                    navigate('/onboarding');
                    return;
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
                const storedPath = localStorage.getItem('authRedirectPath');
                localStorage.removeItem('authRedirectPath');
                const isExcluded = EXCLUDED_PATHS.some(p => storedPath?.startsWith(p));
                const stateFrom = location.state?.from;
                const isStateFromExcluded = EXCLUDED_PATHS.some(p => stateFrom?.startsWith(p));
                const dest = (storedPath && !isExcluded) ? storedPath : (!isStateFromExcluded && stateFrom) || '/lessons';
                navigate(dest, { replace: true });
            }
        } catch (err) {
            const message = err.response?.data?.message;
            setAuthError(message || 'Error logging in');
            if (message?.includes('verify your email')) navigate('/verify-email');
        } finally {
            setAuthLoading(false);
        }
    };

    const handleJoin = async (e) => {
        e.preventDefault();
        const emailResult = ValidateEmail(email);
        if (!emailResult.valid) { setAuthError(emailResult.error); return; }
        setAuthLoading(true);
        setAuthError('');
        try {
            const response = await api.post('/join', { email, password: joinPassword, username });
            if (response.data?.success) navigate('/verify-email');
        } catch (err) {
            const status = err.response?.status;
            const data = err.response?.data;
            if (status === 409) setAuthError(data?.message);
            else if (status === 400) {
                if (data?.field === 'username') setAuthError(`Username: ${data.message}`);
                else if (data?.field === 'email') setAuthError(`Email: ${data.message}`);
                else setAuthError(data?.message || 'Invalid input');
            } else {
                setAuthError('Joining failed, please try again');
            }
        } finally {
            setAuthLoading(false);
        }
    };

    return (
        <div className="auth-card">
            <div className="auth-tabs">
                <button className={authTab === 'login' ? 'auth-tab active' : 'auth-tab'} onClick={() => switchTab('login')} type="button">Login</button>
                <button className={authTab === 'join' ? 'auth-tab active' : 'auth-tab'} onClick={() => switchTab('join')} type="button">Join</button>
            </div>

            <button className="google-oauth-button" onClick={handleGoogleAuth} type="button">
                <FcGoogle size={18} />
                <span>{authTab === 'login' ? 'Login with Google' : 'Join with Google'}</span>
            </button>

            <div className="divider-container">
                <div className="divider-line" />
                <span className="divider-text">or</span>
                <div className="divider-line" />
            </div>

            {authError && <p className="error-message">{authError}</p>}

            {authTab === 'login' ? (
                <form autoComplete="on" method="post" onSubmit={handleLogin}>
                    <input
                        autoComplete="username"
                        className="authentication-input-box"
                        name="username"
                        onChange={e => {
                            if (e.target.value.length <= 320) { setUsernameOrEmail(e.target.value); setAuthError(''); }
                            else setAuthError('Cannot exceed 320 characters');
                        }}
                        placeholder="Username or email"
                        required
                        value={usernameOrEmail}
                    />
                    <div className="password-container">
                        <input
                            autoComplete="current-password"
                            className="authentication-input-box"
                            name="password"
                            onChange={e => {
                                if (e.target.value.length <= 50) { setLoginPassword(e.target.value); setAuthError(''); }
                                else setAuthError('Password cannot exceed 50 characters');
                            }}
                            placeholder="Password"
                            required
                            type={loginShowPassword ? 'text' : 'password'}
                            value={loginPassword}
                        />
                        <button className="small-icon" onClick={() => setLoginShowPassword(v => !v)} title={loginShowPassword ? 'Hide password' : 'Show password'} type="button">
                            {loginShowPassword ? <FaEyeSlash /> : <FaEye />}
                        </button>
                    </div>
                    <input className={`submit${loginDisabled ? ' disabled' : ''}`} disabled={loginDisabled} type="submit" value={authLoading ? 'Logging in...' : 'Login'} />
                    <Link to="/forgot-password"><p className="small-text underline auth-card-footer-link">Forgot password?</p></Link>
                </form>
            ) : (
                <form method="post" onSubmit={handleJoin}>
                    <input
                        className="authentication-input-box"
                        name="username"
                        onChange={e => {
                            const v = e.target.value;
                            if (v.length <= 32) {
                                setUsername(v);
                                if (v) {
                                    const r = ValidateTextInput(v, 3, 32);
                                    setAuthError(r.valid ? '' : r.error);
                                } else setAuthError('');
                            } else setAuthError('Username cannot exceed 32 characters');
                        }}
                        placeholder="Username"
                        required
                        value={username}
                    />
                    <input
                        className="authentication-input-box"
                        name="email"
                        onChange={e => {
                            if (e.target.value.length <= 320) { setEmail(e.target.value); setAuthError(''); }
                            else setAuthError('Email cannot exceed 320 characters');
                        }}
                        placeholder="Email"
                        required
                        type="email"
                        value={email}
                    />
                    <div className="password-container">
                        <input
                            className="authentication-input-box"
                            name="password"
                            onChange={e => {
                                const v = e.target.value;
                                if (v.length <= 50) {
                                    setJoinPassword(v);
                                    if (confirmPassword && v !== confirmPassword) setAuthError('Passwords do not match');
                                    else if (confirmPassword && v === confirmPassword) setAuthError('');
                                } else setAuthError('Password cannot exceed 50 characters');
                            }}
                            placeholder="Password"
                            required
                            type={joinShowPassword ? 'text' : 'password'}
                            value={joinPassword}
                        />
                        <button className="small-icon" onClick={() => setJoinShowPassword(v => !v)} title={joinShowPassword ? 'Hide password' : 'Show password'} type="button">
                            {joinShowPassword ? <FaEyeSlash /> : <FaEye />}
                        </button>
                    </div>
                    <div className="password-container">
                        <input
                            className="authentication-input-box"
                            name="confirm-password"
                            onChange={e => {
                                const v = e.target.value;
                                if (v.length <= 50) {
                                    setConfirmPassword(v);
                                    if (joinPassword && v !== joinPassword) setAuthError('Passwords do not match');
                                    else if (joinPassword && v === joinPassword) setAuthError('');
                                } else setAuthError('Password cannot exceed 50 characters');
                            }}
                            placeholder="Re-enter password"
                            required
                            type={joinShowConfirmPassword ? 'text' : 'password'}
                            value={confirmPassword}
                        />
                        <button className="small-icon" onClick={() => setJoinShowConfirmPassword(v => !v)} title={joinShowConfirmPassword ? 'Hide password' : 'Show password'} type="button">
                            {joinShowConfirmPassword ? <FaEyeSlash /> : <FaEye />}
                        </button>
                    </div>
                    <input className={`submit${joinDisabled ? ' disabled' : ''}`} disabled={joinDisabled} type="submit" value={authLoading ? 'Joining...' : 'Join'} />
                </form>
            )}
        </div>
    );
};

export default AuthCard;
