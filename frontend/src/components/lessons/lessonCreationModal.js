import api from '../../api';
import '../../css/modal.css';
import { FaPaperclip, FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';

const LessonCreationModal = ({ isOpen, onClose, feedId, channelId, feedName, channelName, urlPrefix }) => {
    const attachInputRef = useRef(null);
    const [attachment, setAttachment] = useState(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [prompt, setPrompt] = useState('');
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    if (!isOpen) return null;

    const handleClose = () => {
        setAttachment(null);
        setError('');
        setPrompt('');
        onClose();
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!prompt.trim()) return;
        setLoading(true);
        setError('');
        try {
            const form = new FormData();
            form.append('prompt', prompt.trim());
            form.append('feed_id', feedId);
            form.append('channel_id', channelId);
            if (attachment) form.append('attachment', attachment);
            const { data } = await api.post('/generate_lesson', form, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            if (data.success) {
                handleClose();
                queryClient.invalidateQueries({ queryKey: ['posts', channelId] });
                navigate(`/${urlPrefix}/${feedName}/${channelName}/${data.post_id}`);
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
        <div className="modal-backdrop" onClick={handleClose}>
            <div className="modal-panel" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">Create lesson</h3>
                    <button className="modal-x" onClick={handleClose}><FaTimes /></button>
                </div>
                <form onSubmit={handleSubmit}>
                    <div className="modal-body">
                        <label className="modal-label">Description</label>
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
                            placeholder="Describe the lesson to create..."
                            rows={3}
                            value={prompt}
                        />
                        <label className="modal-label">Materials (optional)</label>
                        <input
                            ref={attachInputRef}
                            type="file"
                            accept="application/pdf,image/png,image/jpeg,image/webp"
                            hidden
                            onChange={e => setAttachment(e.target.files[0] || null)}
                        />
                        <button
                            className="modal-btn modal-btn-ghost"
                            disabled={loading}
                            onClick={() => attachInputRef.current?.click()}
                            type="button"
                        >
                            <FaPaperclip style={{ marginRight: 6 }} />
                            {attachment ? attachment.name.slice(0, 20) + (attachment.name.length > 20 ? '...' : '') : 'Attach PDF or image'}
                        </button>
                        {error && <p className="modal-error">{error}</p>}
                    </div>
                    <div className="modal-foot">
                        <button className="modal-btn modal-btn-ghost" disabled={loading} onClick={handleClose} type="button">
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
