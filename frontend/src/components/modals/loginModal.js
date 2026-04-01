import '../../css/modal.css';
import { FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';

const LoginModal = ({ isOpen, onClose, message, title = 'Login Required' }) => {
    const location = useLocation();
    const navigate = useNavigate();

    if (!isOpen) return null;

    const handleGoToLogin = () => {
        onClose();
        navigate('/login', { state: { from: location.pathname } });
    };

    return ReactDOM.createPortal(
        <div className="modal-backdrop" onClick={onClose}>
            <div className="modal-panel" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">{title}</h3>
                    <button className="modal-x" onClick={onClose}><FaTimes /></button>
                </div>
                <div className="modal-body">
                    <p className="modal-text">{message}</p>
                </div>
                <div className="modal-foot">
                    <button className="modal-btn modal-btn-ghost" onClick={onClose}>Close</button>
                    <button className="modal-btn modal-btn-primary" onClick={handleGoToLogin}>Go to login</button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default LoginModal;
