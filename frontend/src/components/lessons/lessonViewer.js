import { useCallback, useEffect, useRef, useState } from 'react';
import { FaCheck, FaLock, FaRedo, FaTimes, FaTrophy } from 'react-icons/fa';
import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import mermaid from 'mermaid';
import api from '../../api';
import '../../css/lessonViewer.css';

const CHART_COLORS = ['#5cb832', '#6a9eff', '#e89b3e', '#a855f7', '#ef4444', '#06b6d4', '#f97316', '#ec4899'];

const MermaidDiagram = ({ chart }) => {
    const containerRef = useRef(null);
    const [svg, setSvg] = useState('');
    const [error, setError] = useState(null);

    useEffect(() => {
        if (!chart) return;
        let cancelled = false;
        const renderDiagram = async () => {
            try {
                const id = `mermaid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                const { svg: renderedSvg } = await mermaid.render(id, chart);
                if (!cancelled) setSvg(renderedSvg);
            } catch (err) {
                if (!cancelled) setError('Failed to render diagram');
            }
        };
        renderDiagram();
        return () => { cancelled = true; };
    }, [chart]);

    if (error) return <p className="small-text faded-text">{error}</p>;
    if (!svg) return <p className="small-text faded-text">Rendering diagram...</p>;
    return <div ref={containerRef} className="lesson-diagram-render" dangerouslySetInnerHTML={{ __html: svg }} />;
};

const SectionRenderer = ({ sections, lessonTitle, answers, setAnswers, writtenAnswers, setWrittenAnswers, assessments, setAssessments, assessing, setAssessing, score, setScore }) => {
    useEffect(() => {
        mermaid.initialize({
            startOnLoad: false,
            theme: 'dark',
            themeVariables: {
                primaryColor: '#1a2332',
                primaryTextColor: '#e0e0e0',
                primaryBorderColor: '#5cb832',
                lineColor: '#6a9eff',
                secondaryColor: '#2a1a3e',
                tertiaryColor: '#1a2a1a',
                fontFamily: 'inherit',
                fontSize: '14px'
            }
        });
    }, []);

    const handleAnswer = useCallback((sectionIdx, optionIdx) => {
        if (answers[sectionIdx] !== undefined) return;
        const section = sections[sectionIdx];
        const isCorrect = optionIdx === section.correct;
        setAnswers(prev => ({ ...prev, [sectionIdx]: optionIdx }));
        if (isCorrect) setScore(prev => prev + 1);
    }, [answers, sections, setAnswers, setScore]);

    const handleWrittenSubmit = async (sectionIdx) => {
        const text = writtenAnswers[sectionIdx]?.trim();
        if (!text || assessing[sectionIdx]) return;
        const section = sections[sectionIdx];
        setAssessing(prev => ({ ...prev, [sectionIdx]: true }));
        try {
            const { data } = await api.post('/assess_answer', {
                question: section.question,
                expectedAnswer: section.expected_answer,
                userAnswer: text,
                lessonTitle
            });
            if (data.success) {
                setAssessments(prev => ({ ...prev, [sectionIdx]: data.assessment }));
                setAnswers(prev => ({ ...prev, [sectionIdx]: 'written' }));
                if (data.assessment.score >= 7) setScore(prev => prev + 1);
            }
        } catch (err) {
            setAssessments(prev => ({
                ...prev,
                [sectionIdx]: { score: 0, feedback: 'Failed to assess answer. Please try again.' }
            }));
        } finally {
            setAssessing(prev => ({ ...prev, [sectionIdx]: false }));
        }
    };

    return (
        <div className="lesson-sections">
            {sections.map((section, idx) => (
                <div key={idx} className="lesson-section">
                    {section.type === 'content' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-body">
                                {section.body.split('\n\n').map((para, i) => (
                                    <p key={i}>{para}</p>
                                ))}
                            </div>
                        </div>
                    )}

                    {section.type === 'quiz' && (
                        <div className="lesson-quiz-section">
                            <p className="lesson-question">{section.question}</p>
                            <div className="lesson-options">
                                {section.options.map((option, i) => {
                                    const answered = answers[idx] !== undefined;
                                    const isSelected = answers[idx] === i;
                                    const isCorrect = i === section.correct;
                                    let optionClass = 'lesson-option';
                                    if (answered) {
                                        if (isCorrect) optionClass += ' correct';
                                        else if (isSelected) optionClass += ' incorrect';
                                        else optionClass += ' faded';
                                    }
                                    return (
                                        <button
                                            key={i}
                                            className={optionClass}
                                            onClick={() => handleAnswer(idx, i)}
                                            disabled={answered}
                                        >
                                            <span className="lesson-option-letter">{String.fromCharCode(65 + i)}</span>
                                            <span>{option}</span>
                                            {answered && isCorrect && <FaCheck className="lesson-option-icon correct-icon" />}
                                            {answered && isSelected && !isCorrect && <FaTimes className="lesson-option-icon incorrect-icon" />}
                                        </button>
                                    );
                                })}
                            </div>
                            {answers[idx] !== undefined && (
                                <div className={`lesson-explanation ${answers[idx] === section.correct ? 'explanation-correct' : 'explanation-incorrect'}`}>
                                    <p className={answers[idx] === section.correct ? 'correct-text' : 'incorrect-text'}>
                                        {answers[idx] === section.correct ? 'Correct!' : 'Incorrect'}
                                    </p>
                                    <p className="lesson-explanation-text">{section.explanation}</p>
                                </div>
                            )}
                        </div>
                    )}

                    {section.type === 'written' && (
                        <div className="lesson-quiz-section">
                            <p className="lesson-question">{section.question}</p>
                            {answers[idx] === undefined ? (
                                <div className="lesson-written-input">
                                    <textarea
                                        className="lesson-written-textarea"
                                        placeholder="Type your answer..."
                                        value={writtenAnswers[idx] || ''}
                                        onChange={(e) => {
                                            if (e.target.value.length <= 2000) {
                                                setWrittenAnswers(prev => ({ ...prev, [idx]: e.target.value }));
                                            }
                                        }}
                                        rows={4}
                                        disabled={assessing[idx]}
                                    />
                                    <div className="lesson-written-actions">
                                        <button
                                            className="lesson-skip-button"
                                            onClick={() => {
                                                setAnswers(prev => ({ ...prev, [idx]: 'skipped' }));
                                                setAssessments(prev => ({ ...prev, [idx]: { score: 0, feedback: 'Skipped' } }));
                                            }}
                                            disabled={assessing[idx]}
                                        >
                                            Skip
                                        </button>
                                        <button
                                            className="lesson-submit-button"
                                            onClick={() => handleWrittenSubmit(idx)}
                                            disabled={!writtenAnswers[idx]?.trim() || assessing[idx]}
                                        >
                                            {assessing[idx] ? 'Assessing...' : 'Submit answer'}
                                        </button>
                                    </div>
                                </div>
                            ) : answers[idx] === 'skipped' ? (
                                <div className="lesson-explanation explanation-skipped">
                                    <div className="lesson-skipped-row">
                                        <p className="skipped-text">Skipped</p>
                                        <button
                                            className="lesson-undo-button"
                                            onClick={() => {
                                                setAnswers(prev => { const next = { ...prev }; delete next[idx]; return next; });
                                                setAssessments(prev => { const next = { ...prev }; delete next[idx]; return next; });
                                            }}
                                        >
                                            Undo
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className={`lesson-explanation ${assessments[idx]?.score >= 7 ? 'explanation-correct' : 'explanation-incorrect'}`}>
                                    <div className="lesson-written-score">
                                        <span className={assessments[idx]?.score >= 7 ? 'correct-text' : 'incorrect-text'}>
                                            {assessments[idx]?.score}/10
                                        </span>
                                    </div>
                                    <p className="lesson-explanation-text">{assessments[idx]?.feedback}</p>
                                </div>
                            )}
                        </div>
                    )}

                    {section.type === 'chart' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-chart-container">
                                <ResponsiveContainer width="100%" height={300}>
                                    {section.chart_type === 'pie' ? (
                                        <PieChart>
                                            <Pie
                                                data={section.data}
                                                dataKey={section.dataKeys?.[0] || 'value'}
                                                nameKey={section.xKey || 'name'}
                                                cx="50%"
                                                cy="50%"
                                                outerRadius={100}
                                                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                                            >
                                                {section.data?.map((_, i) => (
                                                    <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                                                ))}
                                            </Pie>
                                            <Tooltip contentStyle={{ background: '#1a1a2e', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#e0e0e0' }} />
                                            <Legend />
                                        </PieChart>
                                    ) : section.chart_type === 'line' ? (
                                        <LineChart data={section.data}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                                            <XAxis dataKey={section.xKey || 'name'} stroke="rgba(255,255,255,0.4)" tick={{ fill: 'rgba(255,255,255,0.6)', fontSize: 12 }} />
                                            <YAxis stroke="rgba(255,255,255,0.4)" tick={{ fill: 'rgba(255,255,255,0.6)', fontSize: 12 }} />
                                            <Tooltip contentStyle={{ background: '#1a1a2e', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#e0e0e0' }} />
                                            <Legend />
                                            {section.dataKeys?.map((key, i) => (
                                                <Line key={key} type="monotone" dataKey={key} stroke={CHART_COLORS[i % CHART_COLORS.length]} strokeWidth={2} dot={{ fill: CHART_COLORS[i % CHART_COLORS.length], r: 4 }} />
                                            ))}
                                        </LineChart>
                                    ) : (
                                        <BarChart data={section.data}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                                            <XAxis dataKey={section.xKey || 'name'} stroke="rgba(255,255,255,0.4)" tick={{ fill: 'rgba(255,255,255,0.6)', fontSize: 12 }} />
                                            <YAxis stroke="rgba(255,255,255,0.4)" tick={{ fill: 'rgba(255,255,255,0.6)', fontSize: 12 }} />
                                            <Tooltip contentStyle={{ background: '#1a1a2e', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: '#e0e0e0' }} />
                                            <Legend />
                                            {section.dataKeys?.map((key, i) => (
                                                <Bar key={key} dataKey={key} fill={CHART_COLORS[i % CHART_COLORS.length]} radius={[4, 4, 0, 0]} />
                                            ))}
                                        </BarChart>
                                    )}
                                </ResponsiveContainer>
                            </div>
                        </div>
                    )}

                    {section.type === 'image' && section.url && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-image-container">
                                <img className="lesson-image" src={section.url} alt={section.alt || section.title} />
                                {(section.artist || section.license) && (
                                    <p className="lesson-image-credit">
                                        {section.artist && <span>{section.artist}</span>}
                                        {section.artist && section.license && <span> · </span>}
                                        {section.license && <span>{section.license}</span>}
                                        <span> · Wikimedia Commons</span>
                                    </p>
                                )}
                            </div>
                        </div>
                    )}

                    {section.type === 'diagram' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <MermaidDiagram chart={section.mermaid} />
                        </div>
                    )}

                    {section.type === 'interactive' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-interactive-container">
                                <iframe
                                    sandbox="allow-scripts"
                                    srcDoc={section.html}
                                    style={{ border: 'none', width: '100%', height: '380px' }}
                                    title={section.title}
                                />
                            </div>
                        </div>
                    )}
                </div>
            ))}
        </div>
    );
};

const LessonContent = ({ lessonContent, postId }) => {
    const [answers, setAnswers] = useState({});
    const [score, setScore] = useState(0);
    const [writtenAnswers, setWrittenAnswers] = useState({});
    const [assessments, setAssessments] = useState({});
    const [assessing, setAssessing] = useState({});
    const [showResults, setShowResults] = useState(false);

    // Course state
    const isCourse = lessonContent?.is_course === true;
    const [currentPart, setCurrentPart] = useState(1);
    const [completedParts, setCompletedParts] = useState([]);
    const [partScores, setPartScores] = useState({});
    const [parts, setParts] = useState(lessonContent?.parts || {});
    const [finalTest, setFinalTest] = useState(lessonContent?.final_test || null);
    const [finalTestScore, setFinalTestScore] = useState(null);
    const [isCompleted, setIsCompleted] = useState(false);
    const [loadingPart, setLoadingPart] = useState(false);
    const [viewingFinalTest, setViewingFinalTest] = useState(false);
    const [progressLoaded, setProgressLoaded] = useState(!isCourse);
    const partTopRef = useRef(null);

    console.log('[LessonContent] render — isCourse:', isCourse, 'postId:', postId, 'currentPart:', currentPart, 'progressLoaded:', progressLoaded, 'partsKeys:', Object.keys(parts), 'completedParts:', completedParts);

    // Load course progress on mount, then load the current part if needed
    useEffect(() => {
        console.log('[LessonContent] progress effect — isCourse:', isCourse, 'postId:', postId);
        if (!isCourse || !postId) {
            console.log('[LessonContent] progress effect SKIPPED — isCourse:', isCourse, 'postId:', postId);
            return;
        }
        const loadProgress = async () => {
            try {
                console.log('[LessonContent] fetching /course_progress/' + postId);
                const { data } = await api.get(`/course_progress/${postId}`);
                console.log('[LessonContent] progress API response:', JSON.stringify(data.progress));
                if (data.success && data.progress) {
                    const savedPart = data.progress.current_part || 1;
                    console.log('[LessonContent] setting currentPart to:', savedPart, 'completedParts:', data.progress.completed_parts);
                    setCurrentPart(savedPart);
                    setCompletedParts(data.progress.completed_parts || []);
                    setPartScores(data.progress.part_scores || {});
                    setFinalTestScore(data.progress.final_test_score || null);
                    setIsCompleted(data.progress.is_completed || false);

                    // Check if the saved part's data is available from the lessonContent prop
                    const availableParts = lessonContent?.parts || {};
                    const hasPart = !!availableParts[String(savedPart)];
                    console.log('[LessonContent] savedPart:', savedPart, 'hasPart in lessonContent:', hasPart, 'lessonContent parts keys:', Object.keys(availableParts));

                    if (savedPart > 1 && !hasPart) {
                        console.log('[LessonContent] fetching missing part', savedPart);
                        setLoadingPart(true);
                        try {
                            const partRes = await api.post('/generate_course_part', { postId, partNumber: savedPart });
                            console.log('[LessonContent] fetched part', savedPart, 'success:', partRes.data.success);
                            if (partRes.data.success) {
                                setParts(prev => ({ ...prev, [String(savedPart)]: partRes.data.part }));
                            }
                        } catch (err) {
                            console.error('Failed to load current part:', err);
                        } finally {
                            setLoadingPart(false);
                        }
                    }
                }
            } catch (err) {
                console.error('Failed to load course progress:', err);
            } finally {
                console.log('[LessonContent] setting progressLoaded = true');
                setProgressLoaded(true);
            }
        };
        loadProgress();
    }, [isCourse, postId]);

    // Sync parts from lessonContent prop
    useEffect(() => {
        if (lessonContent?.parts) setParts(lessonContent.parts);
        if (lessonContent?.final_test) setFinalTest(lessonContent.final_test);
    }, [lessonContent]);

    // Background generation: once progress loads, pre-generate all remaining parts sequentially
    const bgGeneratingRef = useRef(false);
    useEffect(() => {
        if (!isCourse || !postId || !progressLoaded || bgGeneratingRef.current) return;
        const partCount = lessonContent?.part_count || 0;
        if (partCount <= 1) return;

        bgGeneratingRef.current = true;
        const generateRemaining = async () => {
            for (let i = 2; i <= partCount; i++) {
                if (parts[String(i)]) continue;
                try {
                    const { data } = await api.post('/generate_course_part', { postId, partNumber: i });
                    if (data.success) {
                        setParts(prev => ({ ...prev, [String(i)]: data.part }));
                    }
                } catch (err) {
                    console.error(`Background generation failed for part ${i}:`, err);
                }
            }
            // Generate final test after all parts
            if (!finalTest) {
                try {
                    const { data } = await api.post('/generate_course_part', { postId, partNumber: 'final_test' });
                    if (data.success) {
                        setFinalTest(data.part);
                    }
                } catch (err) {
                    console.error('Background generation failed for final test:', err);
                }
            }
        };
        generateRemaining();
    }, [isCourse, postId, progressLoaded, lessonContent?.part_count]);

    // For flat lessons
    const sections = lessonContent?.sections || [];
    const requiredQuizzes = sections.filter(s => s.type === 'quiz').length;
    const requiredAnswered = sections.reduce((count, s, idx) => count + (s.type === 'quiz' && answers[idx] !== undefined ? 1 : 0), 0);
    const allAnswered = requiredAnswered === requiredQuizzes && requiredQuizzes > 0;

    const handleRedo = () => {
        setAnswers({});
        setWrittenAnswers({});
        setAssessments({});
        setScore(0);
        setShowResults(false);
    };

    // Course functions
    const loadPart = async (partNumber) => {
        if (parts[String(partNumber)]) return parts[String(partNumber)];
        setLoadingPart(true);
        try {
            const { data } = await api.post('/generate_course_part', { postId, partNumber });
            if (data.success) {
                setParts(prev => ({ ...prev, [String(partNumber)]: data.part }));
                return data.part;
            }
        } catch (err) {
            console.error('Failed to generate course part:', err);
        } finally {
            setLoadingPart(false);
        }
        return null;
    };

    const navigateToPart = async (partNumber) => {
        console.log('[LessonContent] navigateToPart:', partNumber, 'hasPart:', !!parts[String(partNumber)]);
        setViewingFinalTest(false);
        setAnswers({});
        setWrittenAnswers({});
        setAssessments({});
        setScore(0);
        setCurrentPart(partNumber);
        await loadPart(partNumber);
        partTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const navigateToFinalTest = async () => {
        setAnswers({});
        setWrittenAnswers({});
        setAssessments({});
        setScore(0);
        setViewingFinalTest(true);
        // Final test should already be pre-generated in the background; fallback if not
        if (!finalTest) {
            setLoadingPart(true);
            try {
                const { data } = await api.post('/generate_course_part', { postId, partNumber: 'final_test' });
                if (data.success) setFinalTest(data.part);
            } catch (err) {
                console.error('Failed to generate final test:', err);
            } finally {
                setLoadingPart(false);
            }
        }
        partTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const completePart = async (partNumber, partScore, partTotal) => {
        console.log('[LessonContent] completePart called — partNumber:', partNumber, 'score:', partScore, '/', partTotal);
        const newCompleted = [...completedParts];
        if (!newCompleted.includes(partNumber)) newCompleted.push(partNumber);
        setCompletedParts(newCompleted);
        console.log('[LessonContent] completedParts after:', newCompleted);

        const newScores = { ...partScores, [String(partNumber)]: { score: partScore, total: partTotal } };
        setPartScores(newScores);

        const nextPart = partNumber < lessonContent.part_count ? partNumber + 1 : partNumber;
        console.log('[LessonContent] saving progress — nextPart:', nextPart, 'completedPart:', partNumber);
        try {
            const { data } = await api.post('/update_course_progress', {
                postId,
                currentPart: nextPart,
                completedPart: partNumber,
                partScore: { score: partScore, total: partTotal }
            });
            console.log('[LessonContent] update_course_progress response:', JSON.stringify(data));
        } catch (err) {
            console.error('Failed to update progress:', err);
        }
    };

    const submitFinalTest = async (testScore, testTotal) => {
        setFinalTestScore({ score: testScore, total: testTotal });
        setIsCompleted(true);
        try {
            await api.post('/submit_final_test', { postId, score: testScore, total: testTotal });
        } catch (err) {
            console.error('Failed to submit final test:', err);
        }
    };

    if (!lessonContent) {
        return <p className="small-text faded-text">No lesson content available.</p>;
    }

    // ========================
    // FLAT LESSON (backward compatible)
    // ========================
    if (!isCourse) {
        if (!sections.length) {
            return <p className="small-text faded-text">No lesson content available.</p>;
        }
        return (
            <div className="lesson-container">
                <div className="lesson-progress-bar">
                    <div className="lesson-progress-fill" style={{ width: `${requiredQuizzes > 0 ? (requiredAnswered / requiredQuizzes) * 100 : 0}%` }} />
                </div>
                <h1 className="lesson-title">{lessonContent?.title}</h1>
                <SectionRenderer
                    sections={sections}
                    lessonTitle={lessonContent?.title}
                    answers={answers} setAnswers={setAnswers}
                    writtenAnswers={writtenAnswers} setWrittenAnswers={setWrittenAnswers}
                    assessments={assessments} setAssessments={setAssessments}
                    assessing={assessing} setAssessing={setAssessing}
                    score={score} setScore={setScore}
                />
                {allAnswered && (
                    <div className="lesson-complete">
                        <div className="lesson-complete-card">
                            <div className="lesson-complete-score-ring">
                                <span className="lesson-complete-score-number">{score}</span>
                                <span className="lesson-complete-score-divider">/</span>
                                <span className="lesson-complete-score-total">{requiredQuizzes}</span>
                            </div>
                            <h2>Lesson complete</h2>
                            <p className="faded-text">
                                {score === requiredQuizzes ? 'Perfect score!' :
                                 score >= requiredQuizzes * 0.7 ? 'Great job!' :
                                 'Keep learning!'}
                            </p>
                            <div className="lesson-complete-actions">
                                <button className="lesson-action-button review" onClick={handleRedo}>
                                    <FaRedo />
                                    <span>Redo lesson</span>
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    // ========================
    // COURSE VIEW
    // ========================
    if (!progressLoaded) {
        return (
            <div className="lesson-container">
                <div className="course-loading">
                    <p className="faded-text">Loading course...</p>
                </div>
            </div>
        );
    }

    const partCount = lessonContent.part_count || 0;
    const outline = lessonContent.outline || [];
    const allPartsCompleted = completedParts.length >= partCount;
    const currentPartData = viewingFinalTest ? null : parts[String(currentPart)];
    const currentSections = viewingFinalTest ? (finalTest?.sections || []) : (currentPartData?.sections || []);
    const currentRequiredQuizzes = currentSections.filter(s => s.type === 'quiz').length;
    const currentRequiredAnswered = currentSections.reduce((count, s, idx) => count + (s.type === 'quiz' && answers[idx] !== undefined ? 1 : 0), 0);

    const currentAllAnswered = currentRequiredAnswered === currentRequiredQuizzes && currentRequiredQuizzes > 0;

    // Overall progress
    const overallProgress = partCount > 0 ? (completedParts.length / (partCount + 1)) * 100 : 0; // +1 for final test

    return (
        <div className="lesson-container" ref={partTopRef}>
            {/* Course progress bar */}
            <div className="lesson-progress-bar">
                <div className="lesson-progress-fill" style={{ width: `${isCompleted ? 100 : overallProgress}%` }} />
            </div>

            <h1 className="lesson-title">{lessonContent.title}</h1>

            {/* Course navigator */}
            <div className="course-navigator">
                {outline.map((item) => {
                    const isComplete = completedParts.includes(item.part_number);
                    const isCurrent = !viewingFinalTest && currentPart === item.part_number;
                    let btnClass = 'course-part-btn';
                    if (isComplete) btnClass += ' completed';
                    if (isCurrent) btnClass += ' current';
                    return (
                        <button
                            key={item.part_number}
                            className={btnClass}
                            onClick={() => navigateToPart(item.part_number)}
                            title={item.title}
                        >
                            {isComplete ? <FaCheck className="course-part-check" /> : null}
                            <span>{item.part_number}</span>
                        </button>
                    );
                })}
                <button
                    className={`course-part-btn final-test-btn ${viewingFinalTest ? 'current' : ''} ${isCompleted ? 'completed' : ''} ${!allPartsCompleted ? 'locked' : ''}`}
                    onClick={() => allPartsCompleted && navigateToFinalTest()}
                    disabled={!allPartsCompleted}
                    title={allPartsCompleted ? 'Final Test' : 'Complete all parts to unlock'}
                >
                    {isCompleted ? <FaTrophy className="course-part-check" /> : !allPartsCompleted ? <FaLock className="course-part-lock" /> : null}
                    <span>Final</span>
                </button>
            </div>

            {/* Loading state */}
            {loadingPart && (
                <div className="course-loading">
                    <div className="course-loading-spinner" />
                    <p className="faded-text">{viewingFinalTest ? 'Generating final test...' : `Generating Part ${currentPart}...`}</p>
                </div>
            )}

            {/* Course complete card */}
            {isCompleted && !viewingFinalTest && !loadingPart && (
                <div className="lesson-complete">
                    <div className="course-complete-card">
                        <FaTrophy className="course-complete-trophy" />
                        <h2>Course Complete</h2>
                        <div className="course-score-breakdown">
                            {outline.map((item) => {
                                const ps = partScores[String(item.part_number)];
                                return (
                                    <div key={item.part_number} className="course-score-row">
                                        <span className="course-score-label">Part {item.part_number}: {item.title}</span>
                                        <span className="course-score-value">{ps ? `${ps.score}/${ps.total}` : '-'}</span>
                                    </div>
                                );
                            })}
                            <div className="course-score-row course-score-final">
                                <span className="course-score-label">Final Test</span>
                                <span className="course-score-value">{finalTestScore ? `${finalTestScore.score}/${finalTestScore.total}` : '-'}</span>
                            </div>
                        </div>
                        <p className="faded-text" style={{ marginTop: '12px' }}>
                            You can review any part by clicking on it above.
                        </p>
                    </div>
                </div>
            )}

            {/* Part content */}
            {!loadingPart && !isCompleted && viewingFinalTest && finalTest && (
                <>
                    <div className="final-test-banner">Final Test</div>
                    <SectionRenderer
                        sections={finalTest.sections || []}
                        lessonTitle={lessonContent.title}
                        answers={answers} setAnswers={setAnswers}
                        writtenAnswers={writtenAnswers} setWrittenAnswers={setWrittenAnswers}
                        assessments={assessments} setAssessments={setAssessments}
                        assessing={assessing} setAssessing={setAssessing}
                        score={score} setScore={setScore}
                    />
                    {currentAllAnswered && !isCompleted && (
                        <div className="lesson-complete">
                            <div className="lesson-complete-card">
                                <div className="lesson-complete-score-ring">
                                    <span className="lesson-complete-score-number">{score}</span>
                                    <span className="lesson-complete-score-divider">/</span>
                                    <span className="lesson-complete-score-total">{currentRequiredQuizzes}</span>
                                </div>
                                <h2>Final Test Complete</h2>
                                <p className="faded-text">
                                    {score === currentRequiredQuizzes ? 'Perfect score!' :
                                     score >= currentRequiredQuizzes * 0.7 ? 'Great job!' :
                                     'Keep studying!'}
                                </p>
                                <div className="lesson-complete-actions">
                                    <button className="lesson-action-button review" onClick={() => submitFinalTest(score, currentRequiredQuizzes)}>
                                        <FaTrophy />
                                        <span>Complete course</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}

            {!loadingPart && !viewingFinalTest && currentPartData && !(isCompleted) && (
                <>
                    <div className="course-part-header">
                        <span className="course-part-header-number">Part {currentPart}</span>
                        <h2 className="course-part-header-title">{currentPartData.title}</h2>
                    </div>
                    <SectionRenderer
                        sections={currentSections}
                        lessonTitle={lessonContent.title}
                        answers={answers} setAnswers={setAnswers}
                        writtenAnswers={writtenAnswers} setWrittenAnswers={setWrittenAnswers}
                        assessments={assessments} setAssessments={setAssessments}
                        assessing={assessing} setAssessing={setAssessing}
                        score={score} setScore={setScore}
                    />
                    {currentAllAnswered && !completedParts.includes(currentPart) && (
                        <div className="lesson-complete">
                            <div className="lesson-complete-card">
                                <div className="lesson-complete-score-ring">
                                    <span className="lesson-complete-score-number">{score}</span>
                                    <span className="lesson-complete-score-divider">/</span>
                                    <span className="lesson-complete-score-total">{currentRequiredQuizzes}</span>
                                </div>
                                <h2>Part {currentPart} complete</h2>
                                <p className="faded-text">
                                    {score === currentRequiredQuizzes ? 'Perfect score!' :
                                     score >= currentRequiredQuizzes * 0.7 ? 'Great job!' :
                                     'Keep learning!'}
                                </p>
                                <div className="lesson-complete-actions">
                                    {currentPart < partCount ? (
                                        <button className="lesson-action-button review" onClick={async () => {
                                            await completePart(currentPart, score, currentRequiredQuizzes);
                                            navigateToPart(currentPart + 1);
                                        }}>
                                            <span>Next Part</span>
                                        </button>
                                    ) : (
                                        <button className="lesson-action-button review" onClick={async () => {
                                            await completePart(currentPart, score, currentRequiredQuizzes);
                                            navigateToFinalTest();
                                        }}>
                                            <FaTrophy />
                                            <span>Take Final Test</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* Reviewing a completed part */}
            {!loadingPart && !viewingFinalTest && currentPartData && completedParts.includes(currentPart) && !isCompleted && (
                <div style={{ textAlign: 'center', padding: '12px 0' }}>
                    <p className="small-text faded-text">You have already completed this part.</p>
                </div>
            )}

            {/* Reviewing parts after course is complete */}
            {!loadingPart && !viewingFinalTest && currentPartData && isCompleted && (
                <>
                    <div className="course-part-header">
                        <span className="course-part-header-number">Part {currentPart} (Review)</span>
                        <h2 className="course-part-header-title">{currentPartData.title}</h2>
                    </div>
                    <SectionRenderer
                        sections={currentSections}
                        lessonTitle={lessonContent.title}
                        answers={answers} setAnswers={setAnswers}
                        writtenAnswers={writtenAnswers} setWrittenAnswers={setWrittenAnswers}
                        assessments={assessments} setAssessments={setAssessments}
                        assessing={assessing} setAssessing={setAssessing}
                        score={score} setScore={setScore}
                    />
                </>
            )}

            {/* Reviewing final test after course complete */}
            {!loadingPart && viewingFinalTest && isCompleted && finalTest && (
                <>
                    <div className="final-test-banner">Final Test (Review)</div>
                    <SectionRenderer
                        sections={finalTest.sections || []}
                        lessonTitle={lessonContent.title}
                        answers={answers} setAnswers={setAnswers}
                        writtenAnswers={writtenAnswers} setWrittenAnswers={setWrittenAnswers}
                        assessments={assessments} setAssessments={setAssessments}
                        assessing={assessing} setAssessing={setAssessing}
                        score={score} setScore={setScore}
                    />
                </>
            )}
        </div>
    );
};

export default LessonContent;
