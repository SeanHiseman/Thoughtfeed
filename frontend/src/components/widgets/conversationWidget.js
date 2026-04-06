import api from '../../api';
import MembershipModal from '../modals/membershipModal';
import { FaCheckCircle, FaMicrophone, FaPaperPlane, FaStop, FaVolumeUp } from 'react-icons/fa';
import { useCallback, useEffect, useRef, useState } from 'react';
import '../../css/conversationWidget.css';

const convXP = (turns) => {
    const t = parseInt(turns) || 0;
    if (t >= 8) return 15;
    if (t >= 6) return 12;
    if (t >= 4) return 8;
    return 5;
};

const ConversationWidget = ({ widget, onComplete }) => {
    const data = widget.widget_data;
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const hasMembership = user?.has_membership;
    const [completed, setCompleted] = useState(false);
    const [grading, setGrading] = useState(null);
    const [input, setInput] = useState('');
    const [isRecording, setIsRecording] = useState(false);
    const [isTranscribing, setIsTranscribing] = useState(false);
    const [showMembershipModal, setShowMembershipModal] = useState(false);
    const [starterLoading, setStarterLoading] = useState(!data.messages?.length);
    const [messages, setMessages] = useState(
        data.messages?.length ? data.messages : []
    );
    const [audioUrls, setAudioUrls] = useState({});
    const [audioLoading, setAudioLoading] = useState({});
    const [translations, setTranslations] = useState({});
    const [translating, setTranslating] = useState({});

    useEffect(() => {
        if (data.messages?.length) return;
        api.post('/widget/chat/start', { widgetId: widget.widget_id })
            .then(res => {
                if (res.data?.starter) setMessages([{ role: 'assistant', content: res.data.starter }]);
                else setMessages([{ role: 'assistant', content: data.starter_message }]);
            })
            .catch(() => setMessages([{ role: 'assistant', content: data.starter_message }]))
            .finally(() => setStarterLoading(false));
    }, [widget.widget_id]);
    const [streaming, setStreaming] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const mediaRecorderRef = useRef(null);
    const audioChunksRef = useRef([]);
    const messagesRef = useRef(null);

    const turnCount = messages.filter(m => m.role === 'user').length;
    const canFinish = turnCount >= (data.min_turns || 2);
    const maxReached = turnCount >= (data.max_turns || 10);

    useEffect(() => {
        const container = messagesRef.current;
        if (container) container.scrollTop = container.scrollHeight;
    }, [messages]);

    const doSend = useCallback(async (text) => {
        if (!text.trim() || streaming || completed || maxReached) return;
        if (!hasMembership) { setShowMembershipModal(true); return; }
        const userMsg = { role: 'user', content: text.trim() };
        setMessages(prev => [...prev, userMsg]);
        setInput('');
        setStreaming(true);
        setMessages(prev => [...prev, { role: 'assistant', content: '' }]);
        try {
            const formData = new FormData();
            formData.append('message', text.trim());
            formData.append('history', JSON.stringify(messages));
            formData.append('widgetId', widget.widget_id);
            if (widget.feed_name) formData.append('subjectName', widget.feed_name);
            const response = await fetch('/api/widget/chat', {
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
                        const d = JSON.parse(line.slice(6));
                        if (d.text) {
                            fullResponse += d.text;
                            setMessages(prev => {
                                const updated = [...prev];
                                updated[updated.length - 1] = { role: 'assistant', content: fullResponse };
                                return updated;
                            });
                        }
                        if (d.error) throw new Error(d.error);
                    } catch (parseErr) {
                        if (parseErr.message !== 'Stream failed') continue;
                        throw parseErr;
                    }
                }
            }
        } catch (err) {
            console.error('Widget chat error:', err);
            setMessages(prev => {
                const updated = [...prev];
                updated[updated.length - 1] = { role: 'assistant', content: 'Sorry, something went wrong. Please try again.' };
                return updated;
            });
        } finally {
            setStreaming(false);
        }
    }, [streaming, completed, maxReached, messages, widget.widget_id, widget.feed_name]);

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            doSend(input);
        }
    };

    const handleFinish = useCallback(async () => {
        if (submitting || completed) return;
        setSubmitting(true);
        // Mark as interacted so it won't be dismissed on scroll
        window.dispatchEvent(new CustomEvent('lessonInteraction', { detail: { post_id: widget.widget_id } }));
        try {
            const res = await api.post('/widget/chat/complete', { widgetId: widget.widget_id });
            if (res.data?.success) {
                setCompleted(true);
                setGrading(res.data.grading);
                if (onComplete) onComplete({ score: res.data.score, grading: res.data.grading, turnCount });
            }
        } catch (err) {
            console.error('Widget complete error:', err);
        } finally {
            setSubmitting(false);
        }
    }, [submitting, completed, widget.widget_id, onComplete]);

    const toggleRecording = useCallback(async () => {
        if (!hasMembership) { setShowMembershipModal(true); return; }
        if (isRecording) {
            mediaRecorderRef.current?.stop();
            setIsRecording(false);
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mediaRecorder = new MediaRecorder(stream);
            mediaRecorderRef.current = mediaRecorder;
            audioChunksRef.current = [];
            mediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) audioChunksRef.current.push(e.data);
            };
            mediaRecorder.onstop = async () => {
                stream.getTracks().forEach(t => t.stop());
                const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
                if (blob.size < 1000) return;
                setIsTranscribing(true);
                try {
                    const form = new FormData();
                    form.append('audio', blob, 'voice.webm');
                    const res = await fetch('/api/transcribe_voice', {
                        method: 'POST',
                        credentials: 'include',
                        body: form
                    });
                    const d = await res.json();
                    if (d.transcription?.trim()) {
                        doSend(d.transcription.trim());
                    }
                } catch (err) {
                    console.error('Transcription error:', err);
                } finally {
                    setIsTranscribing(false);
                }
            };
            mediaRecorder.start();
            setIsRecording(true);
        } catch (err) {
            console.error('Microphone error:', err);
        }
    }, [isRecording, doSend]);

    const handleTranslate = useCallback(async (idx, text) => {
        if (translating[idx] || translations[idx]) return;
        setTranslating(prev => ({ ...prev, [idx]: true }));
        try {
            const res = await api.post('/widget/translate', { text, widgetId: widget.widget_id });
            if (res.data?.translation) {
                setTranslations(prev => ({ ...prev, [idx]: res.data.translation }));
                window.dispatchEvent(new CustomEvent('xpEarned', { detail: { amount: -1 } }));
            }
        } catch (err) {
            console.error('Translation error:', err);
        } finally {
            setTranslating(prev => ({ ...prev, [idx]: false }));
        }
    }, [translating, translations, widget.widget_id]);

    const handlePlayAudio = useCallback(async (idx) => {
        if (audioLoading[idx]) return;
        if (audioUrls[idx]) { new Audio(audioUrls[idx]).play(); return; }
        setAudioLoading(prev => ({ ...prev, [idx]: true }));
        try {
            const res = await api.post('/widget/tts', { widgetId: widget.widget_id, messageIndex: idx });
            if (res.data?.audio_url) {
                setAudioUrls(prev => ({ ...prev, [idx]: res.data.audio_url }));
                new Audio(res.data.audio_url).play();
            }
        } catch (err) {
            console.error('TTS error:', err);
        } finally {
            setAudioLoading(prev => ({ ...prev, [idx]: false }));
        }
    }, [audioLoading, audioUrls, widget.widget_id]);

    // Stop recording on unmount
    useEffect(() => {
        return () => { mediaRecorderRef.current?.stop(); };
    }, []);

    return (
        <div className="conv-widget">
            <p className="conv-widget-scenario">{data.scenario}</p>
            <div className="conv-widget-messages" ref={messagesRef}>
                {starterLoading ? (
                    <div className="conv-widget-typing"><span /><span /><span /></div>
                ) : messages.map((msg, i) => (
                    <div key={i} className={`conv-widget-msg ${msg.role}`}>
                        <div className="conv-widget-msg-text">{msg.content}</div>
                        {msg.role === 'assistant' && msg.content && (
                            <button
                                className="conv-widget-audio-btn"
                                onClick={() => handlePlayAudio(i)}
                                disabled={audioLoading[i]}
                                title="Play audio"
                            >
                                <FaVolumeUp />
                            </button>
                        )}
                        {widget.widget_type === 'conversation_practice' && msg.role === 'assistant' && !completed && (
                            translations[i] ? (
                                <p className="conv-widget-translation">{translations[i]}</p>
                            ) : (
                                <button
                                    className="conv-widget-translate-btn"
                                    onClick={() => handleTranslate(i, msg.content)}
                                    disabled={translating[i]}
                                >
                                    {translating[i] ? 'Translating...' : 'See translation (-1 XP)'}
                                </button>
                            )
                        )}
                    </div>
                ))}
                {streaming && (
                    <div className="conv-widget-typing">
                        <span /><span /><span />
                    </div>
                )}
            </div>
            {completed && grading ? (
                <div className="conv-widget-result">
                    <div className="conv-widget-result-header">
                        <FaCheckCircle className="conv-widget-result-icon" />
                        <span>Conversation complete</span>
                    </div>
                    <p className="conv-widget-feedback">{grading.feedback}</p>
                    {grading.scores && (
                        <div className="conv-widget-scores">
                            {Object.entries(grading.scores).map(([category, score]) => (
                                <div key={category} className="conv-widget-score-row">
                                    <span className="conv-widget-score-label">{category}</span>
                                    <div className="conv-widget-score-bar">
                                        <div className="conv-widget-score-fill" style={{ width: `${Math.round(score * 100)}%` }} />
                                    </div>
                                    <span className="conv-widget-score-value">{Math.round(score * 100)}%</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ) : (
                <div className="conv-widget-input-area">
                    {isRecording && (
                        <div className="conv-widget-recording">
                            <span className="conv-widget-recording-dot" />
                            Recording... tap mic to send
                        </div>
                    )}
                    {isTranscribing && (
                        <div className="conv-widget-recording">Transcribing...</div>
                    )}
                    <div className="conv-widget-input-row">
                        <button
                            className={`conv-widget-icon-btn${isRecording ? ' recording' : ''}`}
                            onClick={toggleRecording}
                            disabled={streaming || isTranscribing || maxReached}
                            title={isRecording ? 'Stop recording' : 'Voice message'}
                        >
                            {isRecording ? <FaStop /> : <FaMicrophone />}
                        </button>
                        <textarea
                            className="conv-widget-input"
                            value={input}
                            onChange={e => setInput(e.target.value)}
                            onKeyDown={handleKeyDown}
                            placeholder={maxReached ? 'Max turns reached' : isRecording ? 'Recording...' : starterLoading ? 'Loading...' : 'Type your reply...'}
                            rows={1}
                            disabled={isRecording || isTranscribing || maxReached || completed || starterLoading}
                        />
                        <button
                            className="conv-widget-send-btn"
                            onClick={() => doSend(input)}
                            disabled={!input.trim() || streaming || isRecording || isTranscribing || maxReached}
                        >
                            <FaPaperPlane />
                        </button>
                    </div>
                    {canFinish && (
                        <button
                            className="conv-widget-finish-btn"
                            onClick={handleFinish}
                            disabled={submitting || streaming}
                        >
                            {submitting ? 'Grading...' : <span>Finish conversation <span className="xp-hint">up to +{convXP(turnCount)} XP</span></span>}
                        </button>
                    )}
                    <p className="conv-widget-turn-count">
                        {turnCount}/{data.max_turns || 10} turns
                        {!canFinish && ` (${(data.min_turns || 2) - turnCount} more needed)`}
                        {' · '}<span className="xp-hint">up to +{convXP(data.max_turns || 10)} XP</span>
                    </p>
                </div>
            )}
            {showMembershipModal && (
                <MembershipModal
                    isOpen={showMembershipModal}
                    message="Get membership to practice conversations."
                    onClose={() => setShowMembershipModal(false)}
                />
            )}
        </div>
    );
};

export default ConversationWidget;
