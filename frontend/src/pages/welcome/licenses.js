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
                <div className="team-content">
                    <div className="content-card" style={{ textAlign: 'center' }}>
                        <p className="welcome-box-header">Coming soon...</p>
                    </div>
                </div>
            </div>
        </>
    );
};

export default Licenses;
