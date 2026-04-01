import '../../css/modal.css';
import { AuthContext } from '../authContext';
import { FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useContext } from 'react';
import { useNavigate } from 'react-router-dom';

const MembershipModal = ({ isOpen, onClose, message = 'Get membership to use this feature.', title = 'Membership' }) => {
    const { viewer } = useContext(AuthContext);
    const navigate = useNavigate();

    if (!isOpen) return null;

    const handleGetMembership = () => {
        onClose();
        navigate(`/settings/${viewer?.feed_name}/membership`);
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
                    <button className="modal-btn modal-btn-ghost" onClick={onClose}>Not now</button>
                    <button className="modal-btn modal-btn-primary" onClick={handleGetMembership}>Get membership</button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default MembershipModal;
