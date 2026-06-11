import '../../css/modal.css';
import { AuthContext } from '../authContext';
import FeedPhoto from '../common/FeedPhoto';
import { FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useContext } from 'react';
import { useNavigate } from 'react-router-dom';

const QuotePostModal = ({ post, onClose }) => {
    const navigate = useNavigate();
    const { viewer } = useContext(AuthContext); // still needed for navigate path

    const handleQuote = () => {
        navigate(
            `/u/${viewer?.feed_name}/Main/create`,
            { state: { quotedPost: post } }
        );
        onClose();
    };

    return ReactDOM.createPortal(
        <div className="modal-backdrop" onClick={onClose}>
            <div className="modal-panel" onClick={e => e.stopPropagation()}>
                <div className="modal-head">
                    <h3 className="modal-title">Quote Post</h3>
                    <button className="modal-x" onClick={onClose}><FaTimes /></button>
                </div>
                <div className="modal-body">
                    <p className="modal-text">Create a new post with this post quoted. You'll be taken to the post editor.</p>
                    <div className="modal-quote-preview">
                        <div className="modal-quote-author">
                            <FeedPhoto className="small-feed-photo" photo={post?.parentChannel?.feed?.feed_photo} />
                            <span>{post?.parentChannel?.feed?.feed_name}</span>
                        </div>
                        {post?.title && <p style={{ fontWeight: 600, margin: '0 0 4px' }}>{post.title}</p>}
                        <p className="modal-text">
                            {post?.text_body?.substring(0, 200)}
                            {post?.text_body?.length > 200 ? '...' : ''}
                        </p>
                    </div>
                </div>
                <div className="modal-foot">
                    <button className="modal-btn modal-btn-ghost" onClick={onClose}>Cancel</button>
                    <button className="modal-btn modal-btn-primary" onClick={handleQuote}>Open post form</button>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default QuotePostModal;
