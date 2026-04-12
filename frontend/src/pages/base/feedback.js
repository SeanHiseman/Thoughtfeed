import api from '../../api';
import { AuthContext } from '../../components/authContext';
import { Link } from 'react-router-dom';
import { useContext, useState } from 'react';
import { ValidateTextInput } from '../../functions/validateTextInput';
import '../../css/authentication.css';

const Feedback = () => {
    const { isAuthenticated, user } = useContext(AuthContext);
    const [error, setError] = useState('');
    const [messageText, setMessageText] = useState('');
    const [responseMessage, setResponseMessage] = useState('');
    const messageCheck = ValidateTextInput(messageText, 10, 5000, false);
    const isDisabled = !messageText || !messageCheck.valid || !isAuthenticated;

    const handleSubmit = async event => {
        event.preventDefault();
        try {
            if (!isAuthenticated) return;
            await api.post('/feedback', { isDeletion: false, message: messageText, userId: user?.user_id });
            setResponseMessage('Thank you for your feedback!');
            setTimeout(() => setResponseMessage(''), 5000);
            setError('');
            setMessageText('');
        } catch (err) {
            setResponseMessage('');
            setError(err.response?.data?.message || 'Failed to submit feedback.');
        }
    };

    return (
        <div className="auth-page-container">
            <div className="auth-card">
                <p className="auth-card-title">Feedback</p>
                <p className="auth-card-subtitle">Let us know how to improve</p>
                {(error || responseMessage || messageCheck.error) && (
                    <p className="error-message">{error || responseMessage || messageCheck.error}</p>
                )}
                <form onSubmit={handleSubmit}>
                    <textarea
                        className="form-textarea"
                        onChange={e => setMessageText(e.target.value)}
                        placeholder="Your feedback..."
                        value={messageText}
                    />
                    <input className={`submit${isDisabled ? ' disabled' : ''}`} disabled={isDisabled} type="submit" value="Send Feedback" />
                </form>
                <Link to={-1}><p className="small-text underline auth-card-footer-link">Back</p></Link>
            </div>
        </div>
    );
};

export default Feedback;
