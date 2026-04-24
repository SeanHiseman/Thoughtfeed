import api from '../../api';
import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { ValidateEmail } from '../../functions/validateEmail';
import '../../css/authentication.css';
import '../../css/welcome.css';

const ForgotPassword = () => {
    const [email, setEmail] = useState('');
    const [emailError, setEmailError] = useState('');
    const [message, setMessage] = useState('');
    const isDisabled = !email || emailError;

    useEffect(() => { document.title = 'Forgot Password'; }, []);

    const handleSubmit = async event => {
        event.preventDefault();
        try {
            await api.post('/forgot-password', { email });
            setMessage(`Password reset sent to ${email}.`);
        } catch (error) {
            setMessage(error.response?.data?.message || 'Failed to send reset instructions. Please try again.');
        }
    };

    return (
        <>
            <div className="welcome-grid-bg" />
            <div className="auth-page-container">
            <div className="auth-card">
                <p className="auth-card-title">Forgot password</p>
                <p className="auth-card-subtitle">Enter your email and we'll send you a reset link</p>
                {(message || emailError) && <p className="error-message">{message || emailError}</p>}
                <form onSubmit={handleSubmit}>
                    <input
                        className="authentication-input-box"
                        name="email"
                        placeholder="Email address"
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
                    <input className={`submit${isDisabled ? ' disabled' : ''}`} disabled={isDisabled} type="submit" value="Send Reset Link" />
                </form>
                <Link to="/login"><p className="small-text underline auth-card-footer-link">Back to Login</p></Link>
            </div>
        </div>
        </>
    );
};

export default ForgotPassword;
