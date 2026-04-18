import api from '../../api';
import '../../css/modal.css';
import Cropper from 'react-easy-crop';
import GetCroppedImg from '../../functions/getCroppedImg';
import ReactDOM from 'react-dom';
import { FaFileUpload, FaPaperclip, FaPlus, FaTimes } from 'react-icons/fa';
import { useCallback, useRef, useState } from 'react';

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
        if (!feedName.trim()) { setError('Subject needs a name'); return; }
        setLoading(true);
        setError('');
        try {
            const form = new FormData();
            form.append('feedName', feedName);
            form.append('type', feedType);
            form.append('isGroup', 'true');
            form.append('feedOwner', user?.user_id);
            form.append('viewerFeedId', viewer?.feed_id);
            form.append('description', subjectDesc);
            if (topicMode === 'auto') {
                form.append('autoGenerateTopics', 'true');
            } else {
                const validTopics = manualTopics.map(t => t.trim()).filter(Boolean);
                form.append('topics', JSON.stringify(validTopics));
            }
            if (subjectAttachment) form.append('attachment', subjectAttachment);
            if (imageSrc && croppedAreaPixels) {
                try {
                    const blob = await GetCroppedImg(imageSrc, croppedAreaPixels);
                    form.append('new_feed_photo', blob, 'cropped.jpg');
                } catch { setError('Failed to crop image'); setLoading(false); return; }
            } else if (feedPhotoFile) {
                form.append('new_feed_photo', feedPhotoFile);
            }
            const response = await api.post('/create_feed', form, { headers: { 'Content-Type': 'multipart/form-data' } });
            if (response.data?.success) {
                const created = response.data?.feed;
                resetState();
                onCreated(created, {
                    post_id: response.data.first_post_id || null,
                    title: response.data.first_post_title || null,
                    lessons_generating: response.data.lessons_generating || false
                });
            }
        } catch (err) {
            setError(
                err.response?.status === 413
                    ? (err.response?.data?.message || 'File too large') + (!hasMembership ? '. Get membership for more' : '')
                    : err.response?.data?.message || 'Error creating subject'
            );
        } finally {
            setLoading(false);
        }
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
                        rows={2}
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

                    <label className="modal-label">Visibility</label>
                    <div className="modal-toggle">
                        <button type="button" className={feedType === 'public' ? 'active' : ''} onClick={() => setFeedType('public')}>Public</button>
                        <button type="button" className={feedType === 'private' ? 'active' : ''} onClick={() => setFeedType('private')}>Private</button>
                    </div>

                    <label className="modal-label">Topics</label>
                    <div className="modal-toggle">
                        <button type="button" className={topicMode === 'auto' ? 'active' : ''} onClick={() => setTopicMode('auto')}>Auto-generate</button>
                        <button type="button" className={topicMode === 'manual' ? 'active' : ''} onClick={() => setTopicMode('manual')}>Manual</button>
                    </div>

                    {topicMode === 'auto' ? (
                        <p className="modal-hint">Topics and knowledge graphs will be created automatically from the subject name and description.</p>
                    ) : (
                        <div className="modal-topics">
                            {manualTopics.map((t, i) => (
                                <div key={i} className="modal-topic-row">
                                    <input
                                        className="modal-input"
                                        maxLength={50}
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
