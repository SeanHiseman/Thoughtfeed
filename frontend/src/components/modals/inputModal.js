import '../../css/modal.css';
import { FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useEffect, useState } from 'react';

const InputModal = ({ isOpen, maxLength = 999999, onConfirm, onCancel, inputText = '', title = '', placeholder = '' }) => {
    const [error, setError] = useState('');
    const [text, setText] = useState(inputText);

    useEffect(() => {
        if (isOpen) {
            setText(inputText);
            setError('');
        }
    }, [isOpen, inputText]);

    const handleConfirm = () => {
        const trimmedText = text.trim();
        if (!trimmedText) {
            setError('Cannot be empty');
            return;
        }
        if (trimmedText.length > maxLength) {
            setError('Must be 30 characters or less');
            return;
        }
        onConfirm(trimmedText);
    };

    const handleKeyPress = (e) => {
        if (e.key === 'Enter') handleConfirm();
    };

    if (!isOpen) return null;

    return ReactDOM.createPortal(
        <div className="modal-backdrop" onClick={onCancel}>
            <div className="modal-panel" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">{title}</h3>
                    <button className="modal-x" onClick={onCancel}><FaTimes /></button>
                </div>
                <div className="modal-body">
                    <input
                        autoFocus
                        className="modal-input"
                        onChange={e => { setText(e.target.value); setError(''); }}
                        onKeyPress={handleKeyPress}
                        placeholder={placeholder}
                        type="text"
                        value={text}
                    />
                    {error && <p className="modal-error">{error}</p>}
                </div>
                <div className="modal-foot">
                    <button className="modal-btn modal-btn-ghost" onClick={onCancel}>Cancel</button>
                    <button className="modal-btn modal-btn-primary" onClick={handleConfirm}>Create</button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default InputModal;
