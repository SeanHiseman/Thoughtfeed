import { Link } from 'react-router-dom';
import { useEffect } from 'react';
import '../../css/welcome.css';
import { FaArrowRight, FaBookOpen, FaGraduationCap, FaUsers } from 'react-icons/fa';
import { SiBluesky, SiMastodon, SiReddit } from 'react-icons/si';

const WelcomeHome = () => {
    
	useEffect(() => {
		document.title = "Welcome to Thoughtfeed";
	}, []);
    
    return (
        <>
            <div className="welcome-container">
                <Link to="/explore" style={{ textDecoration: 'none', color: 'inherit' }}>
                    <p className="welcome-text">Welcome to Thoughtfeed</p>
                    <p className="small-text faded-text" style={{
                        fontWeight: '500',
                        marginBottom: '20px',
                        textAlign: 'center',
                        fontSize: 'clamp(16px, 3vw, 24px)',
                        letterSpacing: '0.3px'
                    }}>Learn while you scroll</p>
                </Link>
                <div className="features-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'clamp(12px, 2.5vw, 20px)', width: '100%', maxWidth: '860px', margin: 'clamp(16px, 3vw, 28px) 0' }}>
                    <div className="feature-box">
                        <div className="feature-icon"><FaGraduationCap size={26} /></div>
                        <p className="feature-title">Personalised lessons</p>
                        <p className="feature-description">Instantly create in-depth lessons on any topic, tailored to your level and style.</p>
                    </div>
                    <div className="feature-box">
                        <div className="feature-icon"><FaBookOpen size={26} /></div>
                        <p className="feature-title">Subjects & topics</p>
                        <p className="feature-description">Follow subjects and topics you care about. Your feed fills with lessons that matter to you.</p>
                    </div>
                    <div className="feature-box">
                        <div className="feature-icon"><FaUsers size={26} /></div>
                        <p className="feature-title">Learn together</p>
                        <p className="feature-description">Share lessons with a community of curious people and discover what others are learning.</p>
                    </div>
                </div>
                <div className="join-login">
                    <Link to="/login">
                        <button className="button join welcome">Login</button>
                    </Link>
                    <Link to="/join">
                        <button className="button join welcome">Join</button>
                    </Link>
                </div>
                <Link to="/explore">
                    <button className="large-icon" style={{ margin: 'clamp(24px, 5vw, 40px) 0', transition: 'all 0.3s ease' }}>
                        <FaArrowRight/>
                        <p className="icon-text">Explore lessons</p>
                    </button>
                </Link>
            </div>
            <footer className="footer">
                <div className="footer-content">
                    <div className="footer-section">
                        <h3 style={{ marginLeft: 0 }}>Business</h3>
                        <div className="footer-links">
                            <Link to="/team">Team</Link>
                            <Link to="/support">Support</Link>
                            <Link to="/security">Security</Link>
                        </div>
                    </div>
                    <div className="footer-section">
                        <h3 style={{ marginLeft: 0 }}>Legal</h3>
                        <div className="footer-links">
                            <Link to="/terms">Terms of Service</Link>
                            <Link to="/licenses">Licenses</Link>
                            <Link to="/privacy">Privacy Policy</Link>
                        </div>
                    </div>
                    <div className="footer-section">
                        <h3 style={{ marginLeft: 0 }}>Connect</h3>
                        <div className="footer-links">
                            <Link to="/welcome/contact">Contact</Link>
                        </div>
                        <div className="social-links">
                            <a href="https://www.linkedin.com/company/107417499/" target="_blank" rel="noopener noreferrer" className="social-link" aria-label="LinkedIn">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                    <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
                                </svg>
                            </a>
                            <a href="https://www.reddit.com/user/aether-social/" target="_blank" rel="noopener noreferrer" className="social-link" aria-label="Reddit">
                                <SiReddit />
                            </a>
                            <a href="https://x.com/AetherSocialApp" target="_blank" rel="noopener noreferrer" className="social-link" aria-label="X (Twitter)">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                <   path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/>
                                </svg>
                            </a>
                            <a href="https://mastodon.social/@aethersocial" target="_blank" rel="noopener noreferrer" className="social-link" aria-label="Mastodon">
                                <SiMastodon />
                            </a>
                            <a href="https://bsky.app/profile/aethersocial.bsky.social" target="_blank" rel="noopener noreferrer" className="social-link" aria-label="Bluesky">
                                <SiBluesky />
                            </a>
                        </div>
                    </div>
                </div>
                <div className="footer-bottom">
                    <p>&copy; 2026 Aether Social Limited. All rights reserved.</p>
                </div>
            </footer>
        </>
    );
};

export default WelcomeHome;