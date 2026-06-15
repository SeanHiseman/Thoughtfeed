import { Link } from 'react-router-dom';
import '../../css/welcome.css';

const Licenses = () => {
    document.title = "Licenses - Thoughtfeed";

    return (
        <>
            <div className="welcome-grid-bg" />
            <div className="welcome-container">
                <p className="welcome-text">Licenses</p>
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
                            This page explains how content on Thoughtfeed is licensed and acknowledges the third-party data and open-source software that help make the platform possible.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>1. Content You Create</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            You keep ownership of the posts, lessons, and comments you create on Thoughtfeed. By publishing content, you grant us a non-exclusive, worldwide, royalty-free licence to host and display it so the platform can operate. You can edit or delete your content at any time. See our <Link to="/terms" style={{ color: 'var(--color-accent-blue)' }}>Terms of Service</Link> for full details.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>2. Third-Party Content and Data</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginBottom: '10px', color: 'var(--text-a85)' }}>
                            Some content displayed on Thoughtfeed originates from external sources and remains subject to the licences and terms of those sources:
                        </p>
                        <ul style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginLeft: '20px', color: 'var(--text-a85)' }}>
                            <li><strong>Wikimedia:</strong> Text and media sourced from Wikipedia and Wikimedia Commons are used under their respective Creative Commons licences.</li>
                            <li><strong>YouTube:</strong> Embedded videos are served by YouTube and remain subject to YouTube's terms and the rights of their creators.</li>
                        </ul>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>3. Open-Source Software</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginBottom: '10px', color: 'var(--text-a85)' }}>
                            Thoughtfeed is built with the help of open-source software, and we are grateful to the communities behind these projects. Key components include:
                        </p>
                        <ul style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginLeft: '20px', color: 'var(--text-a85)' }}>
                            <li><strong>React</strong> — MIT License</li>
                            <li><strong>React Router</strong> — MIT License</li>
                            <li><strong>Node.js</strong> — MIT License</li>
                        </ul>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginTop: '10px', color: 'var(--text-a85)' }}>
                            Each of these projects is distributed under its own licence, and the full terms are available from the respective project. This list is not exhaustive; a complete set of dependencies and their licences is available on request.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>4. Trademarks</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            The Thoughtfeed name and logo are trademarks of Thoughtfeed. All other product names, logos, and brands referenced on the platform are the property of their respective owners and are used for identification purposes only.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>5. Questions and Attribution Requests</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            If you have questions about licensing, or believe content has been used without proper attribution, please contact us at:
                        </p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginTop: '10px', color: 'var(--text-a85)' }}>
                            <strong>Email:</strong> contact@thoughtfeed.org
                        </p>
                    </div>
                </div>
            </div>
        </>
    );
};

export default Licenses;
