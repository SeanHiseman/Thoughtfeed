import { useCallback, useEffect, useRef, useState } from 'react';
import { FaImage, FaPaperPlane, FaTimes } from 'react-icons/fa';
import '../../css/lessonChat.css';

// Parse assistant message into text and svg blocks
const parseChatMessage = (content) => {
    const parts = [];
    const regex = /```svg\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(content)) !== null) {
        if (match.index > lastIndex) {
            parts.push({ type: 'text', content: content.slice(lastIndex, match.index) });
        }
        parts.push({ type: 'svg', content: match[1].trim() });
        lastIndex = match.index + match[0].length;
    }
    if (lastIndex < content.length) {
        parts.push({ type: 'text', content: content.slice(lastIndex) });
    }
    return parts.length > 0 ? parts : [{ type: 'text', content }];
};

const ChatSvgDiagram = ({ svgContent }) => (
    <div
        className="chat-diagram-wrapper"
        dangerouslySetInnerHTML={{ __html: svgContent }}
    />
);

const LessonChat = ({ messages, setMessages, lessonTitle, sectionContent, sectionTitle, postId, channelId, feedId }) => {
    const [input, setInput] = useState('');
    const [image, setImage] = useState(null);
    const [imagePreview, setImagePreview] = useState(null);
    const [streaming, setStreaming] = useState(false);
    const messagesContainerRef = useRef(null);
    const fileInputRef = useRef(null);

    useEffect(() => {
        const container = messagesContainerRef.current;
        if (container) container.scrollTop = container.scrollHeight;
    }, [messages]);

    const handleImageSelect = useCallback((e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
            alert('Image must be under 5MB');
            return;
        }
        setImage(file);
        setImagePreview(URL.createObjectURL(file));
    }, []);

    const removeImage = useCallback(() => {
        setImage(null);
        setImagePreview(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    }, []);

    const sendMessage = useCallback(async () => {
        const text = input.trim();
        if (!text || streaming) return;

        const userMsg = { role: 'user', content: text, image: imagePreview };
        const currentMessages = [...messages, userMsg];
        setMessages(prev => [...prev, userMsg]);
        setInput('');
        setStreaming(true);

        setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

        try {
            const formData = new FormData();
            formData.append('message', text);
            formData.append('history', JSON.stringify(messages));
            if (lessonTitle) formData.append('lessonTitle', lessonTitle);
            if (sectionTitle) formData.append('sectionTitle', sectionTitle);
            if (sectionContent) formData.append('sectionContent', sectionContent);
            if (postId) formData.append('postId', postId);
            if (channelId) formData.append('channelId', channelId);
            if (image) formData.append('image', image);

            const response = await fetch('/api/lesson_chat', {
                method: 'POST',
                credentials: 'include',
                body: formData
            });

            if (!response.ok) {
                const err = await response.json().catch(() => ({}));
                throw new Error(err.error || 'Chat failed');
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let fullResponse = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    if (!line.startsWith('data: ')) continue;
                    try {
                        const data = JSON.parse(line.slice(6));
                        if (data.text) {
                            fullResponse += data.text;
                            setMessages(prev => {
                                const updated = [...prev];
                                updated[updated.length - 1] = { role: 'assistant', content: fullResponse };
                                return updated;
                            });
                        }
                        if (data.error) {
                            throw new Error(data.error);
                        }
                    } catch (parseErr) {
                        if (parseErr.message !== 'Stream failed') continue;
                        throw parseErr;
                    }
                }
            }
        } catch (err) {
            console.error('Chat error:', err);
            setMessages(prev => {
                const updated = [...prev];
                updated[updated.length - 1] = { role: 'assistant', content: 'Sorry, something went wrong. Please try again.' };
                return updated;
            });
        } finally {
            setStreaming(false);
            removeImage();
        }
    }, [input, image, imagePreview, messages, streaming, lessonTitle, sectionTitle, sectionContent, postId, channelId, setMessages]);

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    };

    return (
        <div className="lesson-chat">
            <div className="lesson-chat-messages" ref={messagesContainerRef}>
                {messages.length === 0 && (
                    <div className="lesson-chat-empty">
                        <p>Ask a question about this lesson and I'll help you understand.</p>
                    </div>
                )}
                {messages.map((msg, i) => {
                    const parts = msg.role === 'assistant' ? parseChatMessage(msg.content) : null;
                    return (
                        <div key={i} className={`lesson-chat-msg ${msg.role}`}>
                            {msg.image && (
                                <img src={msg.image} alt="Uploaded" className="lesson-chat-msg-image" />
                            )}
                            {parts ? (
                                parts.map((part, j) =>
                                    part.type === 'svg'
                                        ? <ChatSvgDiagram key={j} svgContent={part.content} />
                                        : part.content && <div key={j} className="lesson-chat-msg-text">{part.content.trim()}</div>
                                )
                            ) : (
                                <div className="lesson-chat-msg-text">{msg.content}</div>
                            )}
                        </div>
                    );
                })}
                {streaming && (
                    <div className="lesson-chat-typing">
                        <span /><span /><span />
                    </div>
                )}
            </div>

            <div className="lesson-chat-input-area">
                {imagePreview && (
                    <div className="lesson-chat-image-preview">
                        <img src={imagePreview} alt="Preview" />
                        <button onClick={removeImage} className="lesson-chat-remove-image"><FaTimes /></button>
                    </div>
                )}
                <div className="lesson-chat-input-row">
                    <input
                        type="file"
                        ref={fileInputRef}
                        accept="image/*"
                        onChange={handleImageSelect}
                        hidden
                    />
                    <button
                        className="lesson-chat-icon-btn"
                        onClick={() => fileInputRef.current?.click()}
                        title="Upload image"
                    >
                        <FaImage />
                    </button>
                    <textarea
                        className="lesson-chat-input"
                        value={input}
                        onChange={e => setInput(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Ask about this lesson..."
                        rows={1}
                    />
                    <button
                        className="lesson-chat-send-btn"
                        onClick={sendMessage}
                        disabled={!input.trim() || streaming}
                    >
                        <FaPaperPlane />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default LessonChat;
