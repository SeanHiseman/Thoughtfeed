import '../../css/modal.css';
import { FaTimes } from 'react-icons/fa';
import ReactDOM from 'react-dom';
import { useNavigate } from 'react-router-dom';

const QuotePostModal = ({ post, onClose }) => {
    const navigate = useNavigate();

    const handleQuote = () => {
        const urlPrefix = post?.parentChannel?.feed?.is_group ? 's' : 'u';
        navigate(
            `/${urlPrefix}/${post?.parentChannel?.feed?.feed_name}/${post?.parentChannel?.channel_name}/create`,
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
                            <img className="small-feed-photo" src={post?.poster?.feed_photo} onError={e => e.currentTarget.src = '/media/site_images/blank-profile.png'} />
                            <span>{post?.poster?.feed_name}</span>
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
