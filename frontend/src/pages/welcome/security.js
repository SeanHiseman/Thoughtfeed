import { Link } from 'react-router-dom';
import '../../css/welcome.css';

const Security = () => {
    document.title = "Security - Thoughtfeed";

    return (
        <>
            <div className="welcome-grid-bg" />
            <div className="welcome-container">
                <p className="welcome-text">Security</p>
                <div className="join-login">
                    <Link to="/welcome">
                        <button className="button join welcome">Back</button>
                    </Link>
                    <Link to="/join">
                        <button className="button join welcome">Join</button>
                    </Link>
                </div>
                <div className="team-content" style={{ maxWidth: '900px', margin: '0 auto', marginTop: '20px' }}>
                    <div className="content-card">
                        <p style={{ fontSize: 'clamp(14px, 2vw, 16px)', color: 'var(--text-secondary)', marginBottom: '20px' }}>
                            Last Updated: February 25, 2026
                        </p>
                        <p style={{ fontSize: 'clamp(15px, 2.5vw, 18px)', lineHeight: '1.7', marginBottom: '20px' }}>
                            Keeping your account and data safe is a priority at Thoughtfeed. This page describes the measures we take to protect the platform and how you can help keep your own account secure.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>1. How We Protect Your Data</p>
                        <ul style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginLeft: '20px', color: 'var(--text-a85)' }}>
                            <li><strong>Password Hashing:</strong> Passwords are never stored in plain text. They are hashed using bcrypt.</li>
                            <li><strong>Encryption in Transit:</strong> All traffic between your device and our servers is encrypted using SSL/TLS (HTTPS).</li>
                            <li><strong>Encrypted Sensitive Data:</strong> Private messages and sensitive account data are encrypted at rest.</li>
                            <li><strong>Access Controls:</strong> We apply strict, least-privilege access controls so that only authorised systems and personnel can reach your data.</li>
                        </ul>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>2. Authentication</p>
                        <ul style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginLeft: '20px', color: 'var(--text-a85)' }}>
                            <li>We support secure sign-in with Google OAuth, so you can authenticate without sharing a password with us.</li>
                            <li>Sessions are managed with secure, HTTP-only cookies to reduce the risk of session theft.</li>
                            <li>Connected external accounts (Bluesky, Mastodon, Reddit) can be disconnected at any time from your settings.</li>
                        </ul>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>3. Infrastructure</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            Media is stored on AWS S3 with access restricted to authorised requests. We keep our software dependencies up to date and monitor the platform for unusual activity, spam, and abuse.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>4. How You Can Stay Secure</p>
                        <ul style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginLeft: '20px', color: 'var(--text-a85)' }}>
                            <li>Use a strong, unique password that you do not reuse on other sites.</li>
                            <li>Keep your email account secure, as it can be used to recover access.</li>
                            <li>Be cautious of messages or links asking for your password — we will never ask for it.</li>
                            <li>Review your connected accounts and active sessions periodically.</li>
                        </ul>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>5. Reporting a Vulnerability</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            If you believe you have found a security vulnerability, we want to hear from you. Please report it to us privately so we can investigate and address it before any details are made public. We appreciate responsible disclosure and will work with you to resolve confirmed issues promptly.
                        </p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginTop: '10px', color: 'var(--text-a85)' }}>
                            <strong>Email:</strong> security@thoughtfeed.org
                        </p>
                    </div>
                </div>
            </div>
        </>
    );
};

export default Security;
