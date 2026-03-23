import api from '../../../api';
import { AuthContext } from '../../../components/authContext';
import { FormatNumber } from '../../../functions/formatNumber';
import ConfirmModal from '../../../components/modals/confirmModal';
import FollowerWidget from './followerWidget';
import { useCallback, useEffect, useState, useContext } from 'react';
import { useOutletContext, useNavigate } from 'react-router-dom';

const FeedFollowers = () => {
    const [confirmMessage, setConfirmMessage] = useState('');
    const [confirmTitle, setConfirmTitle] = useState('Confirm');
    const [confirmAction, setConfirmAction] = useState(() => () => {})
    const [errorMessage, setErrorMessage] = useState('');
    const [followers, setFollowers] = useState([]);
    const { feed, setFeed } = useOutletContext();
    const [followerCount, setFollowerCount] = useState(feed?.follower_count || 0);
    const navigate = useNavigate();
    const [showConfirmModal, setShowConfirmModal] = useState(false);
    const urlPrefix = feed?.is_group ? 'g' : 'u';
    const { user, viewer } = useContext(AuthContext);

    const getFeedFollowers = useCallback(async () => {
        try {
            const response = await api.get(`/get_feed_followers/${feed?.feed_id}`);
            setFollowers(response?.data?.followers);
        } catch (error) {
            setErrorMessage(error.response?.data?.message || "Error getting followers");
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    }, [feed?.feed_id]);

    useEffect(() => {
        getFeedFollowers();
    }, [getFeedFollowers]);

    const removeFollower = async (follower) => {
        try {
            await api.post('/unfollow_feed', { followerId: follower?.follower_id, followedFeedId: feed?.feed_id });
            setFollowers((prev) => prev.filter((f) => f?.follower_id !== follower?.follower_id));
            setFeed((prevFeed) => ({ ...prevFeed, follower_count: prevFeed?.follower_count - 1 }));
            setFollowerCount(prevCount => prevCount - 1);
        } catch (error) {
            setErrorMessage(error.response?.data?.message || "Error removing follower");
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    };

    const updateRole = async (follower, newRole) => {
        try {
            const targetUserId = follower?.followerFeed?.user?.user_id;
            if (!targetUserId) return;
            await api.post('/update_site_role', { targetUserId, newRole });
            // Update local state
            setFollowers((prev) =>
                prev.map((f) => {
                    if (f?.follower_id !== follower?.follower_id) return f;
                    return {
                        ...f,
                        followerFeed: {
                            ...f.followerFeed,
                            user: { ...f.followerFeed.user, site_role: newRole }
                        }
                    };
                })
            );
        } catch (error) {
            setErrorMessage(error.response?.data?.message || "Error updating role");
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    };

    const transferOwnership = async (follower) => {
        setConfirmTitle('Transfer Ownership');
        setConfirmMessage('Are you sure you want to transfer ownership? This action cannot be undone.');
        setConfirmAction(() => async () => {
            const response = await api.post('/transfer_ownership', {
                feedId: feed?.feed_id,
                newOwnerId: follower?.followerFeed?.feed_owner,
            });
            if (response?.status === 200) {
                setFeed((prevFeed) => ({ ...prevFeed, feed_owner: follower?.followerFeed?.feed_owner }));
            }
        });
        setShowConfirmModal(true);
        return;
    };

    const confirmDelete = async () => {
        await confirmAction();
        setShowConfirmModal(false);
    };

    const cancelDelete = () => {
        setShowConfirmModal(false);
    };

    return (
        <><div className="channel-content">
            <div className="followers-header">
                <p className="large-text bold">{FormatNumber(followerCount)} {followerCount === 1 ? 'follower' : 'followers'}</p>
                <p className="small-text">Moderators can remove content</p>
                <p className="small-text">Admins can remove content, manage feed settings, and appoint mods and admins</p>
            </div>
            {errorMessage && <div className="error-message">{errorMessage}</div>}
            {followers.length === 0 ? (
                <p className="medium-text faded-text">No followers</p>
            ) : (
                <div className="grid grid-cols-3 md:grid-cols-4 gap-3 w-full">
                    {followers.map((follower, idx) => (
                        <FollowerWidget
                            key={follower?.follower_id || `follower-${idx}`}
                            follower={follower}
                            feed={feed}
                            user={user}
                            onRemoveFollower={removeFollower}
                            onUpdateRole={updateRole}
                            onTransferOwnership={transferOwnership} />
                    ))}
                </div>
            )}
        </div>
        <ConfirmModal isOpen={showConfirmModal} onConfirm={confirmDelete} onCancel={cancelDelete} title={confirmTitle} message={confirmMessage}/></>
    );
};

export default FeedFollowers;
