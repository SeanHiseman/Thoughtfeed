import api from '../../api';
import { FaArrowDown, FaMinus, FaPlus, FaTimes } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';

const SubjectProgression = ({ canEdit, feedId }) => {
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [prereqs, setPrereqs] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [showAddPrereq, setShowAddPrereq] = useState(false);
    const [successors, setSuccessors] = useState([]);
    const searchTimeout = useRef(null);

    useEffect(() => {
        if (!feedId) return;
        const fetchPathway = async () => {
            setLoading(true);
            try {
                const res = await api.get(`/knowledge/subject/${feedId}/prereqs`);
                setPrereqs(res.data.prereqs || []);
                setSuccessors(res.data.successors || []);
            } catch {}
            setLoading(false);
        };
        fetchPathway();
    }, [feedId]);

    const searchSubjects = (query) => {
        clearTimeout(searchTimeout.current);
        if (!query.trim()) { setSearchResults([]); return; }
        searchTimeout.current = setTimeout(async () => {
            try {
                const res = await api.post('/explore_feeds', { search: query, subjectsOnly: true, limit: 8 });
                const existingIds = new Set([feedId, ...prereqs.map(p => p.feed_id), ...successors.map(s => s.feed_id)]);
                setSearchResults((res.data.feeds || []).filter(f => !existingIds.has(f.feed_id)));
            } catch {}
        }, 300);
    };

    const addPrereq = async (prereqFeedId) => {
        try {
            const res = await api.post(`/knowledge/subject/${feedId}/prereqs`, { prerequisite_id: prereqFeedId });
            setPrereqs(prev => [...prev, res.data.prereq]);
            setSearchResults([]);
            setSearchQuery('');
            setShowAddPrereq(false);
            setError('');
        } catch (e) {
            setError(e.response?.data?.error || 'Failed to add prerequisite');
        }
    };

    const removePrereq = async (prereqFeedId) => {
        try {
            await api.delete(`/knowledge/subject/${feedId}/prereqs/${prereqFeedId}`);
            setPrereqs(prev => prev.filter(p => p.feed_id !== prereqFeedId));
        } catch {}
    };

    if (loading) return null;
    if (!prereqs.length && !successors.length && !canEdit) return null;

    const SubjectCard = ({ onRemove, subject }) => (
        <div className="subject-pathway-card">
            <Link className="subject-pathway-link" to={`/s/${subject.feed_name}/Main`}>
                <img
                    alt={subject.feed_name}
                    className="subject-pathway-photo"
                    onError={(e) => { e.currentTarget.src = '/media/site_images/blank-profile.png'; }}
                    src={subject.feed_photo}
                />
                <div className="subject-pathway-info">
                    <p className="small-text">{subject.feed_name}</p>
                    {subject.completion !== null && subject.completion !== undefined && (
                        <>
                            <div className="subject-pathway-bar-bg">
                                <div className="subject-pathway-bar-fill" style={{ width: `${subject.completion}%` }} />
                            </div>
                            <p className="tiny-text faded-text">{subject.completion}% complete</p>
                        </>
                    )}
                </div>
            </Link>
            {onRemove && canEdit && (
                <button className="small-icon" onClick={onRemove} title="Remove prerequisite">
                    <FaMinus />
                </button>
            )}
        </div>
    );

    return (
        <div className="subject-pathway-section">
            {prereqs.length > 0 && (
                <div className="subject-pathway-group">
                    <p className="tiny-text faded-text subject-pathway-label">Prerequisites</p>
                    {prereqs.map(s => (
                        <SubjectCard key={s.feed_id} onRemove={() => removePrereq(s.feed_id)} subject={s} />
                    ))}
                    <div className="subject-pathway-arrow">
                        <FaArrowDown />
                    </div>
                </div>
            )}
            {successors.length > 0 && (
                <div className="subject-pathway-group">
                    <p className="tiny-text faded-text subject-pathway-label">Leads to</p>
                    {successors.map(s => (
                        <SubjectCard key={s.feed_id} subject={s} />
                    ))}
                </div>
            )}
            {canEdit && (
                <div className="subject-pathway-admin">
                    {showAddPrereq ? (
                        <div className="subject-pathway-search">
                            <div className="subject-pathway-search-row">
                                <input
                                    autoFocus
                                    className="name-input"
                                    onChange={(e) => {
                                        setSearchQuery(e.target.value);
                                        searchSubjects(e.target.value);
                                    }}
                                    placeholder="Search subjects..."
                                    value={searchQuery}
                                />
                                <button
                                    className="small-icon"
                                    onClick={() => { setShowAddPrereq(false); setSearchQuery(''); setSearchResults([]); setError(''); }}
                                    title="Cancel"
                                >
                                    <FaTimes />
                                </button>
                            </div>
                            {searchResults.length > 0 && (
                                <div className="subject-pathway-results">
                                    {searchResults.map(r => (
                                        <button className="subject-pathway-result" key={r.feed_id} onClick={() => addPrereq(r.feed_id)}>
                                            <img
                                                alt={r.feed_name}
                                                onError={(e) => { e.currentTarget.src = '/media/site_images/blank-profile.png'; }}
                                                src={r.feed_photo}
                                            />
                                            <span className="small-text">{r.feed_name}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                            {error && <p className="tiny-text" style={{ color: 'var(--color-error)' }}>{error}</p>}
                        </div>
                    ) : (
                        <button className="small-icon" onClick={() => setShowAddPrereq(true)} title="Add prerequisite subject">
                            <FaPlus /><p className="icon-text">Add prerequisite</p>
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

export default SubjectProgression;
