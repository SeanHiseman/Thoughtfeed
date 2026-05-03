import api from '../../api';
import Cropper from 'react-easy-crop';
import GetCroppedImg from '../../functions/getCroppedImg';
import { FaFileUpload } from 'react-icons/fa';
import { Link, useNavigate } from 'react-router-dom';
import { ValidateTextInput } from '../../functions/validateTextInput';
import { useCallback, useEffect, useState } from 'react';
import '../../css/authentication.css';
import '../../css/welcome.css';

const EXCLUDED_PATHS = ['/login', '/join', '/register', '/welcome', '/auth', '/verify-email', '/forgot-password', '/reset-password', '/profile-setup', '/onboarding'];

const ProfileSetup = () => {
    const [crop, setCrop] = useState({ x: 0, y: 0 });
    const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
    const [description, setDescription] = useState('');
    const [descriptionError, setDescriptionError] = useState('');
    const [errorMessage, setErrorMessage] = useState('');
    const [feedPhotoFile, setFeedPhotoFile] = useState('No file chosen');
    const [imageSrc, setImageSrc] = useState(null);
    const [isFileSelected, setIsFileSelected] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [zoom, setZoom] = useState(1);
    const navigate = useNavigate();

    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const hasMembership = user?.has_membership;
    const MAX_FILE_SIZE = hasMembership ? 500 * 1024 * 1024 : 5 * 1024 * 1024;
    const canSubmit = (isFileSelected || description.trim()) && !descriptionError && !isUploading;

    useEffect(() => { document.title = 'Set Up Profile'; }, []);

    const handleFileChange = (event) => {
        const file = event.target.files[0];
        if (!file) { setFeedPhotoFile('No file chosen'); setIsFileSelected(false); return; }
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
        if (!allowedTypes.includes(file.type)) {
            setErrorMessage('Please upload a valid image file (JPEG, PNG, WebP, HEIC, or HEIF)');
            event.target.value = '';
            return;
        }
        if (file.size > MAX_FILE_SIZE) {
            setErrorMessage(hasMembership ? 'File exceeds max size limit.' : 'File exceeds max size limit. Get membership for more.');
            return;
        }
        setFeedPhotoFile(file.name);
        setIsFileSelected(true);
        const reader = new FileReader();
        reader.onload = () => setImageSrc(reader.result);
        reader.readAsDataURL(file);
    };

    const onCropComplete = useCallback((_, croppedPixels) => {
        setCroppedAreaPixels(croppedPixels);
    }, []);

    const navigateAfter = () => {
        const storedUser = JSON.parse(localStorage.getItem('user') || '{}');
        if (!storedUser?.has_onboarded) { navigate('/onboarding'); return; }
        const storedPath = localStorage.getItem('authRedirectPath');
        localStorage.removeItem('authRedirectPath');
        const isExcluded = EXCLUDED_PATHS.some(p => storedPath?.startsWith(p));
        navigate((storedPath && !isExcluded) ? storedPath : '/lessons');
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        if (!isFileSelected && !description.trim()) {
            setErrorMessage('Please add a profile photo, description, or both');
            return;
        }
        setIsUploading(true);
        try {
            const feed_id = user?.viewer_id;
            if (!feed_id) throw new Error('Feed ID not found');
            if (isFileSelected && imageSrc && croppedAreaPixels) {
                const croppedBlob = await GetCroppedImg(imageSrc, croppedAreaPixels);
                const formData = new FormData();
                formData.append('new_feed_photo', croppedBlob, 'cropped.jpg');
                const photoResponse = await api.put(`/update_feed_photo/${feed_id}`, formData, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                });
                if (photoResponse.data?.success) {
                    const storedUser = JSON.parse(localStorage.getItem("user")) || {};
                    localStorage.setItem("user", JSON.stringify({ ...storedUser, feed_photo: photoResponse.data?.newPhotoPath }));
                } else {
                    setErrorMessage(photoResponse.data?.message || 'Failed to update profile photo');
                    return;
                }
            }
            if (description.trim()) {
                const descResponse = await api.post('/change_description', { description: description.trim(), feedId: feed_id });
                if (!descResponse.data?.success) {
                    setErrorMessage(descResponse.data?.message || 'Failed to update description');
                    return;
                }
            }
            try {
                const meta = JSON.parse(localStorage.getItem('lessonsFeedMeta') || 'null');
                const cacheValid = meta?.generated_at && Date.now() - meta.generated_at < 24 * 60 * 60 * 1000;
                if (!cacheValid) {
                    const lq = await api.get('/knowledge/lessons_queue');
                    const items = Array.isArray(lq.data?.feed_items) ? lq.data.feed_items : (lq.data?.posts || []).map(p => ({ feed_item_type: 'lesson', ...p }));
                    if (items.length) {
                        localStorage.setItem('lessonsFeedItems', JSON.stringify(items));
                        localStorage.setItem('lessonsFeedMeta', JSON.stringify({ generated_at: lq.data?.generated_at || Date.now() }));
                    }
                }
            } catch {}
            navigateAfter();
        } catch (error) {
            setErrorMessage(
                error.response?.status === 413
                    ? (error.response?.data?.message + (!user?.has_membership ? '. Get membership for more' : ''))
                    : (error.response?.data?.message || 'Error, please try again')
            );
        } finally {
            setIsUploading(false);
        }
    };

    const handleDescriptionChange = (e) => {
        const input = e.target.value;
        if (input.length <= 200) {
            setDescription(input);
            setDescriptionError(input ? (ValidateTextInput(input, 0, 200, false).error || '') : '');
        } else {
            setDescriptionError('No more than 200 characters');
        }
    };

    return (
        <>
            <div className="welcome-grid-bg" />
            <div className="auth-page-container">
            <p className="welcome-brand">Welcome to Thoughtfeed</p>
            <div className="auth-card auth-card--wide">
                <p className="auth-card-title">Set up your profile</p>
                <p className="auth-card-subtitle">Add a photo and bio so others know who you are (optional)</p>

                <form onSubmit={handleSubmit}>
                    <div style={{ marginBottom: 16 }}>
                        <label htmlFor="profile-photo" className="submit" style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center', marginBottom: 8 }}>
                            <FaFileUpload />
                            <span>Choose profile photo</span>
                        </label>
                        <input accept="image/*" hidden id="profile-photo" name="profile_photo" onChange={handleFileChange} type="file" />
                        {feedPhotoFile !== 'No file chosen' && <p className="small-text" style={{ textAlign: 'center' }}>{feedPhotoFile}</p>}
                    </div>

                    {imageSrc && (
                        <>
                            <div style={{ position: 'relative', width: '100%', height: 280, marginBottom: 16, borderRadius: 8, overflow: 'hidden' }}>
                                <Cropper aspect={1} crop={crop} image={imageSrc} onCropChange={setCrop} onCropComplete={onCropComplete} onZoomChange={setZoom} zoom={zoom} />
                            </div>
                            <div style={{ marginBottom: 16 }}>
                                <label className="small-text">Zoom</label>
                                <input max={3} min={1} onChange={e => setZoom(Number(e.target.value))} step={0.1} style={{ width: '100%', marginTop: 4 }} type="range" value={zoom} />
                            </div>
                        </>
                    )}

                    <div style={{ marginBottom: 16 }}>
                        <label className="small-text" style={{ display: 'block', marginBottom: 6 }}>Tell us about yourself</label>
                        <textarea
                            className="authentication-input-box"
                            onChange={handleDescriptionChange}
                            placeholder="Write a short bio..."
                            rows={4}
                            style={{ resize: 'vertical', minHeight: 80 }}
                            value={description}
                        />
                        {descriptionError && <p className="error-message">{descriptionError}</p>}
                        <p className="tiny-text faded-text">{description.length}/200</p>
                    </div>

                    {errorMessage && <p className="error-message">{errorMessage}</p>}
                    <button className={`submit${canSubmit ? '' : ' disabled'}`} disabled={!canSubmit} type="submit">
                        {isUploading ? 'Saving...' : 'Continue'}
                    </button>
                </form>
                <p className="small-text underline auth-card-footer-link" onClick={navigateAfter} style={{ cursor: 'pointer' }}>Skip for now</p>
            </div>
        </div>
        </>
    );
};

export default ProfileSetup;
