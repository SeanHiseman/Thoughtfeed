import api from '../../api';
import '../../css/modal.css';
import Cropper from 'react-easy-crop';
import GetCroppedImg from '../../functions/getCroppedImg';
import ReactDOM from 'react-dom';
import { FaFileUpload, FaPaperclip, FaPlus, FaTimes } from 'react-icons/fa';
import { useCallback, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';

const FEED_COLORS = ['#1a6b3a', '#2d4a7a', '#6b2d2d', '#4a3d6b', '#2d6b5e', '#6b5a2d', '#3d6b1a', '#6b3d1a'];
const randomFeedColor = () => FEED_COLORS[Math.floor(Math.random() * FEED_COLORS.length)];

const CreateSubjectModal = ({
    hasMembership,
    initialName = '',
    isOpen,
    onClose,
    onCreated,
    onMembershipRequired,
    user,
    viewer,
}) => {
    const attachInputRef = useRef(null);
    const photoInputRef = useRef(null);

    const [crop, setCrop] = useState({ x: 0, y: 0 });
    const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
    const [error, setError] = useState('');
    const [feedName, setFeedName] = useState(initialName);
    const [feedPhotoFile, setFeedPhotoFile] = useState(null);
    const [feedType, setFeedType] = useState('public');
    const [imageSrc, setImageSrc] = useState(null);
    const [loading, setLoading] = useState(false);
    const [manualTopics, setManualTopics] = useState(['']);
    const [subjectAttachment, setSubjectAttachment] = useState(null);
    const [subjectDesc, setSubjectDesc] = useState('');
    const [difficulty, setDifficulty] = useState('intermediate');
    const [topicMode, setTopicMode] = useState('auto');
    const [zoom, setZoom] = useState(1);

    const prevInitialName = useRef(initialName);
    if (initialName !== prevInitialName.current) {
        prevInitialName.current = initialName;
        setFeedName(initialName);
    }

    const resetState = useCallback(() => {
        setCrop({ x: 0, y: 0 });
        setCroppedAreaPixels(null);
        setError('');
        setFeedName('');
        setFeedPhotoFile(null);
        setFeedType('public');
        setImageSrc(null);
        setDifficulty('intermediate');
        setManualTopics(['']);
        setSubjectAttachment(null);
        setSubjectDesc('');
        setTopicMode('auto');
        setZoom(1);
    }, []);

    const handleClose = () => {
        resetState();
        onClose();
    };

    const handleFileChange = (event) => {
        const file = event.target.files[0];
        if (!file) return;
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
        if (!allowedTypes.includes(file.type)) {
            setError('Please upload a valid image file');
            event.target.value = '';
            return;
        }
        setFeedPhotoFile(file);
        const reader = new FileReader();
        reader.onload = () => setImageSrc(reader.result);
        reader.readAsDataURL(file);
    };

    const onCropComplete = useCallback((_, croppedPixels) => {
        setCroppedAreaPixels(croppedPixels);
    }, []);

    const handleSubmit = async () => {
        const trimmedName = feedName.trim();
        if (!trimmedName) { setError('Subject needs a name'); return; }
        if (trimmedName.length < 3) { setError('Name must be at least 3 characters'); return; }

        // Capture state now before resetState clears it
        const capturedImageSrc = imageSrc;
        const capturedCroppedAreaPixels = croppedAreaPixels;
        const capturedFeedPhotoFile = feedPhotoFile;
        const capturedAttachment = subjectAttachment;
        const capturedTopicMode = topicMode;
        const capturedManualTopics = manualTopics.map(t => t.trim()).filter(Boolean);
        const capturedDesc = subjectDesc;
        const capturedDifficulty = difficulty;
        const capturedFeedType = feedType;

        // Generate provisional feed data client-side for instant navigation
        const provisionalFeedId = uuidv4();
        const provisionalFeed = {
            feed_id: provisionalFeedId,
            feed_name: trimmedName,
            feed_photo: randomFeedColor(),
            is_group: true,
            isOwner: true,
            isAdmin: true,
            is_locked: false,
            follower_count: 1,
            description: capturedDesc || null,
            type: capturedFeedType,
        };

        localStorage.setItem(`feedPendingCreate_${trimmedName}`, provisionalFeedId);
        resetState();
        onCreated(provisionalFeed, { setup_in_progress: true });

        // Build form and fire API call in background (modal may be unmounted by now)
        (async () => {
            try {
                const form = new FormData();
                form.append('feed_id', provisionalFeedId);
                form.append('feedName', trimmedName);
                form.append('type', capturedFeedType);
                form.append('isGroup', 'true');
                form.append('feedOwner', user?.user_id);
                form.append('viewerFeedId', viewer?.feed_id);
                form.append('description', capturedDesc);
                form.append('difficulty', capturedDifficulty);
                if (capturedTopicMode === 'auto') {
                    form.append('autoGenerateTopics', 'true');
                } else {
                    form.append('topics', JSON.stringify(capturedManualTopics));
                }
                if (capturedAttachment) form.append('attachment', capturedAttachment);
                if (capturedImageSrc && capturedCroppedAreaPixels) {
                    try {
                        const blob = await GetCroppedImg(capturedImageSrc, capturedCroppedAreaPixels);
                        form.append('new_feed_photo', blob, 'cropped.jpg');
                    } catch {}
                } else if (capturedFeedPhotoFile) {
                    form.append('new_feed_photo', capturedFeedPhotoFile);
                }
                const response = await api.post('/create_feed', form, { headers: { 'Content-Type': 'multipart/form-data' } });
                if (response.data?.success) {
                    localStorage.removeItem(`feedPendingCreate_${trimmedName}`);
                    // Patch real feed_photo into followedFeeds if server assigned a different one
                    const actualPhoto = response.data.feed?.feed_photo;
                    if (actualPhoto) {
                        const stored = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
                        localStorage.setItem('followedFeeds', JSON.stringify(
                            stored.map(f => f.feed_id === provisionalFeedId ? { ...f, feed_photo: actualPhoto } : f)
                        ));
                    }
                } else {
                    throw new Error(response.data?.message || 'Failed to create subject');
                }
            } catch (err) {
                const msg = err.response?.status === 413
                    ? (err.response?.data?.message || 'File too large') + (!hasMembership ? '. Get membership for more' : '')
                    : err.response?.data?.message || err.message || 'Error creating subject';
                localStorage.setItem(`feedCreateError_${trimmedName}`, msg);
                localStorage.removeItem(`feedPendingCreate_${trimmedName}`);
                localStorage.removeItem(`feedSetupInProgress_${provisionalFeedId}`);
                localStorage.removeItem(`lessonsGenerating_${provisionalFeedId}`);
                const stored = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
                localStorage.setItem('followedFeeds', JSON.stringify(stored.filter(f => f.feed_id !== provisionalFeedId)));
            }
        })();
    };

    if (!isOpen) return null;

    return ReactDOM.createPortal(
        <div className="modal-backdrop" onClick={handleClose}>
            <div className="modal-panel wide" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">Create Subject</h3>
                    <button className="modal-x" onClick={handleClose}><FaTimes /></button>
                </div>
                <div className="modal-body">
                    <label className="modal-label">Name</label>
                    <input
                        autoFocus
                        className="modal-input"
                        maxLength={60}
                        onChange={e => setFeedName(e.target.value)}
                        placeholder="Subject name..."
                        type="text"
                        value={feedName}
                    />

                    <label className="modal-label">Description</label>
                    <textarea
                        className="modal-input"
                        maxLength={500}
                        onChange={e => setSubjectDesc(e.target.value)}
                        placeholder="Describe what this subject covers..."
                        rows={4}
                        value={subjectDesc}
                    />

                    <div className="modal-upload-row">
                        <div className="modal-upload-item">
                            <label className="modal-label">Photo (optional)</label>
                            <input ref={photoInputRef} type="file" accept="image/*" onChange={handleFileChange} hidden />
                            <button className="modal-btn modal-btn-ghost" type="button" onClick={() => photoInputRef.current?.click()}>
                                <FaFileUpload style={{ marginRight: 6 }} />
                                {feedPhotoFile ? feedPhotoFile.name.slice(0, 16) + (feedPhotoFile.name.length > 16 ? '...' : '') : 'Choose photo'}
                            </button>
                        </div>
                        <div className="modal-upload-item">
                            <label className="modal-label">Extra materials</label>
                            <input ref={attachInputRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" hidden onChange={e => setSubjectAttachment(e.target.files[0] || null)} />
                            <div className="modal-attach-row">
                                <button className="modal-btn modal-btn-ghost" type="button" onClick={() => hasMembership ? attachInputRef.current?.click() : onMembershipRequired?.()}>
                                    <FaPaperclip style={{ marginRight: 6 }} />
                                    {subjectAttachment ? subjectAttachment.name.slice(0, 16) + (subjectAttachment.name.length > 16 ? '...' : '') : 'Attach PDF/image'}
                                </button>
                                {subjectAttachment && (
                                    <button className="modal-x" type="button" onClick={() => { setSubjectAttachment(null); if (attachInputRef.current) attachInputRef.current.value = ''; }}>
                                        <FaTimes />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {imageSrc && (
                        <div style={{ position: 'relative', width: '100%', height: 180 }}>
                            <Cropper aspect={1} crop={crop} image={imageSrc} onCropChange={setCrop} onCropComplete={onCropComplete} onZoomChange={setZoom} zoom={zoom} />
                        </div>
                    )}

                    <div className="modal-toggle-row">
                        <div className="modal-toggle-col">
                            <label className="modal-label">Visibility</label>
                            <div className="modal-toggle">
                                <button type="button" className={feedType === 'public' ? 'active' : ''} onClick={() => setFeedType('public')}>Public</button>
                                <button type="button" className={feedType === 'private' ? 'active' : ''} onClick={() => setFeedType('private')}>Private</button>
                            </div>
                        </div>
                        <div className="modal-toggle-col">
                            <label className="modal-label">Topics</label>
                            <div className="modal-toggle">
                                <button type="button" className={topicMode === 'auto' ? 'active' : ''} onClick={() => setTopicMode('auto')}>Auto</button>
                                <button type="button" className={topicMode === 'manual' ? 'active' : ''} onClick={() => setTopicMode('manual')}>Manual</button>
                            </div>
                        </div>
                    </div>

                    {topicMode === 'auto' ? (
                        <p className="modal-hint">Topics and knowledge graphs will be created automatically.</p>
                    ) : (
                        <div className="modal-topics">
                            {manualTopics.map((t, i) => (
                                <div key={i} className="modal-topic-row">
                                    <input
                                        className="modal-input"
                                        maxLength={30}
                                        onChange={e => {
                                            const updated = [...manualTopics];
                                            updated[i] = e.target.value;
                                            setManualTopics(updated);
                                        }}
                                        placeholder={`Topic ${i + 1}...`}
                                        value={t}
                                    />
                                    {manualTopics.length > 1 && (
                                        <button className="modal-x" type="button" onClick={() => setManualTopics(manualTopics.filter((_, j) => j !== i))}>
                                            <FaTimes />
                                        </button>
                                    )}
                                </div>
                            ))}
                            {manualTopics.length < 8 && (
                                <button className="modal-btn modal-btn-ghost" type="button" onClick={() => setManualTopics([...manualTopics, ''])}>
                                    <FaPlus style={{ marginRight: 6 }} /> Add topic
                                </button>
                            )}
                        </div>
                    )}

                    <label className="modal-label">Difficulty</label>
                    <div className="modal-toggle">
                        <button type="button" className={difficulty === 'simple' ? 'active' : ''} onClick={() => setDifficulty('simple')}>Simple</button>
                        <button type="button" className={difficulty === 'intermediate' ? 'active' : ''} onClick={() => setDifficulty('intermediate')}>Intermediate</button>
                        <button type="button" className={difficulty === 'advanced' ? 'active' : ''} onClick={() => setDifficulty('advanced')}>Advanced</button>
                    </div>

                    {error && <p className="modal-error">{error}</p>}
                </div>
                <div className="modal-foot">
                    <button className="modal-btn modal-btn-ghost" type="button" onClick={handleClose}>Cancel</button>
                    <button
                        className="modal-btn modal-btn-primary"
                        disabled={loading || !feedName.trim()}
                        onClick={handleSubmit}
                        type="button"
                    >
                        {loading ? 'Creating...' : 'Create Subject'}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default CreateSubjectModal;
