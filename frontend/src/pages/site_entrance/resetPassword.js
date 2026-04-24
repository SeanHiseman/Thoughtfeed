import api from '../../api';
import { Link, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import '../../css/authentication.css';
import '../../css/welcome.css';

const ResetPassword = () => {
    const [confirmPassword, setConfirmPassword] = useState('');
    const [message, setMessage] = useState('');
    const [password, setPassword] = useState('');
    const location = useLocation();
    const token = new URLSearchParams(location.search).get('token');
    const isDisabled = !password || !confirmPassword || password !== confirmPassword;

    useEffect(() => { document.title = 'Reset Password'; }, []);

    const handleSubmit = async event => {
        event.preventDefault();
        try {
            const { data } = await api.post('/reset-password', { password, token });
            setMessage(data?.message);
        } catch (error) {
            setMessage(
                error.response?.status === 400
                    ? error.response?.data?.message
                    : 'Failed to reset password. Please try again.'
            );
        }
    };

    return (
        <>
            <div className="welcome-grid-bg" />
            <div className="auth-page-container">
            <div className="auth-card">
                <p className="auth-card-title">Set new password</p>
                {message && <p className="error-message">{message}</p>}
                <form onSubmit={handleSubmit}>
                    <input
                        className="authentication-input-box"
                        name="password"
                        placeholder="New password"
                        required
                        type="password"
                        value={password}
                        onChange={e => {
                            if (e.target.value.length <= 50) { setPassword(e.target.value); setMessage(''); }
                            else setMessage('Password cannot exceed 50 characters');
                        }}
                    />
                    <input
                        className="authentication-input-box"
                        name="confirmPassword"
                        placeholder="Confirm new password"
                        required
                        type="password"
                        value={confirmPassword}
                        onChange={e => {
                            if (e.target.value.length <= 50) {
                                setConfirmPassword(e.target.value);
                                if (password && e.target.value !== password) setMessage('Passwords do not match');
                                else setMessage('');
                            } else setMessage('Password cannot exceed 50 characters');
                        }}
                    />
                    <input className={`submit${isDisabled ? ' disabled' : ''}`} disabled={isDisabled} title={message} type="submit" value="Reset Password" />
                </form>
                <Link to="/login"><p className="small-text underline auth-card-footer-link">Back to Login</p></Link>
            </div>
        </div>
        </>
    );
};

export default ResetPassword;
