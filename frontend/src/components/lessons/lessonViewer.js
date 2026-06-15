import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthContext } from '../authContext';
import { FaArrowLeft, FaArrowRight, FaChevronDown, FaChevronUp, FaComments, FaLayerGroup, FaLock, FaRedo, FaVolumeUp } from 'react-icons/fa';
import AudioPlayer from './lessonAudioPlayer';
import FlashcardsModal from './lessonFlashcards';
import LessonChat from './lessonChat';
import SectionRenderer from './lessonSectionRenderer';
import { SourcesPanel, SourcesToggle } from './lessonSources';
import api from '../../api';
import '../../css/lessonViewer.css';

const LessonContent = ({ lessonContent, openNextIds = new Set(), openPrevIds = new Set(), postId, channelId, feedId, hideNextLessons = false, hidePrevLessons = false, initialChatMessages, maxSections, nextLessons: nextLessonsProp, onNextLesson, onNextLessonsUpdate, onPrevLesson, onPrevLessonsUpdate, prevLessons: prevLessonsProp }) => {
    const { user, viewer } = useContext(AuthContext) || {};
    const navigate = useNavigate();
    const [answers, setAnswers] = useState({});
    const [assessments, setAssessments] = useState({});
    const [assessing, setAssessing] = useState({});
    const [chatMessages, setChatMessages] = useState(initialChatMessages || []);
    const [generatingNode, setGeneratingNode] = useState(null);
    const [score, setScore] = useState(0);
    const [sections, setSections] = useState(lessonContent?.sections || []);
    const [showAudio, setShowAudio] = useState(false);
    const [showChat, setShowChat] = useState(false);
    const [showFlashcards, setShowFlashcards] = useState(false);
    const [showResults, setShowResults] = useState(false);
    const [sourcesOpen, setSourcesOpen] = useState(false);
    const [writtenAnswers, setWrittenAnswers] = useState({});
    const chatToggleRef = useRef(null);
    const displaySectionsRef = useRef([]);
    const scoreSubmittedRef = useRef(false);

    useEffect(() => {
        if (initialChatMessages?.length && chatMessages.length === 0) setChatMessages(initialChatMessages);
    }, [initialChatMessages]);

    useEffect(() => {
        if (lessonContent?.sections) setSections(lessonContent.sections);
    }, [lessonContent]);

    // Poll while diagram sections are still being built in the background
    // const [diagramPending, setDiagramPending] = useState(lessonContent?._diagram_pending === true); // diagrams disabled
    // useEffect(() => { ... }, [diagramPending, postId]); // diagrams disabled

    const requiredQuizzes = sections.filter(s => s.type === 'quiz').length;
    const requiredAnswered = sections.reduce((count, s, idx) => count + (s.type === 'quiz' && answers[idx] !== undefined ? 1 : 0), 0);
    const allAnswered = requiredQuizzes === 0 || requiredAnswered === requiredQuizzes;

    const buildQuestionResults = (answersMap, sectionsArr) => {
        const results = [];
        (sectionsArr || []).forEach((s, idx) => {
            if (s.type === 'quiz' && answersMap[idx] !== undefined) {
                const correct = s.format === 'input' ? answersMap[idx] === true : answersMap[idx] === s.correct;
                results.push({
                    concepts: s.concepts || [],
                    correct,
                    question: s.question,
                    format: s.format || null,
                    options: s.options,
                    correct_index: s.correct,
                    accepted_answers: s.accepted_answers,
                    explanation: s.explanation,
                    source_content: s._sourceContent || null
                });
            }
            if (s.type === 'written' && answersMap[idx] !== undefined) {
                results.push({ concepts: s.concepts || [], correct: assessments[idx]?.score >= 7 });
            }
        });
        return results;
    };

    // Submit lesson score when all quizzes are answered
    useEffect(() => {
        if (allAnswered && requiredQuizzes > 0 && postId && !scoreSubmittedRef.current) {
            scoreSubmittedRef.current = true;
            const submitScore = async () => {
                try {
                    const qr = buildQuestionResults(answers, displaySectionsRef.current);
                    const res = await api.post('/submit_lesson_score',{
                        postId,
                        score,
                        total: requiredQuizzes,
                        questionResults: qr
                    });
                    if (res.data?.xpEarned) {
                        window.dispatchEvent(
                            new CustomEvent('xpEarned',{
                                detail:{amount:res.data.xpEarned}
                            })
                        );
                    }
                }
                catch(err){
                    console.error('Failed to submit lesson score:',err);
                }
            };
            submitScore();
            window.dispatchEvent(
                new CustomEvent('lessonCompleted',{
                    detail:{post_id:postId}
                })
            );
        }
    },[allAnswered,postId,requiredQuizzes,score,answers]);

    const handleRedo = () => {
        setAnswers({});
        setAssessments({});
        setScore(0);
        setShowResults(false);
        setWrittenAnswers({});
        scoreSubmittedRef.current = false;
    };

    const handleChatToggle = useCallback(() => {
        if (showChat && chatMessages.length >= 2) {
            api.post('/lesson_chat/save_insight', {
                post_id: postId || null,
                feed_id: feedId || null,
                channel_id: channelId || null,
                conversation: chatMessages.map(m => ({ role: m.role, content: m.content })),
                section_title: null
            }).catch(() => {});
        }
        const btn = chatToggleRef.current;
        const prevY = btn?.getBoundingClientRect().top;
        setShowChat(prev => {
            requestAnimationFrame(() => {
                if (btn && prevY != null) {
                    const newY = btn.getBoundingClientRect().top;
                    window.scrollBy(0, newY - prevY);
                }
            });
            return !prev;
        });
    }, [showChat, chatMessages, postId, feedId, channelId]);

    const [localNextLessons, setLocalNextLessons] = useState(nextLessonsProp || []);
    useEffect(() => { setLocalNextLessons(nextLessonsProp || []); }, [nextLessonsProp]);

    const [localPrevLessons, setLocalPrevLessons] = useState((prevLessonsProp || []).slice(0, 3));
    const [showPrevLessons, setShowPrevLessons] = useState(false);
    useEffect(() => { setLocalPrevLessons((prevLessonsProp || []).slice(0, 3)); }, [prevLessonsProp]);
    useEffect(() => {
        if (onPrevLessonsUpdate) onPrevLessonsUpdate(localPrevLessons);
    }, [localPrevLessons, onPrevLessonsUpdate]);

    useEffect(() => {
        const anyGenerating = localNextLessons.some(l=>l.is_generating);
        if (!anyGenerating || !postId) return;
        const interval = setInterval(async () => {
            try{
                const {data} = await api.get(`/knowledge/next_lessons/${postId}`);
                if (data.success && data.next_lessons){
                    const limitedLessons = data.next_lessons.slice(0, 3);
                    setLocalNextLessons(limitedLessons);
                    if (!limitedLessons.some(l=>l.is_generating)){
                        clearInterval(interval);
                    }
                }
            }
            catch{}
        },3000);
        return ()=>clearInterval(interval);
    },[localNextLessons,postId]);

    const nextLessons = localNextLessons.slice(0, 3);
    const isKnowledgeGraph = nextLessons.some(l => l.graph_id);

    useEffect(() => {
        if (onNextLessonsUpdate) onNextLessonsUpdate(localNextLessons);
    }, [localNextLessons, onNextLessonsUpdate]);
    const furtherLearning = !isKnowledgeGraph ? (lessonContent?.further_learning || []) : [];

    const handleGenerateLesson = async (lesson) => {
        if (!lesson.graph_id || !lesson.node_id) return;
        setGeneratingNode(lesson.node_id);
        try {
            const { data } = await api.post('/generate_lesson', {
                prompt: lesson.title,
                graphId: lesson.graph_id,
                graphNodeId: lesson.node_id
            }, { timeout: 310000 });
            if (data.post_id) {
                const channelUrl = lesson.channel_url || '/' + window.location.pathname.split('/').slice(1, 4).join('/');
                navigate(`${channelUrl}/${data.post_id}`);
            }
        } catch {}
        setGeneratingNode(null);
    };

    if (!lessonContent || !sections.length) {
        return <p className="small-text faded-text">No lesson content available.</p>;
    }

    return (
        <div className="lesson-container">
            {!hidePrevLessons && localPrevLessons.length > 0 && (
                <div className="lesson-next-options">
                    <button className="lesson-section-toggle" onClick={() => setShowPrevLessons(p => !p)}>
                        <h2 className="lesson-section-title">Previous</h2>
                        {showPrevLessons ? <FaChevronUp /> : <FaChevronDown />}
                    </button>
                    {showPrevLessons && (
                        <div className="lesson-next-list">
                            {localPrevLessons.map(lesson => (
                                <button
                                    key={lesson.node_id || lesson.post_id}
                                    className={`lesson-next-item${openPrevIds.has(String(lesson.post_id)) ? ' open' : ''}`}
                                    onClick={() => {
                                        if (onPrevLesson) onPrevLesson(lesson);
                                        else if (lesson.url) navigate(lesson.url.replace('/g/', '/s/'));
                                    }}
                                >
                                    <div className="lesson-next-info">
                                        <span className="lesson-next-title">{lesson.title}</span>
                                        {lesson.description && <span className="lesson-next-desc">{lesson.description}</span>}
                                    </div>
                                    <FaArrowLeft className="lesson-next-arrow" />
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}
            <h1 className="lesson-title">{lessonContent?.title}</h1>
            <div className="lesson-toolbar">
                <button className={`lesson-toolbar-btn${showAudio ? ' active' : ''}`} onClick={() => setShowAudio(a => !a)}>
                    <FaVolumeUp />
                    <span>Audio</span>
                </button>
                <button className="lesson-toolbar-btn" onClick={() => setShowFlashcards(true)}>
                    <FaLayerGroup />
                    <span>Flashcards</span>
                </button>
            </div>
            {showAudio && (
                <AudioPlayer
                    postId={postId}
                    partKey={null}
                    user={user}
                    existingAudioUrl={lessonContent?.audio_url}
                    existingTranscript={lessonContent?.audio_transcript}
                    autoGenerated={!!lessonContent?.audio_auto_generated}
                />
            )}
            {showFlashcards && (
                <FlashcardsModal
                    postId={postId}
                    user={user}
                    onClose={() => setShowFlashcards(false)}
                    initialFlashcards={lessonContent?.flashcards}
                />
            )}
            <SectionRenderer
                sections={sections}
                lessonTitle={lessonContent?.title}
                postId={postId}
                answers={answers} setAnswers={setAnswers}
                writtenAnswers={writtenAnswers} setWrittenAnswers={setWrittenAnswers}
                assessments={assessments} setAssessments={setAssessments}
                assessing={assessing} setAssessing={setAssessing}
                score={score} setScore={setScore}
                user={user}
                viewer={viewer}
                displaySectionsRef={displaySectionsRef}
                maxSections={maxSections}
            />
            {!hideNextLessons && isKnowledgeGraph && nextLessons.length > 0 && (
                <div className="lesson-next-options">
                    <h2 className="lesson-section-title">Next:</h2>
                    <div className="lesson-next-list">
                        {nextLessons.map(lesson => {
                            const hasLesson = !!lesson.post_id;
                            const isGenerating = generatingNode === lesson.node_id || lesson.is_generating;
                            return (
                                <button
                                    key={lesson.node_id}
                                    className={`lesson-next-item${!hasLesson ? ' lesson-next-generate' : ''}${hasLesson && openNextIds.has(String(lesson.post_id)) ? ' open' : ''}`}
                                    disabled={isGenerating}
                                    onClick={async () => {
                                        if (onNextLesson) {
                                            if (!hasLesson) setGeneratingNode(lesson.node_id);
                                            await onNextLesson(lesson);
                                            setGeneratingNode(null);
                                        } else {
                                            hasLesson ? navigate(lesson.url?.replace('/g/','/s/')) : handleGenerateLesson(lesson);
                                        }
                                    }}
                                >
                                    <div className="lesson-next-info">
                                        <span className="lesson-next-title">{lesson.title}</span>
                                        {lesson.description && <span className="lesson-next-desc">{lesson.description}</span>}
                                    </div>
                                    {isGenerating
                                        ? <span className="lesson-next-generating">Creating lesson...</span>
                                        : hasLesson
                                            ? <FaArrowRight className="lesson-next-arrow" />
                                            : <span className="lesson-next-badge">Create lesson</span>
                                    }
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
            {!maxSections && (
                <div className="lesson-bottom-row">
                    {user && (
                        <button
                            ref={chatToggleRef}
                            className={`lesson-chat-toggle${showChat ? ' active' : ''}`}
                            onClick={handleChatToggle}
                        >
                            <FaComments />
                            <span>{showChat ? 'Close Tutor' : 'Ask Tutor'}</span>
                        </button>
                    )}
                    {lessonContent?.sources && (
                        <SourcesToggle sources={lessonContent?.sources} open={sourcesOpen} onToggle={() => setSourcesOpen(o => !o)} />
                    )}
                </div>
            )}
            <SourcesPanel sources={lessonContent?.sources} open={sourcesOpen} />
            {user && showChat && (
                user.has_membership
                    ? <LessonChat
                        messages={chatMessages}
                        setMessages={setChatMessages}
                        lessonTitle={lessonContent?.title}
                        sectionTitle={null}
                        sectionContent={sections.filter(s => s.type === 'content').map(s => s.text).join('\n').slice(0, 2000)}
                        postId={postId}
                        channelId={channelId}
                        feedId={feedId}
                    />
                    : <div className="lesson-feature-gate">
                        <FaLock className="lesson-gate-lock-icon" />
                        <span>Get <Link to={`/settings/${viewer?.feed_name}/membership`}>membership</Link> to use Tutor</span>
                    </div>
            )}
        </div>
    );
};

export default LessonContent;
