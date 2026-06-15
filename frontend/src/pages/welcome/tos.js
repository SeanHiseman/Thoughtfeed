import { Link } from 'react-router-dom';
import '../../css/welcome.css';

const Tos = () => {
    document.title = "Terms of Service - Thoughtfeed";

    return (
        <>
            <div className="welcome-grid-bg" />
            <div className="welcome-container">
                <p className="welcome-text">Terms of Service</p>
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
                            Welcome to Thoughtfeed. These Terms of Service ("Terms") govern your access to and use of the Thoughtfeed platform, including our website, content, lessons, and related services (the "Service"). By creating an account or using the Service, you agree to be bound by these Terms. If you do not agree, please do not use the Service.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>1. Eligibility</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            You must be at least 13 years old to use Thoughtfeed. By using the Service, you represent that you meet this requirement and that the information you provide when registering is accurate and complete.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>2. Your Account</p>
                        <ul style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginLeft: '20px', color: 'var(--text-a85)' }}>
                            <li>You are responsible for maintaining the confidentiality of your account credentials and for all activity that occurs under your account.</li>
                            <li>Notify us immediately if you suspect any unauthorised use of your account.</li>
                            <li>You may not share, sell, or transfer your account to anyone else.</li>
                            <li>We reserve the right to suspend or terminate accounts that violate these Terms.</li>
                        </ul>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>3. Content You Create</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginBottom: '10px', color: 'var(--text-a85)' }}>
                            You retain ownership of the posts, lessons, comments, and other content you create on Thoughtfeed. By posting content, you grant us a non-exclusive, worldwide, royalty-free licence to host, display, and distribute that content as needed to operate the Service.
                        </p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            You are solely responsible for the content you create and confirm that you have the rights to share it.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>4. Acceptable Use</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginBottom: '10px', color: 'var(--text-a85)' }}>
                            You agree not to use Thoughtfeed to:
                        </p>
                        <ul style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', marginLeft: '20px', color: 'var(--text-a85)' }}>
                            <li>Post unlawful, harassing, hateful, deceptive, or infringing content.</li>
                            <li>Impersonate any person or misrepresent your affiliation with anyone.</li>
                            <li>Upload malware, spam, or attempt to disrupt or compromise the Service.</li>
                            <li>Scrape, harvest, or collect data from the platform without our permission.</li>
                            <li>Circumvent security measures or access areas of the Service you are not authorised to use.</li>
                        </ul>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>5. Lessons and Educational Content</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            Lessons and courses on Thoughtfeed are provided for educational and informational purposes. While we and our contributors strive for accuracy, we make no guarantee that any lesson is complete, current, or error-free. Content should not be relied upon as professional, legal, medical, or financial advice.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>6. Third-Party Platforms</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            Thoughtfeed lets you connect external accounts (such as Bluesky, Mastodon, and Reddit). When you interact with external content, your actions may be synced to those platforms using your connected credentials. Your use of those platforms is governed by their own terms, and we are not responsible for their content or practices.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>7. Intellectual Property</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            The Thoughtfeed name, logo, software, and design are owned by us and protected by intellectual property laws. You may not copy, modify, or distribute any part of the Service without our prior written permission, except as expressly permitted by these Terms.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>8. Termination</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            You may delete your account at any time through your settings. We may suspend or terminate your access to the Service if you breach these Terms or if we are required to do so by law. Provisions that by their nature should survive termination will continue to apply.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>9. Disclaimers and Limitation of Liability</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            The Service is provided "as is" and "as available" without warranties of any kind. To the fullest extent permitted by law, Thoughtfeed will not be liable for any indirect, incidental, or consequential damages arising from your use of the Service.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>10. Changes to These Terms</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            We may update these Terms from time to time. We will post the revised Terms on this page and update the "Last Updated" date. Your continued use of the Service after changes take effect constitutes acceptance of the updated Terms.
                        </p>
                    </div>
                    <div className="content-card">
                        <p className="welcome-box-header" style={{ marginBottom: '16px' }}>11. Contact Us</p>
                        <p style={{ fontSize: 'clamp(14px, 2.2vw, 16px)', lineHeight: '1.7', color: 'var(--text-a85)' }}>
                            If you have questions about these Terms, please contact us at:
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

export default Tos;
