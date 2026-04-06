import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { AuthContext } from '../authContext';
import { FaArrowRight, FaCheck, FaComments, FaDownload, FaLayerGroup, FaLock, FaPause, FaPlay, FaRedo, FaTimes, FaVolumeUp } from 'react-icons/fa';
import LessonChat from './lessonChat';
import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Label, ResponsiveContainer } from 'recharts';
import { MathText, RichText } from '../mathText';
import api from '../../api';
import { FormatNumber } from '../../functions/formatNumber';
import '../../css/lessonViewer.css';


const CHART_COLORS = ['#5cb832', '#6a9eff', '#e89b3e', '#a855f7', '#ef4444', '#06b6d4', '#f97316', '#ec4899'];


const RESIZE_SCRIPT = `<script>
(function(){
  var send = function(){
    var h = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
    parent.postMessage({type:'iframe-resize', height: h}, '*');
  };
  window.addEventListener('load', function(){ setTimeout(send, 50); });
  new MutationObserver(send).observe(document.body, {childList:true, subtree:true, attributes:true});
  window.addEventListener('resize', send);
  setTimeout(send, 200);
  setTimeout(send, 1000);
})();
</script>`;

const AutoResizeIframe = ({ html, title }) => {
    const iframeRef = useRef(null);
    const [height, setHeight] = useState(320);

    useEffect(() => {
        const handleMessage = (e) => {
            if (e.data?.type === 'iframe-resize' && e.source === iframeRef.current?.contentWindow) {
                const h = Math.max(180, Math.min(e.data.height, 600));
                setHeight(h);
            }
        };
        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, []);

    let injectedHtml = html || null;
    if (injectedHtml) {
        injectedHtml = injectedHtml.includes('</body>')
            ? injectedHtml.replace('</body>', RESIZE_SCRIPT + '</body>')
            : injectedHtml + RESIZE_SCRIPT;
    }

    return (
        <iframe
            ref={iframeRef}
            sandbox="allow-scripts"
            srcDoc={injectedHtml}
            style={{ border: 'none', width: '100%', height: `${height}px`, transition: 'height 0.2s ease' }}
            title={title}
        />
    );
};

const DiagramIframe = ({ html, title }) => (
    <iframe
        sandbox="allow-scripts"
        srcDoc={html}
        style={{ border: 'none', width: '100%', height: '600px' }}
        title={title}
    />
);

const SourcesToggle = ({ sources, open, onToggle }) => {
    if (!sources?.length) return null;
    return (
        <button className="lesson-sources-toggle" onClick={onToggle}>
            <span>Sources</span>
            <span className="lesson-sources-chevron">{open ? '▲' : '▼'}</span>
        </button>
    );
};

const SourcesPanel = ({ sources, open }) => {
    if (!sources?.length || !open) return null;
    return (
        <ol className="lesson-sources-list">
            {sources.map((src, i) => (
                <li key={i}>
                    <a href={src.url} target="_blank" rel="noopener noreferrer">{src.title}</a>
                </li>
            ))}
        </ol>
    );
};

const SectionRenderer = ({ sections, lessonTitle, postId, answers, setAnswers, writtenAnswers, setWrittenAnswers, assessments, setAssessments, assessing, setAssessing, score, setScore, user, displaySectionsRef }) => {

    // Track attempt number — increments when answers are fully cleared (redo)
    const [attemptKey, setAttemptKey] = useState(0);
    const prevAnswersEmpty = useRef(Object.keys(answers).length === 0);
    useEffect(() => {
        const isEmpty = Object.keys(answers).length === 0;
        if (isEmpty && !prevAnswersEmpty.current) {
            // Answers were just cleared — new attempt
            setAttemptKey(k => k + 1);
        }
        prevAnswersEmpty.current = isEmpty;
    }, [answers]);

    // Normalise quiz sections: pick question from bank, shuffle options (once per attempt)
    const shuffledRef = useRef(null);
    const attemptRef = useRef(attemptKey);
    const displaySections = useMemo(() => {
        const isNewAttempt = attemptKey !== attemptRef.current;
        attemptRef.current = attemptKey;

        const stripPrefix = (str) => str.replace(/^[A-Da-d][.)]\s*/, '');
        const normalizeOptions = (opts) => Array.isArray(opts)
            ? opts.map(o => stripPrefix(typeof o === 'string' ? o : (o?.text || o?.label || JSON.stringify(o))))
            : [];

        // Apply user content type filters from lesson settings
        let userSettings = {};
        try { userSettings = JSON.parse(localStorage.getItem('user'))?.lesson_settings || {}; } catch {}
        const hiddenTypes = new Set(['chart', 'diagram', 'interactive']); // charts, diagrams, and interactives are disabled
        if (userSettings.includeQuiz === false) hiddenTypes.add('quiz');
        if (userSettings.includeWritten === false) hiddenTypes.add('written');
        if (userSettings.includeImages === false) hiddenTypes.add('image');
        if (userSettings.includeVideo === false) hiddenTypes.add('video');
        // if (userSettings.includeInteractive === false || !user?.has_membership) hiddenTypes.add('interactive');

        const processed = sections.filter(s => {
            if (!s || !s.type) return false;
            if (hiddenTypes.has(s.type)) return false;
            if (s.type === 'content' && !s.body) return false;
            if (s.type === 'quiz' && !s.question && (!s.question_bank || !s.question_bank.length)) return false;
            if (s.type === 'written' && !s.question) return false;
            if (s.type === 'chart' && !s.url && (!Array.isArray(s.data) || !s.data.length)) return false;
            if (s.type === 'image' && !s.url) return false;
            if (s.type === 'video' && !s.videoId) return false;
            if ((s.type === 'diagram' || s.type === 'interactive') && !s.html && !s.url) return false;
            if (s.type === 'takeaways' && !s.items?.length && !s.body) return false;
            return true;
        }).map((s, idx) => {
            if (s.type !== 'quiz') return s;

            // Reuse cached version if same section and not a new attempt
            if (!isNewAttempt && shuffledRef.current?.[idx]?.type === 'quiz' && shuffledRef.current[idx]._srcIdx === idx) {
                return shuffledRef.current[idx];
            }

            // Pick a question: from question_bank (new format) or single question (legacy)
            let picked;
            if (Array.isArray(s.question_bank) && s.question_bank.length > 0) {
                picked = s.question_bank[Math.floor(Math.random() * s.question_bank.length)];
            } else {
                // Legacy single-question format
                picked = { question: s.question, options: s.options, correct: s.correct, explanation: s.explanation, concepts: s.concepts };
            }

            const options = normalizeOptions(picked.options);
            const correctIdx = Number(picked.correct);
            const validCorrect = !isNaN(correctIdx) && correctIdx >= 0 && correctIdx < options.length ? correctIdx : 0;
            const correctText = options[validCorrect];

            // Fisher-Yates shuffle so correct answer isn't always in the same position
            const shuffled = [...options];
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }
            return { ...s, question: picked.question, explanation: picked.explanation, concepts: picked.concepts || s.concepts || [], options: shuffled, correct: shuffled.indexOf(correctText), _srcIdx: idx };
        });
        shuffledRef.current = processed;
        if (displaySectionsRef) displaySectionsRef.current = processed;
        return processed;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sections, attemptKey]);

    const handleAnswer = useCallback((sectionIdx, optionIdx) => {
        if (answers[sectionIdx] !== undefined) return;
        const section = displaySections[sectionIdx];
        const isCorrect = optionIdx === section.correct;
        setAnswers(prev => ({ ...prev, [sectionIdx]: optionIdx }));
        if (isCorrect) setScore(prev => prev + 1);
        api.post('/award_question_xp', { correct: isCorrect, postId: postId || null, source: 'quiz_question' })
            .then(res => { if (res.data?.xpEarned) window.dispatchEvent(new CustomEvent('xpEarned', { detail: { amount: res.data.xpEarned } })); })
            .catch(() => {});
    }, [answers, displaySections, setAnswers, setScore]);

    const handleWrittenSubmit = async (sectionIdx) => {
        const text = writtenAnswers[sectionIdx]?.trim();
        if (!text || assessing[sectionIdx]) return;
        const section = displaySections[sectionIdx];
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
                if (data.xpEarned) window.dispatchEvent(new CustomEvent('xpEarned', { detail: { amount: data.xpEarned } }));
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
            {displaySections.map((section, idx) => (
                <div key={idx} className={`lesson-section lesson-section--${section.type}`}>
                    {section.type === 'content' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-body">
                                {section.body.split('\n\n').map((para, i) => (
                                    <p key={i}><RichText text={para} /></p>
                                ))}
                            </div>
                        </div>
                    )}

                    {section.type === 'quiz' && (
                        <div className="lesson-quiz-section">
                            <p className="lesson-question">
                                <MathText text={section.question} />
                                {answers[idx] === undefined && <span className="xp-hint">+5 XP</span>}
                            </p>
                            <div className="lesson-options">
                                {(section.options || []).map((option, i) => {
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
                                            <span><MathText text={option} /></span>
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
                                    <p className="lesson-explanation-text"><MathText text={section.explanation} /></p>
                                </div>
                            )}
                        </div>
                    )}

                    {section.type === 'written' && (
                        <div className="lesson-quiz-section">
                            <p className="lesson-question">
                                <MathText text={section.question} />
                                {answers[idx] === undefined && <span className="xp-hint">Up to +10 XP</span>}
                            </p>
                            {!user ? (
                                <p className="lesson-gate-message">Sign in to answer written questions.</p>
                            ) : !user.has_membership ? (
                                <p className="lesson-gate-message">Get membership to answer written questions.</p>
                            ) : answers[idx] === undefined ? (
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
                                    <p className="lesson-explanation-text"><MathText text={assessments[idx]?.feedback} /></p>
                                </div>
                            )}
                        </div>
                    )}

                    {section.type === 'chart' && (() => {
                        if (section.url) return (
                            <div className="lesson-content-section">
                                <h2 className="lesson-section-title">{section.title}</h2>
                                <div className="lesson-image-wrapper">
                                    <img src={section.url} alt={section.image_alt || section.title} className="lesson-image" />
                                </div>
                                <p className="lesson-image-credit">
                                    {section.caption && <span>{section.caption}</span>}
                                    {section.caption && section.image_source && <span> · </span>}
                                    {section.image_source && section.image_source_url
                                        ? <a href={section.image_source_url} target="_blank" rel="noopener noreferrer">{section.image_source}</a>
                                        : section.image_source && <span>{section.image_source}</span>}
                                </p>
                            </div>
                        );
                        if (!Array.isArray(section.data) || section.data.length === 0) {
                            console.error('[Chart] Missing or empty data for section:', section.title, section);
                            return null;
                        }
                        const multiSeries = (section.dataKeys?.length || 0) > 1;
                        const tooltipStyle = { background: '#1a1a2e', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: 'var(--lightest)' };
                        const tooltipLabelStyle = { color: 'var(--lightest)' };
                        const tooltipItemStyle = { color: 'var(--lightest)' };
                        const tooltipFormatter = (value, name) => {
                            const label = !multiSeries && section.yLabel ? section.yLabel : name;
                            return [typeof value === 'number' ? FormatNumber(value) : value, label];
                        };
                        const xAxisProps = { dataKey: section.xKey || 'name', stroke: 'rgba(255,255,255,0.4)', tick: { fill: 'var(--lightest)', fontSize: 12 } };
                        const yAxisProps = { stroke: 'rgba(255,255,255,0.4)', tick: { fill: 'var(--lightest)', fontSize: 12 }, tickFormatter: FormatNumber };
                        const allBarValues = (section.data || []).flatMap(d => (section.dataKeys || []).map(k => d[k]).filter(v => typeof v === 'number'));
                        const barMin = allBarValues.length ? Math.min(...allBarValues) : 0;
                        const barMax = allBarValues.length ? Math.max(...allBarValues) : 0;
                        const barSpread = barMax - barMin;
                        const barYDomain = (barMin > 0 && barMax > 0 && barSpread / barMax < 0.15)
                            ? [Math.max(0, barMin - barSpread * 3), 'auto']
                            : [0, 'auto'];
                        const barYAxisProps = { ...yAxisProps, domain: barYDomain };
                        const xLabelEl = section.xLabel ? <Label value={section.xLabel} position="insideBottom" offset={-10} fill="var(--lightest)" fontSize={14} style={{ textAnchor: 'middle' }} /> : null;
                        const yLabelEl = section.yLabel ? <Label value={section.yLabel} angle={-90} position="insideLeft" fill="var(--lightest)" fontSize={14} style={{ textAnchor: 'middle' }} /> : null;
                        const margins = { bottom: section.xLabel ? 40 : 5, left: section.yLabel ? 30 : 5 };
                        const legendStyle = { color: 'var(--lightest)' };
                        return (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-chart-container">
                                {section.source && (
                                    <p className="lesson-chart-source">
                                        Source: {section.sourceUrl
                                            ? <a href={section.sourceUrl} target="_blank" rel="noopener noreferrer">{section.source}</a>
                                            : section.source}
                                    </p>
                                )}
                                <ResponsiveContainer width="100%" height={300}>
                                    {section.chart_type === 'pie' ? (
                                        <PieChart>
                                            <Pie data={section.data} dataKey={section.dataKeys?.[0] || 'value'} nameKey={section.xKey || 'name'} cx="50%" cy="50%" outerRadius={100} label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`} labelLine={{ stroke: 'var(--lightest)' }}>
                                                {section.data.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                                            </Pie>
                                            <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} formatter={tooltipFormatter} />
                                            <Legend wrapperStyle={legendStyle} />
                                        </PieChart>
                                    ) : section.chart_type === 'line' ? (
                                        <LineChart data={section.data} margin={margins}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                                            <XAxis {...xAxisProps}>{xLabelEl}</XAxis>
                                            <YAxis {...yAxisProps}>{yLabelEl}</YAxis>
                                            <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} formatter={tooltipFormatter} />
                                            {multiSeries && <Legend wrapperStyle={legendStyle} />}
                                            {section.dataKeys?.map((key, i) => (
                                                <Line key={key} type="monotone" dataKey={key} stroke={CHART_COLORS[i % CHART_COLORS.length]} strokeWidth={2} dot={{ fill: CHART_COLORS[i % CHART_COLORS.length], r: 4 }} />
                                            ))}
                                        </LineChart>
                                    ) : (
                                        <BarChart data={section.data} margin={margins}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                                            <XAxis {...xAxisProps}>{xLabelEl}</XAxis>
                                            <YAxis {...barYAxisProps}>{yLabelEl}</YAxis>
                                            <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} formatter={tooltipFormatter} />
                                            {multiSeries && <Legend wrapperStyle={legendStyle} />}
                                            {section.dataKeys?.map((key, i) => (
                                                <Bar key={key} dataKey={key} fill={CHART_COLORS[i % CHART_COLORS.length]} radius={[4, 4, 0, 0]}>
                                                    {!multiSeries && section.data.map((_, j) => (
                                                        <Cell key={j} fill={CHART_COLORS[j % CHART_COLORS.length]} />
                                                    ))}
                                                </Bar>
                                            ))}
                                        </BarChart>
                                    )}
                                </ResponsiveContainer>
                                {section.caption && <p className="lesson-visual-caption">{section.caption}</p>}
                            </div>
                        </div>
                        );
                    })()}


                    {section.type === 'image' && section.url && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-image-wrapper">
                                <img src={section.url} alt={section.alt || section.title} className="lesson-image" onError={e => { e.target.closest('.lesson-content-section').style.display = 'none'; }} />
                            </div>
                            {(section.caption || section.source) && (
                                <p className="lesson-image-credit">
                                    {section.caption && <span>{section.caption}</span>}
                                    {section.caption && section.source && <span> · </span>}
                                    {section.source && section.sourceUrl
                                        ? <a href={section.sourceUrl} target="_blank" rel="noopener noreferrer">{section.source}</a>
                                        : section.source && <span>{section.source}</span>
                                    }
                                </p>
                            )}
                        </div>
                    )}

                    {section.type === 'video' && section.videoId && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-video-container" style={{ position: 'relative', width: '100%', paddingBottom: '56.25%' }}>
                                <iframe
                                    src={`https://www.youtube.com/embed/${section.videoId}`}
                                    title={section.title || 'Video'}
                                    style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 'none', borderRadius: '8px' }}
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                />
                            </div>
                            {section.channelTitle && (
                                <p className="lesson-image-credit">
                                    <span>{section.channelTitle}</span>
                                    <span> · YouTube</span>
                                </p>
                            )}
                        </div>
                    )}

                    {section.type === 'diagram' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            {section.url ? (
                                <>
                                    <div className="lesson-image-wrapper">
                                        <img src={section.url} alt={section.image_alt || section.title} className="lesson-image" />
                                    </div>
                                    <p className="lesson-image-credit">
                                        {section.caption && <span>{section.caption}</span>}
                                        {section.caption && section.image_source && <span> · </span>}
                                        {section.image_source && section.image_source_url
                                            ? <a href={section.image_source_url} target="_blank" rel="noopener noreferrer">{section.image_source}</a>
                                            : section.image_source && <span>{section.image_source}</span>}
                                    </p>
                                </>
                            ) : (
                                <>
                                    <div className="lesson-interactive-container">
                                        {section.html
                                            ? <DiagramIframe html={section.html} title={section.title} />
                                            : <div className="lesson-audio-loading"><div className="lesson-audio-spinner" /><p className="small-text faded-text">Building diagram…</p></div>
                                        }
                                    </div>
                                    {section.caption && <p className="lesson-visual-caption">{section.caption}</p>}
                                </>
                            )}
                        </div>
                    )}

                    {/* interactive sections disabled
                    {section.type === 'interactive' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-interactive-container">
                                {section.html
                                    ? <AutoResizeIframe html={section.html} title={section.title} />
                                    : <div className="lesson-audio-loading"><div className="lesson-audio-spinner" /><p className="small-text faded-text">Creating demo...</p></div>
                                }
                            </div>
                        </div>
                    )}
                    */}

                    {section.type === 'takeaways' && Array.isArray(section.items) && (
                        <div className="lesson-takeaways">
                            <h3 className="lesson-takeaways-title">Key Takeaways</h3>
                            <div className="lesson-takeaways-list">
                                {section.items.map((item, i) => (
                                    <div key={i} className="lesson-takeaway-item">
                                        <span className="lesson-takeaway-num">{i + 1}</span>
                                        <span><MathText text={item} /></span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            ))}
        </div>
    );
};

const POLL_INTERVAL_MS = 5000;
const POLL_MAX_ATTEMPTS = 120; // 10 minutes

const AudioPlayer = ({ postId, partKey, user, existingAudioUrl, existingTranscript, autoGenerated, isLegacyWhole }) => {
    const { viewer } = useContext(AuthContext) || {};
    const initialStatus = existingAudioUrl ? 'ready' : autoGenerated ? 'polling' : 'generate';
    const [status, setStatus] = useState(initialStatus);
    const [audioUrl, setAudioUrl] = useState(existingAudioUrl || null);
    const [transcript, setTranscript] = useState(existingTranscript || null);
    const [showTranscript, setShowTranscript] = useState(false);
    const [playing, setPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [playbackRate, setPlaybackRate] = useState(1);
    const audioRef = useRef(null);
    const pollAttemptsRef = useRef(0);

    useEffect(() => {
        if (status !== 'polling' || !user?.has_membership) return;
        const interval = setInterval(async () => {
            pollAttemptsRef.current += 1;
            try {
                const resp = await fetch(`/api/lesson_content/${postId}`, { credentials: 'include' });
                const data = await resp.json();
                const lc = data.lesson_content;
                const foundUrl = partKey ? lc?.parts?.[partKey]?.audio_url : lc?.audio_url;
                const foundTranscript = partKey ? lc?.parts?.[partKey]?.audio_transcript : lc?.audio_transcript;
                if (foundUrl) {
                    setAudioUrl(foundUrl);
                    setTranscript(foundTranscript || null);
                    setStatus('ready');
                    clearInterval(interval);
                    return;
                }
            } catch {}
            if (pollAttemptsRef.current >= POLL_MAX_ATTEMPTS) {
                setStatus('unavailable');
                clearInterval(interval);
            }
        }, POLL_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [status, postId, partKey, user?.has_membership]);

    const handleGenerate = async () => {
        try {
            await fetch(`/api/lesson_audio/${postId}`, { method: 'POST', credentials: 'include' });
        } catch {}
        pollAttemptsRef.current = 0;
        setStatus('polling');
    };

    const togglePlay = () => {
        const audio = audioRef.current;
        if (!audio) return;
        if (playing) { audio.pause(); setPlaying(false); }
        else { audio.play(); setPlaying(true); }
    };

    const formatTime = (s) => {
        const m = Math.floor(s / 60);
        return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    };

    if (!user) return (
        <div className="lesson-feature-gate">
            <FaLock className="lesson-gate-lock-icon" />
            <p>Sign in to use Audio Overview</p>
        </div>
    );

    if (!user.has_membership) return (
        <div className="lesson-feature-gate">
            <FaLock className="lesson-gate-lock-icon" />
            <span>Get <Link to={`/settings/${viewer?.feed_name}/membership`}>membership</Link> to access Audio Overview</span>
        </div>
    );

    return (
        <div className="lesson-audio-player">
            {status === 'generate' && (
                <button className="lesson-audio-generate-btn" onClick={handleGenerate}>
                    <FaVolumeUp />
                    <span>Generate audio overview</span>
                </button>
            )}
            {status === 'polling' && (
                <div className="lesson-audio-loading">
                    <div className="lesson-audio-spinner" />
                    <span>Preparing audio overview...</span>
                </div>
            )}
            {status === 'unavailable' && (
                <div className="lesson-audio-error">
                    <span>Audio unavailable.</span>
                    <button onClick={handleGenerate}>Retry</button>
                </div>
            )}
            {status === 'ready' && audioUrl && (
                <>
                    <div className="lesson-audio-controls">
                        <audio
                            ref={audioRef}
                            src={audioUrl}
                            onEnded={() => setPlaying(false)}
                            onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime || 0)}
                            onLoadedMetadata={() => setDuration(audioRef.current?.duration || 0)}
                        />
                        <button className="lesson-audio-play-btn" onClick={togglePlay}>
                            {playing ? <FaPause /> : <FaPlay />}
                        </button>
                        <div className="lesson-audio-scrub-area">
                            <span className="lesson-audio-label">{isLegacyWhole ? 'Audio Overview (Full Lesson)' : 'Audio Overview'}</span>
                            <input
                                type="range"
                                className="lesson-audio-scrubber"
                                min={0}
                                max={duration || 100}
                                step={0.1}
                                value={currentTime}
                                onChange={(e) => {
                                    const t = parseFloat(e.target.value);
                                    if (audioRef.current) audioRef.current.currentTime = t;
                                    setCurrentTime(t);
                                }}
                            />
                            <span className="lesson-audio-time">{formatTime(currentTime)}{duration ? ` / ${formatTime(duration)}` : ''}</span>
                        </div>
                        <select
                            className="lesson-audio-speed-select"
                            value={playbackRate}
                            onChange={(e) => {
                                const rate = parseFloat(e.target.value);
                                setPlaybackRate(rate);
                                if (audioRef.current) audioRef.current.playbackRate = rate;
                            }}
                        >
                            {[0.75, 1, 1.25, 1.5, 1.75, 2].map(r => (
                                <option key={r} value={r}>{r}x</option>
                            ))}
                        </select>
                        <div className="lesson-audio-downloads">
                            <a href={audioUrl} download className="lesson-audio-download-btn" title="Download audio">
                                <FaDownload /><span>MP3</span>
                            </a>
                            {transcript && (
                                <button className="lesson-audio-download-btn" title="Download transcript" onClick={() => {
                                    const a = document.createElement('a');
                                    a.href = URL.createObjectURL(new Blob([transcript], { type: 'text/plain' }));
                                    a.download = 'transcript.txt';
                                    a.click();
                                }}>
                                    <FaDownload /><span>Transcript</span>
                                </button>
                            )}
                            {transcript && (
                                <button className="lesson-audio-download-btn" onClick={() => setShowTranscript(t => !t)}>
                                    <span>{showTranscript ? 'Hide' : 'Show'} transcript</span>
                                </button>
                            )}
                        </div>
                    </div>
                    {showTranscript && transcript && (
                        <div className="lesson-audio-transcript">
                            {transcript.split(/\n\n+/).map((para, i) => <p key={i}>{para}</p>)}
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

const FlashcardsModal = ({ postId, user, onClose, initialFlashcards }) => {
    const { viewer } = useContext(AuthContext) || {};
    const [flashcards, setFlashcards] = useState(initialFlashcards?.length ? initialFlashcards : []);
    const [status, setStatus] = useState(initialFlashcards?.length ? 'ready' : 'idle');
    const [index, setIndex] = useState(0);
    const [flipped, setFlipped] = useState(false);
    const pollAttemptsRef = useRef(0);
    const triggeredRef = useRef(false);

    // On mount: if member and no flashcards, trigger generation then poll
    useEffect(() => {
        if (flashcards.length || !user?.has_membership || triggeredRef.current) return;
        triggeredRef.current = true;
        setStatus('loading');
        // Trigger on-demand generation
        fetch(`/api/lesson_flashcards/${postId}`, { method: 'POST', credentials: 'include' }).catch(() => {});
    }, [postId, flashcards.length, user?.has_membership]);

    // Poll for flashcards while loading
    useEffect(() => {
        if (status !== 'loading' || !user?.has_membership) return;
        if (flashcards.length) { setStatus('ready'); return; }
        const interval = setInterval(async () => {
            pollAttemptsRef.current += 1;
            try {
                const resp = await fetch(`/api/lesson_content/${postId}`, { credentials: 'include' });
                const data = await resp.json();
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
                            {/* Invisible sizers — drive grid cell height to fit the taller face */}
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

const LessonContent = ({ lessonContent, postId, channelId, feedId, initialChatMessages, nextLessons: nextLessonsProp, onNextLesson }) => {
    const { user, viewer } = useContext(AuthContext) || {};
    const navigate = useNavigate();
    const [generatingNode, setGeneratingNode] = useState(null);
    const [showChat, setShowChat] = useState(false);
    const [chatMessages, setChatMessages] = useState(initialChatMessages || []);
    useEffect(() => {
        if (initialChatMessages?.length && chatMessages.length === 0) {
            setChatMessages(initialChatMessages);
        }
    }, [initialChatMessages]);
    const chatToggleRef = useRef(null);
    const handleChatToggle = useCallback(() => {
        if (showChat && chatMessages.length >= 2) {
            fetch('/api/lesson_chat/save_insight', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    post_id: postId || null,
                    feed_id: feedId || null,
                    channel_id: channelId || null,
                    conversation: chatMessages.map(m => ({ role: m.role, content: m.content })),
                    section_title: null
                })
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
    const [answers, setAnswers] = useState({});
    const [score, setScore] = useState(0);
    const [writtenAnswers, setWrittenAnswers] = useState({});
    const [assessments, setAssessments] = useState({});
    const [assessing, setAssessing] = useState({});
    const [showResults, setShowResults] = useState(false);
    const displaySectionsRef = useRef([]);

    const buildQuestionResults = (answersMap, sectionsArr) => {
        const results = [];
        (sectionsArr || []).forEach((s, idx) => {
            if (s.type === 'quiz' && answersMap[idx] !== undefined) {
                results.push({
                    concepts: s.concepts || [],
                    correct: answersMap[idx] === s.correct
                });
            }
            if (s.type === 'written' && answersMap[idx] !== undefined) {
                const assessed = assessments[idx];
                results.push({
                    concepts: s.concepts || [],
                    correct: assessed?.score >= 7
                });
            }
        });
        return results;
    };
    const [showAudio, setShowAudio] = useState(false);
    const [showFlashcards, setShowFlashcards] = useState(false);
    const [sourcesOpen, setSourcesOpen] = useState(false);

    // For flat lessons — use state so interactive HTML can be patched in
    const [sections, setSections] = useState(lessonContent?.sections || []);
    useEffect(() => {
        if (lessonContent?.sections) setSections(lessonContent.sections);
    }, [lessonContent]);

    // Poll while diagram sections are still being built in the background
    // const [interactivePending, setInteractivePending] = useState(lessonContent?._interactive_pending === true); // interactives disabled
    const [diagramPending, setDiagramPending] = useState(lessonContent?._diagram_pending === true);
    useEffect(() => {
        if (!diagramPending || !postId) return;
        const interval = setInterval(async () => {
            try {
                const { data } = await api.get(`/lesson_content/${postId}`);
                if (data.success && data.lesson_content) {
                    const lc = data.lesson_content;
                    if (lc.sections) setSections(lc.sections);
                    // if (!lc._interactive_pending) setInteractivePending(false); // interactives disabled
                    if (!lc._diagram_pending) setDiagramPending(false);
                    if (!lc._diagram_pending) clearInterval(interval);
                }
            } catch (err) {
                console.error('[LessonContent] Background poll error:', err);
            }
        }, 3000);
        return () => clearInterval(interval);
    }, [diagramPending, postId]);
    const requiredQuizzes = sections.filter(s => s.type === 'quiz').length;
    const requiredAnswered = sections.reduce((count, s, idx) => count + (s.type === 'quiz' && answers[idx] !== undefined ? 1 : 0), 0);
    const allAnswered = requiredQuizzes === 0 || requiredAnswered === requiredQuizzes;
    const scoreSubmittedRef = useRef(false);

    // Submit lesson score when all quizzes are answered
    useEffect(() => {
        if (allAnswered && requiredQuizzes > 0 && postId && !scoreSubmittedRef.current) {
            scoreSubmittedRef.current = true;
            const qr = buildQuestionResults(answers, displaySectionsRef.current);
            api.post('/submit_lesson_score', { postId, score, total: requiredQuizzes, questionResults: qr })
                .then(res => {
                    if (res.data.xpEarned) window.dispatchEvent(new CustomEvent('xpEarned', { detail: { amount: res.data.xpEarned } }));
                })
                .catch(err => console.error('Failed to submit lesson score:', err));
            window.dispatchEvent(new CustomEvent('lessonCompleted', { detail: { post_id: postId } }));
        }
    }, [allAnswered, postId, requiredQuizzes, score, answers]);

    const handleRedo = () => {
        setAnswers({});
        setWrittenAnswers({});
        setAssessments({});
        setScore(0);
        setShowResults(false);
        scoreSubmittedRef.current = false;
    };

    const [localNextLessons, setLocalNextLessons] = useState(nextLessonsProp || []);
    useEffect(() => { setLocalNextLessons(nextLessonsProp || []); }, [nextLessonsProp]);

    // Lazily fetch next_lessons when not provided (e.g. lessons feed items)
    useEffect(() => {
        if (!postId || (nextLessonsProp && nextLessonsProp.length > 0)) return;
        api.get(`/knowledge/next_lessons/${postId}`)
            .then(res => { if (res.data?.next_lessons?.length) setLocalNextLessons(res.data.next_lessons); })
            .catch(() => {});
    }, [postId, nextLessonsProp]);

    // Poll for is_generating updates when any next lesson is still being created
    useEffect(() => {
        const anyGenerating = localNextLessons.some(l => l.is_generating);
        if (!anyGenerating || !postId) return;
        const interval = setInterval(async () => {
            try {
                const { data } = await api.get(`/knowledge/next_lessons/${postId}`);
                if (data.success && data.next_lessons) {
                    setLocalNextLessons(data.next_lessons);
                    if (!data.next_lessons.some(l => l.is_generating)) clearInterval(interval);
                }
            } catch {}
        }, 3000);
        return () => clearInterval(interval);
    }, [localNextLessons, postId]);

    const nextLessons = localNextLessons;
    const isKnowledgeGraph = nextLessons.some(l => l.graph_id);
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

    if (!lessonContent) {
        return <p className="small-text faded-text">No lesson content available.</p>;
    }

    if (!sections.length) {
        return <p className="small-text faded-text">No lesson content available.</p>;
    }
    return (
            <div className="lesson-container">
                <h1 className="lesson-title">{lessonContent?.title}</h1>
                {lessonContent?.is_review && lessonContent?.review_summary && (
                    <div className="lesson-review-summary">
                        <p className="lesson-review-focus">{lessonContent.review_summary.focus}</p>
                        {lessonContent.review_summary.weak_concepts?.length > 0 && (
                            <div className="lesson-review-section">
                                <span className="lesson-review-label weak">Areas to strengthen:</span>
                                <span className="lesson-review-concepts">{lessonContent.review_summary.weak_concepts.join(', ')}</span>
                            </div>
                        )}
                        {lessonContent.review_summary.strong_concepts?.length > 0 && (
                            <div className="lesson-review-section">
                                <span className="lesson-review-label strong">Building on your strengths:</span>
                                <span className="lesson-review-concepts">{lessonContent.review_summary.strong_concepts.join(', ')}</span>
                            </div>
                        )}
                    </div>
                )}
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
                {showAudio && <AudioPlayer postId={postId} partKey={null} user={user} existingAudioUrl={lessonContent?.audio_url} existingTranscript={lessonContent?.audio_transcript} autoGenerated={!!lessonContent?.audio_auto_generated} />}
                {showFlashcards && <FlashcardsModal postId={postId} user={user} onClose={() => setShowFlashcards(false)} initialFlashcards={lessonContent?.flashcards} />}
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
                    displaySectionsRef={displaySectionsRef}
                />
                {allAnswered && (
                    <div className="lesson-complete">
                        <div className="lesson-complete-card">
                            <div className="lesson-complete-score-ring">
                                <span className="lesson-complete-score-number">{score}</span>
                                <span className="lesson-complete-score-divider">/</span>
                                <span className="lesson-complete-score-total">{requiredQuizzes}</span>
                            </div>
                            <div className="lesson-complete-actions">
                                <button className="lesson-action-button review" onClick={handleRedo}>
                                    <FaRedo />
                                    <span>Redo lesson</span>
                                </button>
                            </div>
                            {isKnowledgeGraph && nextLessons.length > 0 && (
                                <div className="lesson-next-options">
                                    <h3>Continue learning</h3>
                                    <div className="lesson-next-list">
                                        {nextLessons.map(lesson => {
                                            const isGenerating = generatingNode === lesson.node_id || lesson.is_generating;
                                            const hasLesson = !!lesson.post_id;
                                            return (
                                                <button
                                                    key={lesson.node_id}
                                                    className={`lesson-next-item${!hasLesson ? ' lesson-next-generate' : ''}`}
                                                    disabled={isGenerating}
                                                    onClick={async () => {
                                                        if (onNextLesson) {
                                                            if (!hasLesson) setGeneratingNode(lesson.node_id);
                                                            await onNextLesson(lesson);
                                                            setGeneratingNode(null);
                                                        } else {
                                                            hasLesson ? navigate(lesson.url) : handleGenerateLesson(lesson);
                                                        }
                                                    }}
                                                >
                                                    <div className="lesson-next-info">
                                                        <span className="lesson-next-title">{lesson.title}</span>
                                                        {lesson.description && (
                                                            <span className="lesson-next-desc">{lesson.description}</span>
                                                        )}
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
                            {!isKnowledgeGraph && furtherLearning.length > 0 && (
                                <div className="lesson-next-options">
                                    <h3>Further learning</h3>
                                    <div className="lesson-further-list">
                                        {furtherLearning.map((item, i) => (
                                            <div key={i} className="lesson-further-item">
                                                <span className="lesson-further-title">{item.title}</span>
                                                {item.description && (
                                                    <span className="lesson-further-desc">{item.description}</span>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                <div className="lesson-bottom-row">
                    {user && (
                        <button
                            ref={chatToggleRef}
                            className={`lesson-chat-toggle${showChat ? ' active' : ''}`}
                            onClick={() => handleChatToggle()}
                        >
                            <FaComments />
                            <span>{showChat ? 'Close tutor' : 'Ask tutor'}</span>
                        </button>
                    )}
                    <SourcesToggle sources={lessonContent?.sources} open={sourcesOpen} onToggle={() => setSourcesOpen(o => !o)} />
                </div>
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
                            <span>Get <Link to={`/settings/${viewer?.feed_name}/membership`}>membership</Link> to use the tutor</span>
                          </div>
                )}
            </div>
        );
};

export default LessonContent;
