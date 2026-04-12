import AuthCard from '../../components/authCard';
import { Link } from 'react-router-dom';
import { useEffect } from 'react';
import '../../css/authentication.css';

const Join = () => {
    useEffect(() => { document.title = "Join"; }, []);

    return (
        <div className="auth-page-container">
            <Link to="/welcome">
                <p className="welcome-text pointer">Welcome to Thoughtfeed</p>
            </Link>
            <AuthCard initialTab="join" />
        </div>
    );
};

export default Join;
