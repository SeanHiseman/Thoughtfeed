import { Link } from 'react-router-dom';
import { FaMinus, FaMinusCircle, FaPlusCircle, FaShieldAlt } from 'react-icons/fa';

const FollowerWidget = ({ acceptRequest, rejectRequest, follower, feed, user, onRemoveFollower }) => {
    const imageUrl = follower?.followerFeed?.feed_photo
        ? `${follower?.followerFeed?.feed_photo}`
        : "/media/site_images/blank-profile.png";

    const siteRole = follower?.followerFeed?.user?.site_role || null;
    const isOwner = follower?.followerFeed?.feed_owner === feed?.feed_owner;

    const viewerIsAdmin = user?.site_role === 'admin';
    const viewerIsMod = user?.site_role === 'mod' || viewerIsAdmin;

    return (
        <div className="explore-block bg-gray-800 rounded-lg flex flex-col items-center">
            <Link to={`/u/${follower?.followerFeed?.feed_name}`} className="w-20 h-20 rounded-full overflow-hidden mb-2">
                <img className="w-full h-full object-cover feed-img" src={imageUrl} onError={(e) => e.currentTarget.src = '/media/site_images/blank-profile.png'} />
            </Link>
            <p className="text-lg font-bold text-white truncate mt-1 text-center">
                {follower?.followerFeed?.feed_name}
                {siteRole && !isOwner && <FaShieldAlt style={{ display: 'inline', marginLeft: '6px', fontSize: '12px', color: siteRole === 'admin' ? 'var(--color-accent-blue)' : 'var(--light)' }} title={siteRole === 'admin' ? 'Admin' : 'Moderator'} />}
            </p>
            {user?.user_id !== follower?.followerFeed?.user?.user_id && (
                <div className="flex flex-col gap-1 mt-2 w-full">
                    {!acceptRequest && !rejectRequest && onRemoveFollower ? (
                        <>
                            {viewerIsMod && !siteRole && !isOwner && (
                                <button className="small-icon" onClick={() => onRemoveFollower(follower)}>
                                    <FaMinus />
                                    <p className="icon-text">Remove follower</p>
                                </button>
                            )}
                        </>
                    ) : acceptRequest && rejectRequest ? (
                        <>
                            <button className="small-icon" onClick={() => acceptRequest(follower)}>
                                <FaPlusCircle />
                                <p className="icon-text">Accept</p>
                            </button>
                            <button className="small-icon" onClick={() => rejectRequest(follower)}>
                                <FaMinusCircle />
                                <p className="icon-text">Reject</p>
                            </button>
                        </>
                    ) : null}
                </div>
            )}
        </div>
    );
};

export default FollowerWidget;
