import api from '../../api';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { ValidateEmail } from '../../functions/validateEmail';
import '../../css/authentication.css';

const EmailVerification = () => {
    const [email, setEmail] = useState('');
    const [emailError, setEmailError] = useState('');
    const [message, setMessage] = useState('');
    const [searchParams] = useSearchParams();
    const [showTempMessage, setShowTempMessage] = useState(false);
    const [status, setStatus] = useState('verifying');
    const navigate = useNavigate();

    useEffect(() => {
        document.title = 'Email Verification';
        const verifyEmail = async () => {
            const token = searchParams.get('token');
            if (!token) {
                setStatus('pending');
                setMessage('Email verification sent.');
                return;
            }
            try {
                const response = await api.get(`/verify-email?token=${token}`);
                setStatus('success');
                setMessage(response.data?.message);
                if (response.data?.success) {
                    localStorage.setItem('user', JSON.stringify(response.data?.user));
                }
                setTimeout(() => navigate('/profile-setup'), 3000);
            } catch (error) {
                setStatus('error');
                setMessage(error.response?.data?.message || 'Verification failed');
            }
        };
        verifyEmail();
    }, [navigate, searchParams]);

    const handleResend = async (event) => {
        event.preventDefault();
        try {
            const response = await api.post('/resend-verification', { email });
            setStatus('info');
            setMessage(response.data?.message);
            setShowTempMessage(true);
            setTimeout(() => setShowTempMessage(false), 5000);
        } catch (error) {
            const msg = error.response?.status === 429
                ? (error.response.data || 'Resend failed')
                : (error.response?.data?.message || 'Resend failed');
            setStatus('error');
            setMessage(msg);
            setShowTempMessage(true);
            setTimeout(() => setShowTempMessage(false), 5000);
        }
    };

    return (
        <div className="auth-page-container">
            <div className="auth-card">
                <p className="auth-card-title">Email Verification</p>
                <p className="auth-card-subtitle">Check your email, including spam, for a verification link</p>

                {status === 'verifying' && (
                    <div style={{ textAlign: 'center', marginBottom: 16 }}>
                        <p className="auth-card-message">Verifying your email...</p>
                        <div className="spinner" />
                    </div>
                )}
                {status === 'success' && (
                    <div style={{ textAlign: 'center', marginBottom: 16 }}>
                        <p className="success-message">{message}</p>
                        <p className="small-text faded-text">Logging you in...</p>
                    </div>
                )}
                {status === 'error' && (
                    <div style={{ textAlign: 'center', marginBottom: 16 }}>
                        <p className="error-message">{message}</p>
                        <button className="submit" onClick={() => navigate('/login')}>Go to Login</button>
                    </div>
                )}
                {showTempMessage && <p className="auth-card-message">{message}</p>}

                <form onSubmit={handleResend}>
                    <p className="error-message">{emailError}</p>
                    <input
                        className="authentication-input-box"
                        name="email"
                        placeholder="Your email"
                        required
                        value={email}
                        onChange={e => {
                            setEmail(e.target.value);
                            const { valid, error } = ValidateEmail(e.target.value);
                            setEmailError(valid ? '' : error);
                        }}
                        onBlur={e => {
                            if (e.target.value) {
                                const { valid, error } = ValidateEmail(e.target.value);
                                setEmailError(valid ? '' : error);
                            }
                        }}
                    />
                    <button className="submit" type="submit" disabled={!email || emailError}>Resend Verification Email</button>
                </form>
                <Link to="/login"><p className="small-text underline auth-card-footer-link">Back to Login</p></Link>
            </div>
        </div>
    );
};

export default EmailVerification;
