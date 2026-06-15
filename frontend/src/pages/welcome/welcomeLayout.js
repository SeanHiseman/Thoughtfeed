import { Link, Outlet } from 'react-router-dom';
import '../../css/welcome.css';

const WelcomeLayout = () => {
    return (
        <>
            <Outlet />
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
                </div>
                <div className="footer-bottom">
                    <p>&copy; 2026 Sean Hiseman. All rights reserved.</p>
                </div>
            </footer>
        </>
    );
};

export default WelcomeLayout;
