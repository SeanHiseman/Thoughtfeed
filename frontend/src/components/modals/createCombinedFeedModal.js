import '../../css/modal.css';
import { FaMinus, FaPlus, FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useEffect, useState } from 'react';

const CreateCombinedFeedModal = ({ isOpen, onConfirm, onCancel, initialFeeds = [], availableFeeds = [] }) => {
    const [name, setName] = useState('');
    const [error, setError] = useState('');
    const [showMore, setShowMore] = useState(false);
    const [extraFeedIds, setExtraFeedIds] = useState([]);
    const [search, setSearch] = useState('');

    useEffect(() => {
        if (isOpen) {
            setName('');
            setError('');
            setShowMore(false);
            setExtraFeedIds([]);
            setSearch('');
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const initialIds = new Set(initialFeeds.map(f => f.feed_id));
    const filterable = availableFeeds.filter(f => f?.feed_id && !initialIds.has(f.feed_id));
    const filtered = search.trim()
        ? filterable.filter(f => f.feed_name?.toLowerCase().includes(search.trim().toLowerCase()))
        : filterable;

    const toggleExtra = (feedId) => {
        setExtraFeedIds(prev =>
            prev.includes(feedId) ? prev.filter(id => id !== feedId) : [...prev, feedId]
        );
    };

    const handleConfirm = () => {
        const trimmed = name.trim();
        if (!trimmed) { setError('Cannot be empty'); return; }
        if (trimmed.length > 30) { setError('Must be 30 characters or less'); return; }
        onConfirm(trimmed, extraFeedIds);
    };

    return ReactDOM.createPortal(
        <div className="modal-backdrop" onClick={onCancel}>
            <div className="modal-panel" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">Create combined feed</h3>
                    <button className="modal-x" onClick={onCancel}><FaTimes /></button>
                </div>
                <div className="modal-body">
                    <div>
                        <p className="modal-label" style={{ marginBottom: 6 }}>Feeds included</p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {initialFeeds.map(f => (
                                <div key={f.feed_id} className="modal-list-item" style={{ cursor: 'default', padding: '4px 0' }}>
                                    {f.feed_photo && (
                                        <img
                                            alt={f.feed_name}
                                            src={f.feed_photo}
                                            style={{ borderRadius: '50%', height: 24, objectFit: 'cover', width: 24 }}
                                            onError={e => { e.currentTarget.style.display = 'none'; }}
                                        />
                                    )}
                                    <span className="tiny-text">{f.feed_name}</span>
                                </div>
                            ))}
                            {extraFeedIds.map(id => {
                                const f = availableFeeds.find(af => af.feed_id === id);
                                if (!f) return null;
                                return (
                                    <div key={id} className="modal-list-item" style={{ cursor: 'default', padding: '4px 0' }}>
                                        {f.feed_photo && (
                                            <img
                                                alt={f.feed_name}
                                                src={f.feed_photo}
                                                style={{ borderRadius: '50%', height: 24, objectFit: 'cover', width: 24 }}
                                                onError={e => { e.currentTarget.style.display = 'none'; }}
                                            />
                                        )}
                                        <span className="tiny-text">{f.feed_name}</span>
                                        <button
                                            onClick={() => toggleExtra(id)}
                                            style={{ background: 'none', border: 'none', color: 'var(--light)', cursor: 'pointer', marginLeft: 'auto', padding: 2 }}
                                            title="Remove"
                                        >
                                            <FaMinus size={10} />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                        {filterable.length > 0 && (
                            <button
                                className="modal-btn modal-btn-ghost"
                                onClick={() => setShowMore(prev => !prev)}
                                style={{ marginTop: 8, width: '100%' }}
                            >
                                {showMore ? <FaMinus size={10} style={{ marginRight: 6 }} /> : <FaPlus size={10} style={{ marginRight: 6 }} />}
                                {showMore ? 'Hide' : 'Add more'}
                            </button>
                        )}
                        {showMore && (
                            <div style={{ marginTop: 8 }}>
                                <input
                                    autoFocus
                                    className="modal-input"
                                    onChange={e => setSearch(e.target.value)}
                                    placeholder="Search feeds..."
                                    value={search}
                                />
                                <div className="modal-list" style={{ marginTop: 6 }}>
                                    {filtered.length === 0 && (
                                        <p className="modal-hint" style={{ padding: '8px 0' }}>No feeds found</p>
                                    )}
                                    {filtered.map(f => {
                                        const selected = extraFeedIds.includes(f.feed_id);
                                        return (
                                            <button
                                                key={f.feed_id}
                                                className={`modal-list-item${selected ? ' selected' : ''}`}
                                                onClick={() => toggleExtra(f.feed_id)}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={selected}
                                                    onChange={() => {}}
                                                    style={{ pointerEvents: 'none' }}
                                                />
                                                {f.feed_photo && (
                                                    <img
                                                        alt={f.feed_name}
                                                        src={f.feed_photo}
                                                        style={{ borderRadius: '50%', height: 24, objectFit: 'cover', width: 24 }}
                                                        onError={e => { e.currentTarget.style.display = 'none'; }}
                                                    />
                                                )}
                                                <span>{f.feed_name}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                    <div>
                        <p className="modal-label" style={{ marginBottom: 6 }}>Name</p>
                        <input
                            className="modal-input"
                            maxLength={30}
                            onChange={e => { setName(e.target.value); setError(''); }}
                            onKeyDown={e => { if (e.key === 'Enter') handleConfirm(); }}
                            placeholder="Enter combined feed name..."
                            type="text"
                            value={name}
                        />
                        {error && <p className="modal-error" style={{ marginTop: 4 }}>{error}</p>}
                    </div>
                </div>
                <div className="modal-foot">
                    <button className="modal-btn modal-btn-ghost" onClick={onCancel}>Cancel</button>
                    <button className="modal-btn modal-btn-primary" onClick={handleConfirm}>Create</button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default CreateCombinedFeedModal;
