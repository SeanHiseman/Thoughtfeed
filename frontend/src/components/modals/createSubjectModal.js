import '../../css/modal.css';
import Cropper from 'react-easy-crop';
import ReactDOM from 'react-dom';
import { FaFileUpload, FaPaperclip, FaPlus, FaTimes } from 'react-icons/fa';
import { useRef } from 'react';

const CreateSubjectModal = ({
    isOpen,
    onClose,
    onSubmit,
    // name
    feedName, setFeedName,
    // description
    subjectDesc, setSubjectDesc,
    // photo
    feedPhotoFile, imageSrc, crop, setCrop, zoom, setZoom,
    onCropComplete, handleFileChange,
    // attachment
    subjectAttachment, setSubjectAttachment, hasMembership,
    // visibility
    feedType, setFeedType,
    // topics
    topicMode, setTopicMode, manualTopics, setManualTopics,
    // state
    loading, error,
}) => {
    const photoInputRef = useRef(null);
    const attachInputRef = useRef(null);

    if (!isOpen) return null;

    return ReactDOM.createPortal(
        <div className="confirm-modal-overlay" onClick={onClose}>
            <div className="confirm-modal-content create-subject-modal-content" onClick={e => e.stopPropagation()}>
                <div className="create-subject-modal-header">
                    <h3 className="confirm-modal-title" style={{ margin: 0 }}>Create Subject</h3>
                    <button className="small-icon" type="button" onClick={onClose}><FaTimes /></button>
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
                        rows={3}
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
                                Extra materials {!hasMembership && <span className="create-subject-members-only">(members only)</span>}
                            </label>
                            {hasMembership ? (
                                <>
                                    <input ref={attachInputRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" hidden onChange={e => setSubjectAttachment(e.target.files[0] || null)} />
                                    <button type="button" className="small-icon" onClick={() => attachInputRef.current?.click()}>
                                        <FaPaperclip />
                                        <p className="icon-text">{subjectAttachment ? subjectAttachment.name.slice(0, 16) + (subjectAttachment.name.length > 16 ? '…' : '') : 'Attach PDF/image'}</p>
                                    </button>
                                </>
                            ) : (
                                <p className="small-text faded-text">Get membership to attach materials for AI context.</p>
                            )}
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
                        <button className="confirm-modal-cancel" type="button" onClick={onClose}>Cancel</button>
                        <button
                            className="confirm-modal-confirm"
                            type="button"
                            disabled={loading || !feedName.trim()}
                            onClick={onSubmit}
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
