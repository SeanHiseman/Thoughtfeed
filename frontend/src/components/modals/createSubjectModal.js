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

    // Sync initialName when modal opens with a new value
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
                onCreated(created, subjectDesc);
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
        <div className="confirm-modal-overlay" onClick={handleClose}>
            <div className="confirm-modal-content create-subject-modal-content" onClick={e => e.stopPropagation()}>
                <div className="create-subject-modal-header">
                    <h3 className="confirm-modal-title" style={{ margin: 0 }}>Create Subject</h3>
                    <button className="small-icon" type="button" onClick={handleClose}><FaTimes /></button>
                </div>

                <div className="create-subject-modal-body">
                    {/* Name */}
                    <label className="create-subject-label">Name</label>
                    <input
                        className="name-modal-input"
                        style={{ margin: 0 }}
                        type="text"
                        placeholder="Subject name..."
                        value={feedName}
                        maxLength={30}
                        autoFocus
                        onChange={e => setFeedName(e.target.value)}
                    />

                    {/* Description */}
                    <label className="create-subject-label">Description</label>
                    <textarea
                        className="create-subject-textarea"
                        placeholder="Describe what this subject covers..."
                        value={subjectDesc}
                        maxLength={500}
                        rows={2}
                        onChange={e => setSubjectDesc(e.target.value)}
                    />

                    {/* Photo + Attachment side by side */}
                    <div className="create-subject-upload-row">
                        <div className="create-subject-upload-item">
                            <label className="create-subject-label">Photo (optional)</label>
                            <input ref={photoInputRef} type="file" accept="image/*" onChange={handleFileChange} hidden />
                            <button type="button" className="small-icon" onClick={() => photoInputRef.current?.click()}>
                                <FaFileUpload />
                                <p className="icon-text">{feedPhotoFile ? feedPhotoFile.name.slice(0, 16) + (feedPhotoFile.name.length > 16 ? '…' : '') : 'Choose photo'}</p>
                            </button>
                        </div>
                        <div className="create-subject-upload-item">
                            <label className="create-subject-label">
                                Extra materials
                            </label>
                            <input ref={attachInputRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" hidden onChange={e => setSubjectAttachment(e.target.files[0] || null)} />
                            <button type="button" className="small-icon" onClick={() => hasMembership ? attachInputRef.current?.click() : onMembershipRequired?.()}>
                                <FaPaperclip />
                                <p className="icon-text">{subjectAttachment ? subjectAttachment.name.slice(0, 16) + (subjectAttachment.name.length > 16 ? '…' : '') : 'Attach PDF/image'}</p>
                            </button>
                        </div>
                    </div>

                    {/* Cropper */}
                    {imageSrc && (
                        <div className="crop-container" style={{ position: 'relative', width: '100%', height: 180 }}>
                            <Cropper aspect={1} crop={crop} image={imageSrc} onCropChange={setCrop} onCropComplete={onCropComplete} onZoomChange={setZoom} zoom={zoom} />
                        </div>
                    )}

                    {/* Visibility */}
                    <label className="create-subject-label">Visibility</label>
                    <div className="option-toggle">
                        <button type="button" className={feedType === 'public' ? 'active-mode' : 'passive-mode'} onClick={() => setFeedType('public')}>Public</button>
                        <button type="button" className={feedType === 'private' ? 'active-mode' : 'passive-mode'} onClick={() => setFeedType('private')}>Private</button>
                    </div>

                    {/* Topics mode */}
                    <label className="create-subject-label">Topics</label>
                    <div className="option-toggle">
                        <button type="button" className={topicMode === 'auto' ? 'active-mode' : 'passive-mode'} onClick={() => setTopicMode('auto')}>Auto-generate</button>
                        <button type="button" className={topicMode === 'manual' ? 'active-mode' : 'passive-mode'} onClick={() => setTopicMode('manual')}>Manual</button>
                    </div>

                    {topicMode === 'auto' ? (
                        <p className="small-text faded-text">Topics and knowledge graphs will be generated automatically from the subject name and description.</p>
                    ) : (
                        <div className="create-subject-topics">
                            {manualTopics.map((t, i) => (
                                <div key={i} className="create-subject-topic-row">
                                    <input
                                        className="name-modal-input"
                                        style={{ margin: 0, flex: 1 }}
                                        placeholder={`Topic ${i + 1}...`}
                                        value={t}
                                        maxLength={50}
                                        onChange={e => {
                                            const updated = [...manualTopics];
                                            updated[i] = e.target.value;
                                            setManualTopics(updated);
                                        }}
                                    />
                                    {manualTopics.length > 1 && (
                                        <button type="button" className="small-icon" onClick={() => setManualTopics(manualTopics.filter((_, j) => j !== i))}>
                                            <FaTimes />
                                        </button>
                                    )}
                                </div>
                            ))}
                            {manualTopics.length < 8 && (
                                <button type="button" className="small-icon" onClick={() => setManualTopics([...manualTopics, ''])}>
                                    <FaPlus /><p className="icon-text">Add topic</p>
                                </button>
                            )}
                        </div>
                    )}

                    {error && <p className="name-modal-error">{error}</p>}

                    <div className="confirm-modal-buttons">
                        <button className="confirm-modal-cancel" type="button" onClick={handleClose}>Cancel</button>
                        <button
                            className="confirm-modal-confirm"
                            type="button"
                            disabled={loading || !feedName.trim()}
                            onClick={handleSubmit}
                        >
                            {loading ? 'Creating...' : 'Create Subject'}
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default CreateSubjectModal;
