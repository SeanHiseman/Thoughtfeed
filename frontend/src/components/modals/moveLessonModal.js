import api from '../../api';
import { FaPlus, FaSearch, FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import '../../css/modal.css';

const MoveLessonModal = ({ isOpen, onClose, onMoved, post }) => {
    const [channels, setChannels] = useState([]);
    const [creatingSubject, setCreatingSubject] = useState(false);
    const [error, setError] = useState('');
    const [moving, setMoving] = useState(false);
    const [newSubjectName, setNewSubjectName] = useState('');
    const [search, setSearch] = useState('');
    const [selectedChannel, setSelectedChannel] = useState(null);
    const [selectedSubject, setSelectedSubject] = useState(null);
    const [subjects, setSubjects] = useState([]);
    const [subjectsLoaded, setSubjectsLoaded] = useState(false);
    const debounceRef = useRef(null);

    // Search subjects
    useEffect(() => {
        if (!search.trim()) { setSubjects([]); setSubjectsLoaded(false); return; }
        setSubjectsLoaded(false);
        clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(async () => {
            try {
                const res = await api.post('/explore_feeds', { search: search.trim(), subjectsOnly: true, limit: 20 });
                setSubjects(res.data?.feeds || []);
                setSubjectsLoaded(true);
            } catch {}
        }, 300);
        return () => clearTimeout(debounceRef.current);
    }, [search]);

    // Fetch topics when a subject is selected
    useEffect(() => {
        if (!selectedSubject) { setChannels([]); setSelectedChannel(null); return; }
        const fetchChannels = async () => {
            try {
                const res = await api.get(`/get_feed_channels/${selectedSubject.feed_id}`);
                const chs = res.data?.channels || [];
                setChannels(chs);
                const main = chs.find(c => c.channel_name === 'Main');
                if (main) setSelectedChannel(main);
            } catch {}
        };
        fetchChannels();
    }, [selectedSubject]);

    const handleCreateSubject = useCallback(async () => {
        const name = newSubjectName.trim() || search.trim();
        if (!name || moving) return;
        setMoving(true);
        setError('');
        try {
            const formData = new FormData();
            formData.append('feedName', name);
            formData.append('isGroup', 'true');
            formData.append('type', 'public');
            formData.append('autoGenerateTopics', 'true');
            formData.append('viewerFeedId', JSON.parse(localStorage.getItem('user') || '{}')?.viewer_id || '');
            const createRes = await api.post('/create_feed', formData);
            if (!createRes.data?.success) {
                setError(createRes.data?.message || 'Failed to create subject');
                setMoving(false);
                return;
            }
            const newFeed = createRes.data.feed;
            const topicChannels = createRes.data.topicChannels || [];
            // Select Main or first topic
            const main = topicChannels.find(c => c.channel_name === 'Main') || topicChannels[0];
            // Now move the lesson
            const moveRes = await api.post('/move_lesson', {
                postId: post.post_id,
                targetFeedId: newFeed.feed_id,
                targetChannelId: main?.channel_id
            });
            if (moveRes.data?.success) {
                if (onMoved) onMoved(moveRes.data);
                onClose();
            } else {
                setError(moveRes.data?.message || 'Failed to move lesson');
            }
        } catch (err) {
            setError(err.response?.data?.message || 'Error creating subject');
        } finally {
            setMoving(false);
        }
    }, [newSubjectName, search, moving, post.post_id, onMoved, onClose]);

    const handleMove = useCallback(async () => {
        if (!selectedSubject || !selectedChannel || moving) return;
        setMoving(true);
        setError('');
        try {
            const res = await api.post('/move_lesson', {
                postId: post.post_id,
                targetFeedId: selectedSubject.feed_id,
                targetChannelId: selectedChannel.channel_id
            });
            if (res.data?.success) {
                if (onMoved) onMoved(res.data);
                onClose();
            } else {
                setError(res.data?.message || 'Failed to move lesson');
            }
        } catch (err) {
            setError(err.response?.data?.message || 'Error moving lesson');
        } finally {
            setMoving(false);
        }
    }, [selectedSubject, selectedChannel, moving, post.post_id, onMoved, onClose]);

    if (!isOpen) return null;

    const isSameLocation = selectedSubject?.feed_id === post.feed_id && selectedChannel?.channel_id === post.channel_id;
    const showCreateOption = subjectsLoaded && search.trim() && !selectedSubject;

    return ReactDOM.createPortal(
        <div className="modal-backdrop" onClick={onClose}>
            <div className="modal-panel" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">Move lesson</h3>
                    <button className="modal-x" onClick={onClose}><FaTimes /></button>
                </div>
                <div className="modal-body">
                    <p className="modal-text" style={{ marginBottom: '12px' }}>
                        Move "<strong>{post.title || 'Untitled'}</strong>" to a different subject or topic.
                    </p>

                    {!creatingSubject ? (
                        <>
                            <div style={{ position: 'relative', marginBottom: '12px' }}>
                                <FaSearch style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--light)', fontSize: '12px' }} />
                                <input
                                    className="modal-input"
                                    onChange={e => { setSearch(e.target.value); setSelectedSubject(null); setChannels([]); }}
                                    placeholder="Search subjects..."
                                    style={{ paddingLeft: '30px' }}
                                    value={search}
                                />
                            </div>

                            {subjects.length > 0 && !selectedSubject && (
                                <div className="modal-list" style={{ maxHeight: '150px' }}>
                                    {subjects.map(s => (
                                        <button
                                            className="modal-list-item"
                                            key={s.feed_id}
                                            onClick={() => { setSelectedSubject(s); setSearch(s.feed_name); }}
                                        >
                                            {s.feed_photo && (
                                                <img
                                                    src={s.feed_photo}
                                                    style={{ borderRadius: '50%', height: '24px', marginRight: '8px', objectFit: 'cover', width: '24px' }}
                                                    onError={e => e.currentTarget.src = '/media/site_images/blank-profile.png'}
                                                />
                                            )}
                                            {s.feed_name}
                                            {s.category && <span style={{ color: 'var(--light)', fontSize: 'var(--tiny-text)', marginLeft: '8px' }}>{s.category}</span>}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {showCreateOption && (
                                <button
                                    className="modal-list-item"
                                    style={{ color: 'var(--color-accent-purple)', marginTop: subjects.length ? '8px' : '0' }}
                                    onClick={() => { setCreatingSubject(true); setNewSubjectName(search.trim()); }}
                                >
                                    <FaPlus style={{ flexShrink: 0 }} />
                                    Create new subject "{search.trim()}"
                                </button>
                            )}

                            {selectedSubject && channels.length > 0 && (
                                <div style={{ marginTop: '8px' }}>
                                    <p className="modal-text" style={{ marginBottom: '8px', fontSize: 'var(--tiny-text)', color: 'var(--light)' }}>Select topic:</p>
                                    <div className="modal-list" style={{ maxHeight: '150px' }}>
                                        {channels.map(ch => (
                                            <button
                                                className={`modal-list-item${selectedChannel?.channel_id === ch.channel_id ? ' selected' : ''}`}
                                                key={ch.channel_id}
                                                onClick={() => setSelectedChannel(ch)}
                                            >
                                                {ch.channel_name}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {error && <p className="modal-error">{error}</p>}
                        </>
                    ) : (
                        <>
                            <p className="modal-text" style={{ marginBottom: '8px', color: 'var(--light)', fontSize: 'var(--tiny-text)' }}>
                                A new subject will be created with auto-generated topics. The lesson will be moved into it.
                            </p>
                            <input
                                className="modal-input"
                                onChange={e => setNewSubjectName(e.target.value)}
                                placeholder="Subject name"
                                value={newSubjectName}
                            />
                            {error && <p className="modal-error">{error}</p>}
                        </>
                    )}
                </div>
                <div className="modal-foot">
                    {creatingSubject ? (
                        <>
                            <button className="modal-btn modal-btn-ghost" onClick={() => { setCreatingSubject(false); setError(''); }}>Back</button>
                            <button
                                className="modal-btn modal-btn-primary"
                                disabled={!newSubjectName.trim() || moving}
                                onClick={handleCreateSubject}
                            >
                                {moving ? 'Creating...' : 'Create and move'}
                            </button>
                        </>
                    ) : (
                        <>
                            <button className="modal-btn modal-btn-ghost" onClick={onClose}>Cancel</button>
                            <button
                                className="modal-btn modal-btn-primary"
                                disabled={!selectedSubject || !selectedChannel || moving || isSameLocation}
                                onClick={handleMove}
                            >
                                {moving ? 'Moving...' : 'Move'}
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
};

export default MoveLessonModal;
