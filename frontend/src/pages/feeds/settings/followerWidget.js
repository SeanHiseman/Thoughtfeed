import { Link } from 'react-router-dom';
import { FaCrown, FaMinus, FaMinusCircle, FaPlusCircle, FaShieldAlt } from 'react-icons/fa';

const FollowerWidget = ({ acceptRequest, rejectRequest, follower, feed, user, onRemoveFollower, onUpdateRole, onTransferOwnership }) => {
    const imageUrl = follower?.followerFeed?.feed_photo
        ? `${follower?.followerFeed?.feed_photo}`
        : "/media/site_images/blank-profile.png";

    const siteRole = follower?.followerFeed?.user?.site_role || null;
    const isOwner = follower?.followerFeed?.feed_owner === feed?.feed_owner;

    let role = "Follower";
    if (siteRole === 'mod') role = "Moderator";
    if (siteRole === 'admin') role = "Admin";
    if (isOwner) role = "Owner";

    // Current viewer is a site admin
    const viewerIsAdmin = user?.site_role === 'admin';

    return (
        <div className="explore-block bg-gray-800 rounded-lg flex flex-col items-center">
            <Link to={`/u/${follower?.followerFeed?.feed_name}`} className="w-20 h-20 rounded-full overflow-hidden mb-2">
                <img className="w-full h-full object-cover feed-img" src={imageUrl} onError={(e) => e.currentTarget.src = '/media/site_images/blank-profile.png'} />
            </Link>
            <p className="text-lg font-bold text-white truncate mt-1 text-center">
                {follower?.followerFeed?.feed_name}
                {siteRole && !isOwner && <FaShieldAlt style={{ display: 'inline', marginLeft: '6px', fontSize: '12px', color: siteRole === 'admin' ? 'var(--color-accent-blue)' : 'var(--light)' }} title={role} />}
            </p>
            <p className="text-sm text-gray-300 mb-2">{role}</p>
            {/* Action buttons - only show if not the current user */}
            {user?.user_id !== follower?.followerFeed?.user?.user_id && (
                <div className="flex flex-col gap-1 mt-2 w-full">
                    {!acceptRequest && !rejectRequest && onRemoveFollower ? (
                        <>{/* Site admins can make/remove moderators */}
                        {viewerIsAdmin && !isOwner && (
                            <button className="small-icon" onClick={() => onUpdateRole(follower, siteRole === 'mod' ? null : 'mod')}>
                                {siteRole === 'mod' ? <FaMinusCircle /> : <FaPlusCircle />}
                                <p className="icon-text">{siteRole === 'mod' ? 'Remove as moderator' : 'Make moderator'}</p>
                            </button>
                        )}
                        {/* Site admins can make/remove other admins */}
                        {viewerIsAdmin && !isOwner && (
                            <button className="small-icon" onClick={() => onUpdateRole(follower, siteRole === 'admin' ? null : 'admin')}>
                                {siteRole === 'admin' ? <FaMinusCircle /> : <FaPlusCircle />}
                                <p className="icon-text">{siteRole === 'admin' ? 'Remove as admin' : 'Make admin'}</p>
                            </button>
                        )}
                        {/* Feed owner can transfer ownership */}
                        {feed?.isOwner && !isOwner && feed?.is_group && (
                            <button className="small-icon" onClick={() => onTransferOwnership(follower)}>
                                <FaCrown />
                                <p className="icon-text">Make Feed Owner</p>
                            </button>
                        )}
                        {/* Mods/admins can remove regular followers */}
                        {(viewerIsAdmin || user?.site_role === 'mod') && !siteRole && !isOwner && (
                            <button className="small-icon" onClick={() => onRemoveFollower(follower)}>
                                <FaMinus />
                                <p className="icon-text">Remove follower</p>
                            </button>
                        )}</>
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
                    ) : (
                        <p className="small-text faded-text">No options provided</p>
                    )}
                </div>
            )}
        </div>
    );
};

export default FollowerWidget;
