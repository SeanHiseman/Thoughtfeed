import api from '../../../api';
import FeedPhoto from '../../../components/common/FeedPhoto';
import '../../../css/modal.css';
import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import Cropper from 'react-easy-crop';
import GetCroppedImg from '../../../functions/getCroppedImg';
import { FaEdit, FaRegWindowClose, FaFileUpload, FaLock, FaUnlock } from 'react-icons/fa';
import { ValidateTextInput } from '../../../functions/validateTextInput';

const FeedInfoView = () => {
    const [crop, setCrop] = useState({ x: 0, y: 0 });
    const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
    const [descriptionValid, setDescriptionValid] = useState(true);
    const [errorMessage, setErrorMessage] = useState('');
    const [feedPhotoFile, setFeedPhotoFile] = useState('No file chosen');
    const [imageSrc, setImageSrc] = useState(null);
    const [isFileSelected, setIsFileSelected] = useState(false);
    const [isPhotoFormVisible, setIsPhotoFormVisible] = useState(false);
    const [nameValid, setNameValid] = useState(true);
    const navigate = useNavigate();
    const [pendingDescription, setPendingDescription] = useState('');
    const [pendingName, setPendingName] = useState('');
    const [zoom, setZoom] = useState(1);
    const { feed, setFeed, user, updateFeeds } = useOutletContext();
    const hasMembership = user?.has_membership;
    const MAX_FILE_SIZE = hasMembership ? 500 * 1024 * 1024 : 5 * 1024 * 1024;


    useEffect(() => {
        setPendingName(feed?.feed_name || '');
        setPendingDescription(feed?.description || '');
    }, [feed?.feed_name, feed?.description]);

    const changeFeedPhoto = async (event) => {
        event.preventDefault();
        if (!imageSrc || !croppedAreaPixels) {
            setErrorMessage('Please upload and crop an image');
            setTimeout(() => { setErrorMessage(''); }, 5000);
            return;
        }
        try {
            const croppedBlob = await GetCroppedImg(imageSrc, croppedAreaPixels);
            const formData = new FormData();
            formData.append('new_feed_photo', croppedBlob, 'cropped.jpg');
            const response = await api.put(`/update_feed_photo/${feed?.feed_id}`, formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            if (response.data?.success) {
                setFeed(prev => ({ ...prev, feed_photo: response.data?.newPhotoPath }));
                if (feed?.is_group) {
                    const stored = JSON.parse(localStorage.getItem("followedFeeds")) || [];
                    const updated = stored.map(f => f?.feed_id === feed?.feed_id ? { ...f, feed_photo: response.data?.newPhotoPath } : f);
                    localStorage.setItem("followedFeeds", JSON.stringify(updated));
                } else {
                    const storedUser = JSON.parse(localStorage.getItem("user")) || {};
                    localStorage.setItem("user", JSON.stringify({ ...storedUser, feed_photo: response.data?.newPhotoPath }));
                }
                setIsPhotoFormVisible(false);
                setImageSrc(null);
                setIsFileSelected(false);
                setErrorMessage('');
                updateFeeds();
            } else {
                setErrorMessage(response.data?.message || 'Failed to update feed photo');
                setTimeout(() => { setErrorMessage(''); }, 5000);
            }
        } catch (error) {
            if (error.response?.status === 413) {
                setErrorMessage(error.response?.data?.message + (!user?.has_membership ? ". Get membership for more" : ""));
            } else {
                setErrorMessage(error.response?.data?.message || "Error, please try again");
            }
            setTimeout(() => { setErrorMessage(''); }, 10000);
        }
    };

    const handleDescriptionChange = (e) => {
        const input = e.target.value;
        if (input.length > 200) {
            setErrorMessage('No more than 200 characters');
            setDescriptionValid(false);
            return;
        }
        setPendingDescription(input);
        if (input) {
            const result = ValidateTextInput(input, 0, 200, false);
            setDescriptionValid(result.valid);
            setErrorMessage(result.valid ? '' : result.error);
        } else {
            setDescriptionValid(true);
            setErrorMessage('');
        }
    };

    const handleFileChange = async (event) => {
        const file = event.target.files[0];
        if (!file) {
            setFeedPhotoFile('No file chosen');
            setIsFileSelected(false);
            return;
        }
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
        if (!allowedTypes.includes(file.type)) {
            setErrorMessage('Please upload a valid image file (JPEG, PNG, WebP)');
            setTimeout(() => { setErrorMessage(''); }, 10000);
            event.target.value = '';
            return;
        }
        if (file.size > MAX_FILE_SIZE) {
            setErrorMessage(hasMembership ? 'File exceeds max size limit.' : 'File exceeds max size limit. Get membership for more.');
            setTimeout(() => { setErrorMessage(''); }, 10000);
            return;
        }
        setFeedPhotoFile(file.name);
        setIsFileSelected(true);
        const reader = new FileReader();
        reader.onload = () => setImageSrc(reader.result);
        reader.readAsDataURL(file);
    };

    const handleNameChange = (e) => {
        const input = e.target.value;
        const maxLen = feed?.is_group ? 60 : 32;
        if (input.length > maxLen) {
            setErrorMessage(`No more than ${maxLen} characters`);
            setNameValid(false);
            return;
        }
        setPendingName(input);
        if (input) {
            const result = ValidateTextInput(input, 0, maxLen);
            setNameValid(result.valid);
            setErrorMessage(result.valid ? '' : result.error);
        } else {
            setNameValid(false);
            setErrorMessage('');
        }
    };

    const onCropComplete = useCallback((_, croppedPixels) => {
        setCroppedAreaPixels(croppedPixels);
    }, []);

    const toggleLock = async () => {
        try {
            const response = await api.post('/toggle_lock', { feedId: feed?.feed_id });
            setFeed(prev => ({ ...prev, is_locked: response.data?.is_locked }));
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error changing lock status');
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    };

    const togglePhotoForm = () => {
        if (isPhotoFormVisible) {
            setErrorMessage('');
            setFeedPhotoFile('No file chosen');
            setIsFileSelected(false);
            setImageSrc(null);
        }
        setIsPhotoFormVisible(!isPhotoFormVisible);
    };

    const togglePrivate = async () => {
        try {
            const response = await api.post('/toggle_private', { feedId: feed?.feed_id });
            setFeed(prev => ({ ...prev, type: response.data?.type }));
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error changing status');
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    };

    const handleDescriptionBlur = async () => {
        if (pendingDescription === (feed?.description || '')) return;
        if (!descriptionValid) {
            setPendingDescription(feed?.description || '');
            setErrorMessage('');
            return;
        }
        try {
            const response = await api.post('/change_description', {
                description: pendingDescription,
                feedId: feed?.feed_id
            });
            if (response.data?.success) {
                setFeed({ ...feed, description: pendingDescription });
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error changing description');
            setPendingDescription(feed?.description || '');
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    };

    const handleNameBlur = async () => {
        if (pendingName === (feed?.feed_name || '')) return;
        if (!pendingName || !nameValid) {
            setPendingName(feed?.feed_name || '');
            setErrorMessage('');
            return;
        }
        try {
            const route = feed?.is_group ? 'change_feed_name' : 'change_username';
            const response = await api.post(`/${route}`, {
                feed_id: feed?.feed_id,
                newName: pendingName,
                user_id: user?.user_id
            });
            if (response.data?.success) {
                if (feed?.is_group) {
                    const stored = JSON.parse(localStorage.getItem("followedFeeds")) || [];
                    const updated = stored.map(f => f.feed_id === feed?.feed_id ? { ...f, feed_name: pendingName } : f);
                    localStorage.setItem("followedFeeds", JSON.stringify(updated));
                } else {
                    const storedUser = JSON.parse(localStorage.getItem("user")) || {};
                    localStorage.setItem("user", JSON.stringify({ ...storedUser, feed_name: pendingName }));
                }
                setFeed({ ...feed, feed_name: pendingName });
                updateFeeds();
                setTimeout(() => navigate(`/settings/${pendingName}/info`), 0);
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error changing name');
            setPendingName(feed?.feed_name || '');
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    };

    document.title = `${feed?.feed_name} settings`;
    return (
        <div className="feed-settings">
            <div className="name-photo-area">
                <div className="feed-header-photo">
                    <FeedPhoto className="settings-feed-photo" photo={feed?.feed_photo} />
                    <button className="small-icon" onClick={togglePhotoForm} title={isPhotoFormVisible ? "Close" : "Change feed photo"}>
                        {isPhotoFormVisible ? <><FaRegWindowClose /><p className="icon-text">Close</p></> : <><FaEdit /><p className="icon-text">Change photo</p></>}
                    </button>
                    {isPhotoFormVisible && (
                        <form className="change-feed-photo" onSubmit={changeFeedPhoto}>
                            <div className="file-input">
                                <label htmlFor="new-feed-photo" className="small-icon"><FaFileUpload /><p className="icon-text">Choose photo</p></label>
                                <input type="file" id="new-feed-photo" name="new_feed_photo" accept="image/*" onChange={handleFileChange} hidden />
                                <p className="small-text">{feedPhotoFile}</p>
                            </div>
                            {imageSrc && (
                                <div className="crop-container" style={{ position: 'relative', width: '100%', height: 100 }}>
                                    <Cropper
                                        image={imageSrc}
                                        crop={crop}
                                        zoom={zoom}
                                        aspect={1}
                                        onCropChange={setCrop}
                                        onZoomChange={setZoom}
                                        onCropComplete={onCropComplete}
                                    />
                                </div>
                            )}
                            <input className={isFileSelected ? 'dark-button' : 'dark-button-disabled'} type="submit" value="Update" disabled={!isFileSelected} />
                        </form>
                    )}
                </div>
                <div className="settings-feed-info">
                    <input
                        className="settings-text-input large-text bold"
                        type="text"
                        value={pendingName}
                        placeholder="Feed name..."
                        onChange={handleNameChange}
                        onBlur={handleNameBlur}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }}
                    />
                    <textarea
                        className="settings-text-input"
                        value={pendingDescription}
                        placeholder="Description..."
                        rows={3}
                        onChange={handleDescriptionChange}
                        onBlur={handleDescriptionBlur}
                    />
                    <div className="modal-toggle">
                        <button className={feed?.type === 'public' ? 'active' : ''} onClick={(e) => { e.preventDefault(); togglePrivate(); }} disabled={feed?.type === 'public'} title={`Visible to everyone${feed?.type === 'public' ? ' (current)' : ''}`}>Public</button>
                        <button className={feed?.type === 'private' ? 'active' : ''} onClick={(e) => { e.preventDefault(); togglePrivate(); }} disabled={feed?.type === 'private'} title={`${feed?.is_group ? "Visible only to followers" : "Visible only to connections"}${feed?.type === 'private' ? ' (current)' : ''}`}>Private</button>
                    </div>
                    {feed?.is_group && (
                        <button className="small-icon" onClick={toggleLock} title={feed?.is_locked ? "Allow regular followers to post" : "Prevent regular followers from posting"}>
                            {feed?.is_locked ? <><FaUnlock /><p className="icon-text">Unlock feed</p></> : <><FaLock /><p className="icon-text">Lock feed</p></>}
                        </button>
                    )}
                </div>
            </div>
            <div className="error-message">{errorMessage}</div>
        </div>
    );
};

export default FeedInfoView;
