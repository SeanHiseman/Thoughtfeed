import AuthCard from '../../components/authCard';
import { Link } from 'react-router-dom';
import { useEffect } from 'react';
import '../../css/authentication.css';
import '../../css/welcome.css';

const Login = () => {
    useEffect(() => { document.title = "Login"; }, []);

    return (
        <>
            <div className="welcome-grid-bg" />
            <div className="auth-page-container">
            <Link to="/welcome">
                <p className="welcome-text pointer">Welcome to Thoughtfeed</p>
            </Link>
            <AuthCard initialTab="login" />
        </div>
        </>
    );
};

export default Login;
