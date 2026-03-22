import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import api from '../../api';
import ReactDOM from 'react-dom';
import '../../css/modal.css';

const LessonCreationModal = ({ isOpen, onClose, feedId, channelId, feedName, channelName, urlPrefix }) => {
    const [prompt, setPrompt] = useState('');
    const [difficulty, setDifficulty] = useState('Intermediate');
    const [lessonLength, setLessonLength] = useState('Medium');
    const [sectionLength, setSectionLength] = useState('Medium');
    const [courseLength, setCourseLength] = useState('Medium');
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
                difficulty,
                lessonLength,
                sectionLength,
                courseLength,
                feed_id: feedId,
                channel_id: channelId
            });
            if (data.success) {
                setPrompt('');
                onClose();
                localStorage.removeItem('lessonsFeedPosts');
                queryClient.invalidateQueries({ queryKey: ['deepFeedPosts', 'lessons'] });
                navigate('/lessons');
            } else {
                setError(data.error || 'Failed to generate lesson');
            }
        } catch (err) {
            setError(err.response?.data?.error || 'Failed to generate lesson. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    return ReactDOM.createPortal(
        <div className="confirm-modal-overlay" onClick={onClose}>
            <div className="confirm-modal-content" onClick={(e) => e.stopPropagation()}>
                <h3 className="confirm-modal-title">Create a course</h3>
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
                    <div style={{ display: 'flex', gap: '12px', margin: '12px 0', flexWrap: 'wrap' }}>
                        <div style={{ flex: '1 1 45%', minWidth: '120px' }}>
                            <label className="small-text faded-text" style={{ display: 'block', marginBottom: '4px' }}>Difficulty</label>
                            <select
                                className="name-modal-input"
                                value={difficulty}
                                onChange={(e) => setDifficulty(e.target.value)}
                                disabled={loading}
                                style={{ width: '100%', padding: '8px' }}
                            >
                                <option value="Beginner">Beginner</option>
                                <option value="Intermediate">Intermediate</option>
                                <option value="Advanced">Advanced</option>
                            </select>
                        </div>
                        <div style={{ flex: '1 1 45%', minWidth: '120px' }}>
                            <label className="small-text faded-text" style={{ display: 'block', marginBottom: '4px' }}>Lesson length</label>
                            <select
                                className="name-modal-input"
                                value={lessonLength}
                                onChange={(e) => setLessonLength(e.target.value)}
                                disabled={loading}
                                style={{ width: '100%', padding: '8px' }}
                            >
                                <option value="Short">Short (3 sections)</option>
                                <option value="Medium">Medium (5 sections)</option>
                                <option value="Long">Long (8 sections)</option>
                            </select>
                        </div>
                        <div style={{ flex: '1 1 45%', minWidth: '120px' }}>
                            <label className="small-text faded-text" style={{ display: 'block', marginBottom: '4px' }}>Section detail</label>
                            <select
                                className="name-modal-input"
                                value={sectionLength}
                                onChange={(e) => setSectionLength(e.target.value)}
                                disabled={loading}
                                style={{ width: '100%', padding: '8px' }}
                            >
                                <option value="Short">Short (1-2 paragraphs)</option>
                                <option value="Medium">Medium (2-3 paragraphs)</option>
                                <option value="Long">Long (3-5 paragraphs)</option>
                            </select>
                        </div>
                        <div style={{ flex: '1 1 45%', minWidth: '120px' }}>
                            <label className="small-text faded-text" style={{ display: 'block', marginBottom: '4px' }}>Course parts</label>
                            <select
                                className="name-modal-input"
                                value={courseLength}
                                onChange={(e) => setCourseLength(e.target.value)}
                                disabled={loading}
                                style={{ width: '100%', padding: '8px' }}
                            >
                                <option value="Short">Short (3 parts)</option>
                                <option value="Medium">Medium (5 parts)</option>
                                <option value="Long">Long (8 parts)</option>
                            </select>
                        </div>
                    </div>
                    {error && <p className="name-modal-error">{error}</p>}
                    <div className="confirm-modal-buttons">
                        <button type="button" className="confirm-modal-cancel" onClick={onClose} disabled={loading}>
                            Cancel
                        </button>
                        <button type="submit" className="confirm-modal-confirm" disabled={loading || !prompt.trim()}>
                            {loading ? 'Generating...' : 'Generate course'}
                        </button>
                    </div>
                </form>
            </div>
        </div>,
        document.body
    );
};

export default LessonCreationModal;
