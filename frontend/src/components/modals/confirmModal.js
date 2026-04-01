import '../../css/modal.css';
import { FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';

const ConfirmModal = ({ isOpen, onConfirm, onCancel, message, title = 'Confirm' }) => {
    if (!isOpen) return null;

    return ReactDOM.createPortal(
        <div className="modal-backdrop" onClick={onCancel}>
            <div className="modal-panel" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">{title}</h3>
                    <button className="modal-x" onClick={onCancel}><FaTimes /></button>
                </div>
                <div className="modal-body">
                    <p className="modal-text">{message}</p>
                </div>
                <div className="modal-foot">
                    <button className="modal-btn modal-btn-ghost" onClick={onCancel}>Cancel</button>
                    <button className="modal-btn modal-btn-danger" onClick={onConfirm}>Confirm</button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default ConfirmModal;
