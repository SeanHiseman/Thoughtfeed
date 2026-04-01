import api from '../../api';
import '../../css/modal.css';
import { FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';

const LessonCreationModal = ({ isOpen, onClose, feedId, channelId, feedName, channelName, urlPrefix }) => {
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [prompt, setPrompt] = useState('');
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
        <div className="modal-backdrop" onClick={onClose}>
            <div className="modal-panel" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">Create a lesson</h3>
                    <button className="modal-x" onClick={onClose}><FaTimes /></button>
                </div>
                <form onSubmit={handleSubmit}>
                    <div className="modal-body">
                        <textarea
                            autoFocus
                            className="modal-input"
                            disabled={loading}
                            onChange={e => {
                                if (e.target.value.length <= 500) {
                                    setPrompt(e.target.value);
                                    setError('');
                                }
                            }}
                            placeholder="What do you want to learn?"
                            rows={3}
                            value={prompt}
                        />
                        {error && <p className="modal-error">{error}</p>}
                    </div>
                    <div className="modal-foot">
                        <button className="modal-btn modal-btn-ghost" disabled={loading} onClick={onClose} type="button">
                            Cancel
                        </button>
                        <button className="modal-btn modal-btn-primary" disabled={loading || !prompt.trim()} type="submit">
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
