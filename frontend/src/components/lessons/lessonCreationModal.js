import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import api from '../../api';
import ReactDOM from 'react-dom';
import '../../css/modal.css';

const LessonCreationModal = ({ isOpen, onClose, feedId, channelId, feedName, channelName, urlPrefix }) => {
    const [prompt, setPrompt] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    if (!isOpen) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!prompt.trim()) return;
        setLoading(true);
        setError('');
        try {
            const { data } = await api.post('/generate_lesson', {
                prompt: prompt.trim(),
                feed_id: feedId,
                channel_id: channelId
            });
            if (data.success) {
                setPrompt('');
                onClose();
                localStorage.removeItem('lessonsFeedMeta');
                queryClient.invalidateQueries({ queryKey: ['lessonsFeed'] });
                navigate('/lessons');
            } else {
                setError(data.error || 'Failed to create lesson');
            }
        } catch (err) {
            setError(err.response?.data?.error || 'Failed to create lesson. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    return ReactDOM.createPortal(
        <div className="confirm-modal-overlay" onClick={onClose}>
            <div className="confirm-modal-content" onClick={(e) => e.stopPropagation()}>
                <h3 className="confirm-modal-title">Create a lesson</h3>
                <form onSubmit={handleSubmit}>
                    <textarea
                        className="name-modal-input"
                        placeholder="What do you want to learn?"
                        value={prompt}
                        onChange={(e) => {
                            if (e.target.value.length <= 500) {
                                setPrompt(e.target.value);
                                setError('');
                            }
                        }}
                        rows={3}
                        disabled={loading}
                        autoFocus
                        style={{ resize: 'vertical', fontFamily: 'inherit' }}
                    />
                    {error && <p className="name-modal-error">{error}</p>}
                    <div className="confirm-modal-buttons">
                        <button type="button" className="confirm-modal-cancel" onClick={onClose} disabled={loading}>
                            Cancel
                        </button>
                        <button type="submit" className="confirm-modal-confirm" disabled={loading || !prompt.trim()}>
                            {loading ? 'Creating...' : 'Create lesson'}
                        </button>
                    </div>
                </form>
            </div>
        </div>,
        document.body
    );
};

export default LessonCreationModal;
