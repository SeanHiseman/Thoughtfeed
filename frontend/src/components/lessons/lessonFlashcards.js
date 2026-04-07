import { useContext, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { FaDownload, FaLock, FaTimes } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { AuthContext } from '../authContext';
import api from '../../api';

const FlashcardsModal = ({ postId, user, onClose, initialFlashcards }) => {
    const { viewer } = useContext(AuthContext) || {};
    const [flashcards, setFlashcards] = useState(initialFlashcards?.length ? initialFlashcards : []);
    const [flipped, setFlipped] = useState(false);
    const [index, setIndex] = useState(0);
    const [status, setStatus] = useState(initialFlashcards?.length ? 'ready' : 'idle');
    const pollAttemptsRef = useRef(0);
    const triggeredRef = useRef(false);

    // On mount: if member and no flashcards, trigger generation then poll
    useEffect(() => {
        if (flashcards.length || !user?.has_membership || triggeredRef.current) return;
        triggeredRef.current = true;
        setStatus('loading');
        api.post(`/lesson_flashcards/${postId}`).catch(() => {});
    }, [postId, flashcards.length, user?.has_membership]);

    // Poll for flashcards while loading
    useEffect(() => {
        if (status !== 'loading' || !user?.has_membership) return;
        if (flashcards.length) { setStatus('ready'); return; }
        const interval = setInterval(async () => {
            pollAttemptsRef.current += 1;
            try {
                const { data } = await api.get(`/lesson_content/${postId}`);
                if (data.lesson_content?.flashcards?.length) {
                    setFlashcards(data.lesson_content.flashcards);
                    setStatus('ready');
                    clearInterval(interval);
                    return;
                }
            } catch {}
            if (pollAttemptsRef.current >= 24) { // 2 min
                setStatus('error');
                clearInterval(interval);
            }
        }, 5000);
        return () => clearInterval(interval);
    }, [status, postId, flashcards.length, user?.has_membership]);

    const exportCsv = () => {
        const rows = flashcards.map(f => `"${f.term.replace(/"/g, '""')}","${f.definition.replace(/"/g, '""')}"`);
        const csv = 'Term,Definition\n' + rows.join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = 'flashcards.csv';
        a.click();
    };

    const modal = (
        <div className="lesson-flashcards-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="lesson-flashcards-modal">
                <div className="lesson-flashcards-header">
                    <span className="lesson-flashcards-title">Flashcards</span>
                    <div className="lesson-flashcards-actions">
                        {flashcards.length > 0 && (
                            <button className="lesson-flashcards-export" onClick={exportCsv} title="Export CSV">
                                <FaDownload />
                            </button>
                        )}
                        <button className="lesson-flashcards-close" onClick={onClose}><FaTimes /></button>
                    </div>
                </div>

                {!user ? (
                    <div className="lesson-feature-gate">
                        <FaLock className="lesson-gate-lock-icon" />
                        <p>Sign in to use Flashcards</p>
                    </div>
                ) : !user.has_membership ? (
                    <div className="lesson-feature-gate">
                        <FaLock className="lesson-gate-lock-icon" />
                        <span>Get <Link to={`/settings/${viewer?.feed_name}/membership`}>membership</Link> to access Flashcards</span>
                    </div>
                ) : status === 'loading' ? (
                    <div className="lesson-flashcards-loading">
                        <div className="lesson-audio-spinner" />
                        <span>Creating flashcards...</span>
                    </div>
                ) : status === 'error' ? (
                    <div className="lesson-flashcards-loading">
                        <span>Failed to create flashcards.</span>
                    </div>
                ) : flashcards.length > 0 ? (
                    <>
                        <div className="lesson-flashcard-scene" onClick={() => setFlipped(f => !f)}>
                            <div className="lesson-flashcard-sizer" aria-hidden="true">
                                <span className="lesson-flashcard-label">Term</span>
                                <p>{flashcards[index]?.term}</p>
                            </div>
                            <div className="lesson-flashcard-sizer" aria-hidden="true">
                                <span className="lesson-flashcard-label">Definition</span>
                                <p>{flashcards[index]?.definition}</p>
                            </div>
                            <div className={`lesson-flashcard${flipped ? ' flipped' : ''}`}>
                                <div className="lesson-flashcard-face lesson-flashcard-front">
                                    <span className="lesson-flashcard-label">Term</span>
                                    <p>{flashcards[index]?.term}</p>
                                </div>
                                <div className="lesson-flashcard-face lesson-flashcard-back">
                                    <span className="lesson-flashcard-label">Definition</span>
                                    <p>{flashcards[index]?.definition}</p>
                                </div>
                            </div>
                        </div>
                        <div className="lesson-flashcard-nav">
                            <button
                                className="lesson-flashcard-nav-btn"
                                onClick={() => { setIndex(i => Math.max(0, i - 1)); setFlipped(false); }}
                                disabled={index === 0}
                            >‹</button>
                            <span className="lesson-flashcard-counter">{index + 1} / {flashcards.length}</span>
                            <button
                                className="lesson-flashcard-nav-btn"
                                onClick={() => { setIndex(i => Math.min(flashcards.length - 1, i + 1)); setFlipped(false); }}
                                disabled={index === flashcards.length - 1}
                            >›</button>
                        </div>
                        <p className="lesson-flashcard-hint">Click card to flip</p>
                    </>
                ) : null}
            </div>
        </div>
    );

    return ReactDOM.createPortal(modal, document.body);
};

export default FlashcardsModal;
