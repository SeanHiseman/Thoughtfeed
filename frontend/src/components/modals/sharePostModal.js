import api from '../../api';
import '../../css/modal.css';
import { AuthContext } from '../authContext';
import { FaChevronDown, FaChevronUp, FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useContext, useEffect, useState } from 'react';
import { ValidateTextInput } from '../../functions/validateTextInput';

const SharePostModal = ({ post, onClose }) => {
    const [connectionChats, setConnectionChats] = useState({});
    const [connections, setConnections] = useState([]);
    const [errorMessage, setErrorMessage] = useState('');
    const [expandedConnection, setExpandedConnection] = useState(null);
    const [loadingChats, setLoadingChats] = useState({});
    const [message, setMessage] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedChats, setSelectedChats] = useState([]);
    const [sending, setSending] = useState(false);
    const { user, viewer } = useContext(AuthContext);
    const maxLength = user?.has_membership ? 10000 : 1000;

    useEffect(() => {
        const storedConnections = localStorage.getItem('connections');
        if (storedConnections) {
            setConnections(JSON.parse(storedConnections));
        } else {
            fetchConnections();
        }
    }, []);

    const fetchConnections = async () => {
        try {
            const response = await api.get('/get_connections', {
                params: { feedId: viewer?.feed_id, offset: 0 }
            });
            setConnections(response.data?.connections || []);
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error fetching connections');
        }
    };

    const fetchChatsForConnection = async (connectionFeedId, connectionName) => {
        if (connectionChats[connectionFeedId]) return;
        const storedChats = localStorage.getItem('connectionChats');
        if (storedChats) {
            const parsed = JSON.parse(storedChats);
            if (parsed[connectionFeedId]) {
                setConnectionChats(prev => ({ ...prev, [connectionFeedId]: parsed[connectionFeedId] }));
                return;
            }
        }
        setLoadingChats(prev => ({ ...prev, [connectionFeedId]: true }));
        try {
            const response = await api.get(`/get_chats/${viewer?.feed_id}`, {
                params: { connectionName }
            });
            const chats = response.data?.chats || [];
            setConnectionChats(prev => ({ ...prev, [connectionFeedId]: chats }));
            const existingChats = localStorage.getItem('connectionChats');
            const parsed = existingChats ? JSON.parse(existingChats) : {};
            parsed[connectionFeedId] = chats;
            localStorage.setItem('connectionChats', JSON.stringify(parsed));
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error fetching chats');
        } finally {
            setLoadingChats(prev => ({ ...prev, [connectionFeedId]: false }));
        }
    };

    const toggleConnection = async (connection, e) => {
        if (e?.target?.closest('.modal-expand-icon')) {
            if (expandedConnection === connection.feed_id) {
                setExpandedConnection(null);
            } else {
                setExpandedConnection(connection.feed_id);
                await fetchChatsForConnection(connection.feed_id, connection.feed_name);
            }
            return;
        }
        let chats = connectionChats[connection.feed_id];
        if (!chats) {
            await fetchChatsForConnection(connection.feed_id, connection.feed_name);
            const storedChats = localStorage.getItem('connectionChats');
            if (storedChats) {
                const parsed = JSON.parse(storedChats);
                chats = parsed[connection.feed_id];
            }
        }
        if (chats && chats.length > 0) {
            const mainChat = chats.find(c => c.title === 'Main');
            if (mainChat) toggleChatSelection(mainChat, connection.feed_id);
        }
    };

    const toggleChatSelection = (chat, connectionFeedId) => {
        const existingIndex = selectedChats.findIndex(
            sc => sc.chat_id === chat.chat_id && sc.receiver_id === connectionFeedId
        );
        if (existingIndex >= 0) {
            setSelectedChats(prev => prev.filter((_, idx) => idx !== existingIndex));
        } else {
            setSelectedChats(prev => [
                ...prev,
                {
                    chat_id: chat.chat_id,
                    chat_title: chat.title,
                    connection_name: connections.find(c => c.feed_id === connectionFeedId)?.feed_name,
                    receiver_id: connectionFeedId,
                }
            ]);
        }
    };

    const isChatSelected = (chatId, connectionFeedId) => {
        return selectedChats.some(sc => sc.chat_id === chatId && sc.receiver_id === connectionFeedId);
    };

    const handleSend = async () => {
        if (selectedChats.length === 0) {
            setErrorMessage('Please select at least one chat');
            return;
        }
        const validation = ValidateTextInput(message, 0, maxLength, false);
        if (!validation.valid) {
            setErrorMessage(validation.error);
            return;
        }
        setSending(true);
        try {
            const shares = selectedChats.map(sc => ({
                chat_id: sc.chat_id,
                receiver_id: sc.receiver_id
            }));
            const response = await api.post('/send_shared_post', {
                message_text: message.trim() || null,
                post_id: post.post_id,
                sender_id: viewer?.feed_id,
                shares,
            });
            if (response.data?.success) {
                onClose();
            } else {
                setErrorMessage(response.data?.message || 'Error sharing post');
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || 'Error sharing post');
        } finally {
            setSending(false);
        }
    };

    const filteredConnections = connections.filter(c =>
        c.feed_name.toLowerCase().includes(searchQuery.toLowerCase())
    );

    return ReactDOM.createPortal(
        <div className="modal-backdrop" onClick={onClose}>
            <div className="modal-panel wide" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">Share Post</h3>
                    <button className="modal-x" onClick={onClose}><FaTimes /></button>
                </div>
                <div className="modal-body">
                    {errorMessage && <p className="modal-error">{errorMessage}</p>}
                    <input
                        className="modal-input"
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Search connections..."
                        type="text"
                        value={searchQuery}
                    />
                    <div className="modal-list">
                        {filteredConnections.length === 0 ? (
                            <p className="modal-hint">No connections found</p>
                        ) : (
                            filteredConnections.map(connection => (
                                <div key={connection.feed_id}>
                                    <div className="modal-list-item" onClick={e => toggleConnection(connection, e)}>
                                        <img className="small-feed-photo" src={connection.feed_photo} onError={e => e.currentTarget.src = '/media/site_images/blank-profile.png'} />
                                        <span>{connection.feed_name}</span>
                                        <span className="modal-expand-icon">
                                            {expandedConnection === connection.feed_id ? <FaChevronUp /> : <FaChevronDown />}
                                        </span>
                                    </div>
                                    {expandedConnection === connection.feed_id && (
                                        <div className="modal-chats-sub">
                                            {loadingChats[connection.feed_id] ? (
                                                <p className="modal-hint">Loading chats...</p>
                                            ) : connectionChats[connection.feed_id]?.length === 0 ? (
                                                <p className="modal-hint">No chats available</p>
                                            ) : (
                                                connectionChats[connection.feed_id]?.map(chat => (
                                                    <label key={chat.chat_id} className="modal-list-item">
                                                        <input
                                                            type="checkbox"
                                                            checked={isChatSelected(chat.chat_id, connection.feed_id)}
                                                            onChange={() => toggleChatSelection(chat, connection.feed_id)}
                                                        />
                                                        <span>{chat.title}</span>
                                                    </label>
                                                ))
                                            )}
                                        </div>
                                    )}
                                </div>
                            ))
                        )}
                    </div>
                    {selectedChats.length > 0 && (
                        <div className="modal-tags">
                            {selectedChats.map((sc, idx) => (
                                <span key={idx} className="modal-tag">
                                    {sc.connection_name} - {sc.chat_title}
                                    <span
                                        className="modal-tag-remove"
                                        onClick={() => toggleChatSelection(
                                            { chat_id: sc.chat_id, title: sc.chat_title },
                                            sc.receiver_id
                                        )}
                                    >
                                        <FaTimes />
                                    </span>
                                </span>
                            ))}
                        </div>
                    )}
                    <label className="modal-label">Add a message (optional)</label>
                    <textarea
                        className="modal-input"
                        onChange={e => {
                            const input = e.target.value;
                            const validation = ValidateTextInput(input, 0, maxLength, false);
                            if (!validation.valid && input.length > maxLength) return;
                            setMessage(input);
                        }}
                        placeholder="Say something about this post..."
                        rows={3}
                        value={message}
                    />
                    <p className="modal-hint">{message.length}/{maxLength}</p>
                </div>
                <div className="modal-foot">
                    <button className="modal-btn modal-btn-ghost" onClick={onClose}>Cancel</button>
                    <button
                        className="modal-btn modal-btn-primary"
                        disabled={selectedChats.length === 0 || sending}
                        onClick={handleSend}
                    >
                        {sending
                            ? 'Sharing...'
                            : `Share to ${selectedChats.length} ${selectedChats.length === 1 ? 'chat' : 'chats'}`
                        }
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default SharePostModal;
