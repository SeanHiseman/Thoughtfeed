import AuthCard from '../../components/authCard';
import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import '../../css/welcome.css';
import { FaArrowRight, FaBookOpen, FaCheck, FaChartBar, FaFileAlt, FaFilePdf, FaGraduationCap, FaHeadphones, FaLightbulb, FaRoute, FaSitemap, FaSlideshare, FaTimes, FaTrophy, FaUpload, FaUserCircle, FaUsers, FaVideo } from 'react-icons/fa';
import { MathText } from '../../components/mathText';

const WelcomeHome = () => {
    const [quizAnswer, setQuizAnswer] = useState(null);

    useEffect(() => {
        document.title = "Welcome to Thoughtfeed";
    }, []);

    const handleQuizAnswer = (index) => {
        if (quizAnswer !== null) return;
        setQuizAnswer(index);
    };

    const quizCorrectIndex = 1;

    return (
        <>
            <div className="welcome-grid-bg" />
            <div className="welcome-container">
                {/* Hero */}
                <section className="welcome-hero">
                    <h2 className="welcome-brand">Thoughtfeed</h2>
                    <h1 className="welcome-text">
                        Scroll smarter.
                    </h1>
                    <p className="welcome-subtitle">
                        Create a personalised feed of lessons on any subject.
                    </p>
                    <div className="welcome-hero-pillars">
                        <div className="welcome-pillar">
                            <FaGraduationCap className="welcome-pillar-icon" style={{ color: 'var(--color-accent-orange)' }} />
                            <span>Lessons on anything</span>
                        </div>
                        <div className="welcome-pillar-divider" />
                        <div className="welcome-pillar">
                            <FaSitemap className="welcome-pillar-icon" style={{ color: 'var(--color-accent-blue)' }} />
                            <span>Knowledge graphs</span>
                        </div>
                        <div className="welcome-pillar-divider" />
                        <div className="welcome-pillar">
                            <FaBookOpen className="welcome-pillar-icon" style={{ color: 'var(--color-accent-green)' }} />
                            <span>Multi-subject feeds</span>
                        </div>
                    </div>
                    <AuthCard />
                    <Link to="/explore" className="welcome-explore-link">
                        <FaArrowRight />
                        <span>Explore lessons</span>
                    </Link>
                </section>
                {/* Feed preview */}
                <section className="welcome-showcase">
                    <div className="welcome-showcase-content">
                        <div className="welcome-showcase-text">
                            <h2 className="welcome-section-title">Your personalised feed</h2>
                            <p className="welcome-section-body">
                                Follow subjects you care about and your feed fills with lessons
                                matched to your interests. Scroll through, dive in, and pick up
                                where you left off.
                            </p>
                        </div>
                        <div className="welcome-showcase-visual">
                            <div className="welcome-mock-feed">
                                <div className="welcome-feed-card">
                                    <div className="welcome-feed-progress" style={{ width: '100%' }} />
                                    <div className="welcome-feed-card-body">
                                        <p className="welcome-feed-title">Introduction to Stoic Philosophy</p>
                                        <p className="welcome-feed-subject">Philosophy</p>
                                        <div className="welcome-feed-footer">
                                            <span className="welcome-feed-score complete">5/5</span>
                                            <span className="welcome-feed-date">2h ago</span>
                                        </div>
                                    </div>
                                </div>
                                <div className="welcome-feed-card">
                                    <div className="welcome-feed-progress" style={{ width: '60%' }} />
                                    <div className="welcome-feed-card-body">
                                        <p className="welcome-feed-title">How Black Holes Form</p>
                                        <p className="welcome-feed-subject">Astrophysics</p>
                                        <div className="welcome-feed-footer">
                                            <span className="welcome-feed-score">3/5</span>
                                            <span className="welcome-feed-date">5h ago</span>
                                        </div>
                                    </div>
                                </div>
                                <div className="welcome-feed-card">
                                    <div className="welcome-feed-card-body">
                                        <p className="welcome-feed-title">Supply and Demand Explained</p>
                                        <p className="welcome-feed-subject">Economics</p>
                                        <div className="welcome-feed-footer">
                                            <span className="welcome-feed-new">New</span>
                                            <span className="welcome-feed-date">8h ago</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
                {/* Lesson showcase */}
                <section className="welcome-showcase">
                    <div className="welcome-showcase-content">
                        <div className="welcome-showcase-text">
                            <h2 className="welcome-section-title">Lessons that go deeper</h2>
                            <p className="welcome-section-body">
                                Every lesson is more than just text. Create rich, multi-format lessons
                                that include everything you need to truly understand a topic.
                            </p>
                            <ul className="welcome-feature-list">
                                <li><FaCheck className="welcome-check" /> Interactive quizzes with instant feedback</li>
                                <li><FaCheck className="welcome-check" /> Written questions with personalised assessment</li>
                                <li><FaCheck className="welcome-check" /> Interactive charts, plots, and data visualisations</li>
                                <li><FaCheck className="welcome-check" /> Videos, images, and diagrams</li>
                                <li><FaCheck className="welcome-check" /> Audio overviews you can listen to</li>
                                <li><FaCheck className="welcome-check" /> Flashcards and key takeaways for revision</li>
                            </ul>
                        </div>
                        <div className="welcome-showcase-visual">
                            <div className="welcome-mock-lesson">
                                <div className="welcome-mock-header">
                                    <span className="welcome-mock-dot" />
                                    <span className="welcome-mock-dot" />
                                    <span className="welcome-mock-dot" />
                                </div>
                                <div className="welcome-mock-body">
                                    <div className="welcome-mock-title-bar" />
                                    <div className="welcome-mock-text-line" />
                                    <div className="welcome-mock-text-line short" />
                                    <div className="welcome-mock-section">
                                        <FaChartBar className="welcome-mock-icon" />
                                        <span>Data visualisation</span>
                                    </div>
                                    <div className="welcome-mock-section">
                                        <FaLightbulb className="welcome-mock-icon" />
                                        <span>Quiz question</span>
                                    </div>
                                    <div className="welcome-mock-section">
                                        <FaVideo className="welcome-mock-icon" />
                                        <span>Video</span>
                                    </div>
                                    <div className="welcome-mock-section">
                                        <FaHeadphones className="welcome-mock-icon" />
                                        <span>Audio overview</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
                <section className="welcome-showcase reverse">
                    <div className="welcome-showcase-content">
                        <div className="welcome-showcase-visual">
                            <div className="welcome-mock-graph">
                                <svg viewBox="0 0 440 300" className="welcome-graph-svg">
                                    <defs>
                                        <marker id="wg-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                                            <path d="M0,1 L10,5 L0,9 Z" fill="var(--light)" />
                                        </marker>
                                    </defs>
                                    {/* Edges — depth 0 to 1 */}
                                    <line x1="220" y1="48" x2="90" y2="92" stroke="rgba(16,185,129,0.3)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    <line x1="220" y1="48" x2="220" y2="92" stroke="rgba(16,185,129,0.3)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    <line x1="220" y1="48" x2="350" y2="92" stroke="rgba(16,185,129,0.3)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    {/* Edges — depth 1 to 2 */}
                                    <line x1="90" y1="122" x2="90" y2="172" stroke="rgba(16,185,129,0.3)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    <line x1="220" y1="122" x2="90" y2="172" stroke="rgba(16,185,129,0.3)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    <line x1="220" y1="122" x2="220" y2="172" stroke="rgba(251,191,36,0.3)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    <line x1="350" y1="122" x2="220" y2="172" stroke="rgba(251,191,36,0.3)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    <line x1="350" y1="122" x2="350" y2="172" stroke="rgba(59,130,246,0.3)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    {/* Cross-link */}
                                    <line x1="220" y1="122" x2="350" y2="172" stroke="var(--dark-line)" strokeWidth="1" strokeDasharray="4" markerEnd="url(#wg-arrow)" />
                                    {/* Edges — depth 2 to 3 */}
                                    <line x1="90" y1="202" x2="155" y2="252" stroke="rgba(115,116,132,0.25)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    <line x1="220" y1="202" x2="155" y2="252" stroke="rgba(115,116,132,0.25)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    <line x1="220" y1="202" x2="285" y2="252" stroke="rgba(115,116,132,0.25)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    <line x1="350" y1="202" x2="285" y2="252" stroke="rgba(115,116,132,0.25)" strokeWidth="1.5" markerEnd="url(#wg-arrow)" />
                                    {/* Depth 0 — completed */}
                                    <rect x="170" y="18" width="100" height="30" rx="6" fill="rgba(16,185,129,0.1)" stroke="#10b981" strokeWidth="1.5" />
                                    <text x="220" y="38" textAnchor="middle" fill="var(--lightest)" fontSize="11" fontWeight="600">Intro</text>
                                    {/* Depth 1 — all completed */}
                                    <rect x="40" y="92" width="100" height="30" rx="6" fill="rgba(16,185,129,0.1)" stroke="#10b981" strokeWidth="1.5" />
                                    <text x="90" y="112" textAnchor="middle" fill="var(--lightest)" fontSize="11">Topic A</text>
                                    <rect x="170" y="92" width="100" height="30" rx="6" fill="rgba(16,185,129,0.1)" stroke="#10b981" strokeWidth="1.5" />
                                    <text x="220" y="112" textAnchor="middle" fill="var(--lightest)" fontSize="11">Topic B</text>
                                    <rect x="300" y="92" width="100" height="30" rx="6" fill="rgba(16,185,129,0.1)" stroke="#10b981" strokeWidth="1.5" />
                                    <text x="350" y="112" textAnchor="middle" fill="var(--lightest)" fontSize="11">Topic C</text>
                                    {/* Depth 2 — mixed states */}
                                    <rect x="40" y="172" width="100" height="30" rx="6" fill="rgba(16,185,129,0.1)" stroke="#10b981" strokeWidth="1.5" />
                                    <text x="90" y="192" textAnchor="middle" fill="var(--lightest)" fontSize="11">Topic D</text>
                                    <rect x="170" y="172" width="100" height="30" rx="6" fill="rgba(251,191,36,0.1)" stroke="#fbbf24" strokeWidth="2" />
                                    <text x="220" y="192" textAnchor="middle" fill="#fbbf24" fontSize="11" fontWeight="600">Topic E</text>
                                    <rect x="300" y="172" width="100" height="30" rx="6" fill="rgba(59,130,246,0.08)" stroke="#3b82f6" strokeWidth="1.5" />
                                    <text x="350" y="192" textAnchor="middle" fill="var(--lightest)" fontSize="11">Topic F</text>
                                    {/* Depth 3 — locked */}
                                    <rect x="105" y="252" width="100" height="30" rx="6" fill="rgba(115,116,132,0.06)" stroke="rgba(115,116,132,0.4)" strokeWidth="1.5" />
                                    <text x="155" y="272" textAnchor="middle" fill="var(--light)" fontSize="11">Topic G</text>
                                    <rect x="235" y="252" width="100" height="30" rx="6" fill="rgba(115,116,132,0.06)" stroke="rgba(115,116,132,0.4)" strokeWidth="1.5" />
                                    <text x="285" y="272" textAnchor="middle" fill="var(--light)" fontSize="11">Topic H</text>
                                </svg>
                            </div>
                        </div>
                        <div className="welcome-showcase-text">
                            <h2 className="welcome-section-title">Visual learning paths</h2>
                            <p className="welcome-section-body">
                                Knowledge graphs map out topics and their connections, showing you
                                the best order to learn and how ideas relate to each other.
                            </p>
                            <ul className="welcome-feature-list">
                                <li><FaRoute className="welcome-check" /> See how topics connect</li>
                                <li><FaRoute className="welcome-check" /> Follow structured learning paths</li>
                                <li><FaRoute className="welcome-check" /> Track your progress visually</li>
                                <li><FaRoute className="welcome-check" /> Discover new topics to explore</li>
                            </ul>
                        </div>
                    </div>
                </section>
                {/* Interactive quiz demo */}
                <section className="welcome-demo">
                    <h2 className="welcome-section-title">Try it yourself</h2>
                    <p className="welcome-section-body">
                        Every lesson includes interactive quizzes to test your understanding.
                    </p>
                    <div className="welcome-demo-card">
                        <p className="welcome-demo-question">
                            <MathText text="What is the approximate speed of light in a vacuum?" />
                            {quizAnswer === null && <span className="welcome-demo-xp-hint">+5 XP</span>}
                        </p>
                        <div className="welcome-demo-options">
                            {[
                                {
                                    text: <>3 × 10<sup className="welcome-demo-sup">6</sup> m/s</>,
                                    correct: false,
                                },
                                {
                                    text: <>3 × 10<sup className="welcome-demo-sup">8</sup> m/s</>,
                                    correct: true,
                                },
                                {
                                    text: <>3 × 10<sup className="welcome-demo-sup">10</sup> m/s</>,
                                    correct: false,
                                },
                                {
                                    text: <>3 × 10<sup className="welcome-demo-sup">12</sup> m/s</>,
                                    correct: false,
                                },
                            ].map((opt, i) => (
                                <button
                                    key={i}
                                    className={`welcome-demo-option${
                                        quizAnswer !== null
                                            ? opt.correct
                                                ? ' correct'
                                                : quizAnswer === i
                                                    ? ' incorrect'
                                                    : ' faded'
                                            : ''
                                    }`}
                                    disabled={quizAnswer !== null}
                                    onClick={() => handleQuizAnswer(i)}
                                >
                                    <span className="welcome-demo-option-letter">{String.fromCharCode(65 + i)}</span>
                                    <span className="welcome-demo-option-text">{opt.text}</span>
                                    {quizAnswer !== null && opt.correct && <FaCheck className="welcome-demo-option-icon welcome-demo-option-icon-correct" />}
                                    {quizAnswer === i && !opt.correct && <FaTimes className="welcome-demo-option-icon welcome-demo-option-icon-incorrect" />}
                                </button>
                            ))}
                        </div>
                        {quizAnswer !== null && (
                            <div className={`welcome-demo-explanation${quizAnswer === quizCorrectIndex ? ' correct' : ''}`}>
                                <p className={quizAnswer === quizCorrectIndex ? 'welcome-demo-explanation-label-correct' : 'welcome-demo-explanation-label-incorrect'}>
                                    {quizAnswer === quizCorrectIndex ? 'Correct!' : 'Incorrect'}
                                </p>
                                <p className="welcome-demo-explanation-text">
                                    Light travels at approximately 3 × 10<sup className="welcome-demo-sup">8</sup> metres per second, or about 300,000 km/s.
                                </p>
                            </div>
                        )}
                    </div>
                </section>
                {/* Progress & levels */}
                <section className="welcome-showcase reverse">
                    <div className="welcome-showcase-content">
                        <div className="welcome-showcase-visual">
                            <div className="welcome-mock-xp">
                                <div className="welcome-xp-header">
                                    <div className="welcome-xp-badge">12</div>
                                    <div className="welcome-xp-level-info">
                                        <p className="welcome-xp-level">Level 12</p>
                                        <p className="welcome-xp-total">8,450 total XP</p>
                                        <div className="welcome-xp-bar">
                                            <div className="welcome-xp-fill" style={{ width: '68%' }} />
                                        </div>
                                        <p className="welcome-xp-next">2,050 XP to Level 13</p>
                                    </div>
                                </div>
                                <div className="welcome-xp-subjects">
                                    <div className="welcome-xp-subject">
                                        <span className="welcome-xp-subject-name">Philosophy</span>
                                        <div className="welcome-xp-subject-bar">
                                            <div className="welcome-xp-subject-fill" style={{ width: '90%' }} />
                                        </div>
                                    </div>
                                    <div className="welcome-xp-subject">
                                        <span className="welcome-xp-subject-name">Astrophysics</span>
                                        <div className="welcome-xp-subject-bar">
                                            <div className="welcome-xp-subject-fill" style={{ width: '55%' }} />
                                        </div>
                                    </div>
                                    <div className="welcome-xp-subject">
                                        <span className="welcome-xp-subject-name">Economics</span>
                                        <div className="welcome-xp-subject-bar">
                                            <div className="welcome-xp-subject-fill" style={{ width: '30%' }} />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="welcome-showcase-text">
                            <h2 className="welcome-section-title">Track your progress</h2>
                            <p className="welcome-section-body">
                                Earn XP as you complete lessons and answer questions. Level up over
                                time and see exactly how much you've learned across every subject you follow.
                            </p>
                            <ul className="welcome-feature-list">
                                <li><FaTrophy className="welcome-check" /> Earn XP from lessons and quizzes</li>
                                <li><FaTrophy className="welcome-check" /> Level up as you keep learning</li>
                                <li><FaTrophy className="welcome-check" /> See your XP broken down by subject</li>
                                <li><FaTrophy className="welcome-check" /> Watch your knowledge grow over time</li>
                            </ul>
                        </div>
                    </div>
                </section>
                {/* Social features */}
                <section className="welcome-showcase reverse">
                    <div className="welcome-showcase-content">
                        <div className="welcome-showcase-visual">
                            <div className="welcome-mock-social">
                                <div className="welcome-social-profile">
                                    <FaUserCircle className="welcome-social-avatar" />
                                    <div className="welcome-social-profile-info">
                                        <p className="welcome-social-name">Alex Chen</p>
                                        <p className="welcome-social-meta">142 followers · 38 lessons</p>
                                    </div>
                                    <span className="welcome-social-follow">Following</span>
                                </div>
                                <div className="welcome-social-post">
                                    <p className="welcome-social-post-title">The Ethics of Artificial Intelligence</p>
                                    <p className="welcome-social-post-sub">Philosophy · 6 min read</p>
                                    <div className="welcome-social-post-actions">
                                        <span className="welcome-social-action">↑ 24</span>
                                        <span className="welcome-social-action">↩ Repost</span>
                                        <span className="welcome-social-action">Share</span>
                                    </div>
                                </div>
                                <div className="welcome-social-profile">
                                    <FaUserCircle className="welcome-social-avatar" />
                                    <div className="welcome-social-profile-info">
                                        <p className="welcome-social-name">Priya Nair</p>
                                        <p className="welcome-social-meta">89 followers · 21 lessons</p>
                                    </div>
                                    <span className="welcome-social-follow-btn">Follow</span>
                                </div>
                            </div>
                        </div>
                        <div className="welcome-showcase-text">
                            <h2 className="welcome-section-title">Learn with others</h2>
                            <p className="welcome-section-body">
                                Thoughtfeed is a social platform built around learning. Follow other
                                learners, share lessons, and see what people are studying across every subject.
                            </p>
                            <ul className="welcome-feature-list">
                                <li><FaUsers className="welcome-check" /> Follow learners and see their activity</li>
                                <li><FaUsers className="welcome-check" /> Share and repost lessons you find valuable</li>
                                <li><FaUsers className="welcome-check" /> Post your own thoughts alongside lessons</li>
                                <li><FaUsers className="welcome-check" /> Build a profile that reflects what you know</li>
                            </ul>
                        </div>
                    </div>
                </section>
                {/* Upload materials */}
                <section className="welcome-showcase reverse">
                    <div className="welcome-showcase-content">
                        <div className="welcome-showcase-visual">
                            <div className="welcome-mock-upload">
                                <div className="welcome-upload-zone">
                                    <FaUpload className="welcome-upload-icon" />
                                    <p>Upload your materials</p>
                                </div>
                                <div className="welcome-upload-files">
                                    <div className="welcome-upload-file">
                                        <FaFilePdf className="welcome-file-icon pdf" />
                                        <div>
                                            <p className="welcome-file-name">lecture_notes.pdf</p>
                                            <p className="welcome-file-meta">24 pages</p>
                                        </div>
                                    </div>
                                    <div className="welcome-upload-file">
                                        <FaSlideshare className="welcome-file-icon slides" />
                                        <div>
                                            <p className="welcome-file-name">week3_slides.pptx</p>
                                            <p className="welcome-file-meta">18 slides</p>
                                        </div>
                                    </div>
                                    <div className="welcome-upload-file">
                                        <FaFileAlt className="welcome-file-icon doc" />
                                        <div>
                                            <p className="welcome-file-name">study_guide.docx</p>
                                            <p className="welcome-file-meta">12 pages</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="welcome-showcase-text">
                            <h2 className="welcome-section-title">Learn from your own materials</h2>
                            <p className="welcome-section-body">
                                Upload lecture slides, notes, textbook chapters, or any document and
                                turn them into structured, interactive lessons. Perfect for studying
                                specific material or getting more from content you already have.
                            </p>
                            <ul className="welcome-feature-list">
                                <li><FaUpload className="welcome-check" /> Upload PDFs, slides, and documents</li>
                                <li><FaUpload className="welcome-check" /> Lessons created from your source material</li>
                                <li><FaUpload className="welcome-check" /> Quizzes and practice tailored to the content</li>
                                <li><FaUpload className="welcome-check" /> Works for any subject or resource</li>
                            </ul>
                        </div>
                    </div>
                </section>
                {/* How it works */}
                <section className="welcome-steps-section">
                    <h2 className="welcome-section-title">How it works</h2>
                    <div className="welcome-steps">
                        <div className="welcome-step">
                            <div className="welcome-step-number">1</div>
                            <h3>Follow subjects</h3>
                            <p>Choose the subjects and topics you want to learn about.</p>
                        </div>
                        <div className="welcome-step-connector" />
                        <div className="welcome-step">
                            <div className="welcome-step-number">2</div>
                            <h3>Get lessons</h3>
                            <p>Your feed fills with personalised lessons matched to your interests.</p>
                        </div>
                        <div className="welcome-step-connector" />
                        <div className="welcome-step">
                            <div className="welcome-step-number">3</div>
                            <h3>Learn & practice</h3>
                            <p>Work through interactive lessons, take quizzes, and track your progress.</p>
                        </div>
                    </div>
                </section>
                {/* Final CTA */}
                <section className="welcome-final-cta">
                    <h2 className="welcome-cta-title">Start learning today</h2>
                    <p className="welcome-section-body">
                        Join Thoughtfeed and create your first lesson in seconds.
                    </p>
                    <div className="join-login">
                        <Link to="/join">
                            <button className="button join welcome">Join now</button>
                        </Link>
                    </div>
                    <Link to="/explore" className="welcome-explore-link">
                        <FaArrowRight />
                        <span>Explore lessons</span>
                    </Link>
                </section>
            </div>
        </>
    );
};

export default WelcomeHome;
