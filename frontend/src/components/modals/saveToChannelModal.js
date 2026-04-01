import api from '../../api';
import '../../css/modal.css';
import { AuthContext } from '../authContext';
import { FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useContext, useEffect, useState } from 'react';

const SaveToChannelModal = ({ post, isExternal = false, onClose, onSaveComplete }) => {
    const [channels, setChannels] = useState([]);
    const [errorMessage, setErrorMessage] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [selectedChannels, setSelectedChannels] = useState([]);
    const { viewer } = useContext(AuthContext);

    useEffect(() => {
        fetchChannels();
    }, []);

    const fetchChannels = async () => {
        setLoading(true);
        try {
            const cached = localStorage.getItem('savedChannels');
            let fetchedChannels = [];
            if (cached) {
                try {
                    fetchedChannels = JSON.parse(cached);
                    setChannels(fetchedChannels);
                } catch (e) {}
            }

            const response = await api.get('/get_feed_channels/saved');
            fetchedChannels = response.data?.channels || [];
            setChannels(fetchedChannels);
            localStorage.setItem('savedChannels', JSON.stringify(fetchedChannels));

            const savedResponse = await api.get('/get_post_saved_channels', {
                params: { postId: post.post_id, isExternal }
            });
            const savedChannelIds = savedResponse.data?.channelIds || [];

            if (savedChannelIds.length === 0) {
                const mainChannel = fetchedChannels.find(c => c.channel_name === 'Main');
                if (mainChannel) setSelectedChannels([mainChannel.channel_id]);
            } else {
                setSelectedChannels(savedChannelIds);
            }
        } catch (error) {
            if (error.response?.status === 404 || error.response?.data?.channels?.length === 0) {
                try {
                    const createResponse = await api.post('/add_feed_channel', {
                        channelName: 'Main',
                        isSaved: true
                    });
                    const newChannel = createResponse.data?.newChannel;
                    if (newChannel) {
                        setChannels([newChannel]);
                        setSelectedChannels([newChannel.channel_id]);
                        localStorage.setItem('savedChannels', JSON.stringify([newChannel]));
                    }
                } catch (createError) {
                    setErrorMessage(createError.response?.data?.message || 'Error creating saved posts channel');
                }
            } else {
                setErrorMessage(error.response?.data?.message || 'Error fetching channels');
            }
        } finally {
            setLoading(false);
        }
    };

    const toggleChannelSelection = (channelId) => {
        const channel = channels.find(c => c.channel_id === channelId);
        const isMainChannel = channel?.channel_name === 'Main';
        const mainChannel = channels.find(c => c.channel_name === 'Main');

        setSelectedChannels(prev => {
            if (prev.includes(channelId)) {
                if (isMainChannel) return [];
                return prev.filter(id => id !== channelId);
            } else {
                if (!isMainChannel && mainChannel && !prev.includes(mainChannel.channel_id)) {
                    return [...prev, mainChannel.channel_id, channelId];
                }
                return [...prev, channelId];
            }
        });
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            const response = await api.post('/save_post_to_channels', {
                postId: post.post_id,
                channelIds: selectedChannels,
                isExternal,
                feedId: viewer?.feed_id,
                channelId: post.parentChannel?.channel_id || post.channel_id
            });
            if (response.data?.success) {
                if (onSaveComplete) onSaveComplete(selectedChannels.length > 0);
                onClose();
            } else {
                setErrorMessage(response.data?.message || 'Error saving post');
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error saving post');
        } finally {
            setSaving(false);
        }
    };

    return ReactDOM.createPortal(
        <div className="modal-backdrop" onClick={onClose}>
            <div className="modal-panel" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">Save Post</h3>
                    <button className="modal-x" onClick={onClose}><FaTimes /></button>
                </div>
                <div className="modal-body">
                    {errorMessage && <p className="modal-error">{errorMessage}</p>}
                    {loading ? (
                        <p className="modal-hint">Loading channels...</p>
                    ) : channels.length === 0 ? (
                        <p className="modal-hint">No channels available</p>
                    ) : (
                        <>
                            <p className="modal-hint">Select channels to save this post to:</p>
                            <div className="modal-list">
                                {channels.map(channel => (
                                    <label key={channel.channel_id} className="modal-list-item">
                                        <input
                                            type="checkbox"
                                            checked={selectedChannels.includes(channel.channel_id)}
                                            onChange={() => toggleChannelSelection(channel.channel_id)}
                                        />
                                        <span>{channel.channel_name}</span>
                                    </label>
                                ))}
                            </div>
                            <p className="modal-hint">Unselecting Main will unsave the post entirely.</p>
                        </>
                    )}
                </div>
                <div className="modal-foot">
                    <button className="modal-btn modal-btn-ghost" onClick={onClose}>Cancel</button>
                    <button
                        className="modal-btn modal-btn-primary"
                        disabled={saving || loading}
                        onClick={handleSave}
                    >
                        {saving
                            ? 'Saving...'
                            : selectedChannels.length === 0
                            ? 'Unsave Post'
                            : `Save to ${selectedChannels.length} ${selectedChannels.length === 1 ? 'channel' : 'channels'}`
                        }
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default SaveToChannelModal;
