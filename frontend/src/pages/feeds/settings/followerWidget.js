import FeedPhoto from '../../../components/common/FeedPhoto';
import feedNameFontSize from '../../../functions/feedNameFontSize';
import { FaMinus, FaMinusCircle, FaPlusCircle, FaShieldAlt } from 'react-icons/fa';
import { Link } from 'react-router-dom';

const FollowerWidget = ({ acceptRequest, rejectRequest, follower, feed, user, onRemoveFollower }) => {
    const siteRole = follower?.followerFeed?.user?.site_role || null;
    const isOwner = follower?.followerFeed?.feed_owner === feed?.feed_owner;
    const viewerIsAdmin = user?.site_role === 'admin';
    const viewerIsMod = user?.site_role === 'mod' || viewerIsAdmin;

    return (
        <div className="explore-block bg-gray-800 rounded-lg flex flex-col items-flex-start feed-widget-container">
            <div className="feed-widget-info">
                <Link className="feed-widget-link" to={`/u/${follower?.followerFeed?.feed_name}/Main`}>
                    <FeedPhoto className="small-feed-photo" photo={follower?.followerFeed?.feed_photo} loading="lazy" />
                    <p className="feed-list-text feed-widget-name" style={feedNameFontSize(follower?.followerFeed?.feed_name || '', 18, 70)}>
                        {follower?.followerFeed?.feed_name || "(Unknown)"}
                        {siteRole && !isOwner && (
                            <FaShieldAlt style={{ display: 'inline', marginLeft: '6px', fontSize: '12px', color: siteRole === 'admin' ? 'var(--color-accent-blue)' : 'var(--light)' }} title={siteRole === 'admin' ? 'Admin' : 'Moderator'} />
                        )}
                    </p>
                </Link>
            </div>
            {user?.user_id !== follower?.followerFeed?.user?.user_id && (
                <>
                    {acceptRequest && rejectRequest ? (
                        <div className="connect-request-actions">
                            <button className="small-icon" onClick={() => acceptRequest(follower)}>
                                <FaPlusCircle />
                                <p className="icon-text">Accept</p>
                            </button>
                            <button className="small-icon" onClick={() => rejectRequest(follower)}>
                                <FaMinusCircle />
                                <p className="icon-text">Reject</p>
                            </button>
                        </div>
                    ) : onRemoveFollower && (viewerIsMod || feed?.isOwner) && !siteRole && !isOwner ? (
                        <button className="small-icon" onClick={() => onRemoveFollower(follower)}>
                            <FaMinus />
                            <p className="icon-text">Remove follower</p>
                        </button>
                    ) : null}
                </>
            )}
        </div>
    );
};

export default FollowerWidget;
