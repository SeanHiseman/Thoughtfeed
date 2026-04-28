import api from '../api';
import { AuthContext } from './authContext';
import { FaMinus, FaMinusCircle, FaPlusCircle } from 'react-icons/fa';
import { FormatNumber } from '../functions/formatNumber';
import MembershipModal from './modals/membershipModal';
import { useContext, useEffect, useRef, useState } from 'react';

const SUBJECT_FOLLOW_LIMIT = 20;

const FollowerChangeButton = ({ feed, showFollowers = true, showIcon = true, showName, showVertical, updateFeeds, viewerId }) => {
    const { user } = useContext(AuthContext);
    const [errorMessage, setErrorMessage] = useState('');
    const [follower, setFollower] = useState(false);
    const [followerCount, setFollowerCount] = useState(feed?.follower_count);
    const justDispatched = useRef(false);
    const [request, setRequest] = useState(false);
    const [showMembershipModal, setShowMembershipModal] = useState(false);
    const isPrivate = feed?.type === 'private';

    useEffect(() => {
        if (!feed?.feed_id) return;
        const followedFeeds = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
        const isFollowingLocally = followedFeeds.some(f => f.feed_id === feed.feed_id);
        const pendingRequests = JSON.parse(localStorage.getItem('pendingFollowRequests') || '[]');
        const hasPendingRequest = pendingRequests.includes(feed.feed_id);
        setFollower(isFollowingLocally || !!feed?.isFollower);
        setRequest(hasPendingRequest || !!feed?.followRequest);
        setFollowerCount(feed?.follower_count);
    }, [feed?.feed_id, feed?.isFollower, feed?.followRequest, feed?.follower_count]);

    useEffect(() => {
        if (!feed?.feed_id) return;
        const handler = (e) => {
            if (justDispatched.current || e.detail?.feedId !== feed.feed_id) return;
            setFollower(e.detail.isFollowing);
            setFollowerCount(prev => e.detail.isFollowing ? prev + 1 : prev - 1);
        };
        window.addEventListener('feedFollowChanged', handler);
        return () => window.removeEventListener('feedFollowChanged', handler);
    }, [feed?.feed_id]);

    const handleFollowerChange = async () => {
        // Check subject follow limit for non-members
        if (feed?.is_group && !follower && !user?.has_membership) {
            const followedFeeds = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
            const subjectCount = followedFeeds.filter(f => f.is_group).length;
            if (subjectCount >= SUBJECT_FOLLOW_LIMIT) {
                setShowMembershipModal(true);
                return;
            }
        }
        try {
            if (isPrivate && !follower && !request) {
                await api.post('/send_follow_request', { receiverId: feed?.feed_id, senderId: viewerId });
                const pending = JSON.parse(localStorage.getItem('pendingFollowRequests') || '[]');
                if (!pending.includes(feed.feed_id)) pending.push(feed.feed_id);
                localStorage.setItem('pendingFollowRequests', JSON.stringify(pending));
                setRequest(true);
            } else if (isPrivate && request) {
                await api.delete('/delete_follow_request', { data: { receiverId: feed?.feed_id, senderId: viewerId } });
                const pending = JSON.parse(localStorage.getItem('pendingFollowRequests') || '[]');
                localStorage.setItem('pendingFollowRequests', JSON.stringify(pending.filter(id => id !== feed.feed_id)));
                setRequest(false);
            } else {
                const url = follower ? 'unfollow_feed' : 'follow_feed';
                await api.post(`/${url}`, { followerId: viewerId, followedFeedId: feed?.feed_id });
                const newFollowerState = !follower;
                setFollower(newFollowerState);
                setFollowerCount(prev => newFollowerState ? prev + 1 : prev - 1);
                const cached = localStorage.getItem("followedFeeds");
                let followed = cached ? JSON.parse(cached) : [];
                if (newFollowerState) {
                    if (!followed.some(f => f.feed_id === feed.feed_id)) {
                        const { isFollower, followRequest, follower_count, ...cleanFeed } = feed;
                        followed.push(cleanFeed);
                    }
                } else {
                    followed = followed.filter(f => f.feed_id !== feed.feed_id);
                }
                localStorage.setItem("followedFeeds", JSON.stringify(followed));
                if (feed?.is_group) localStorage.removeItem("lessonsFeedMeta");
                justDispatched.current = true;
                window.dispatchEvent(new CustomEvent('feedFollowChanged', { detail: { feedId: feed.feed_id, isFollowing: newFollowerState } }));
                justDispatched.current = false;
                if (updateFeeds) updateFeeds();
            }
        } catch (error) {
            setErrorMessage(error.response?.data?.message || "Error updating following");
            setTimeout(() => setErrorMessage(''), 5000);
        }
    };

    return (
        <><div className={showVertical ? "follow-container vertical" : "follow-container horizontal"}>
            {showName && <p className="font-bold text-white text-lg truncate">{feed?.feed_name}</p>}
            {showFollowers && <p className="small-text faded-text">{FormatNumber(followerCount)} {followerCount === 1 ? 'follower' : 'followers'}</p>}
            <button className="follow-button" onClick={handleFollowerChange}>
                {showIcon && (follower ? <FaMinusCircle /> : request && isPrivate ? <FaMinus /> : <FaPlusCircle />)}
                <p className={showIcon ? "icon-text" : "icon-text no-mar"}>
                    {follower
                        ? 'Unfollow'
                        : isPrivate
                            ? request
                                ? 'Cancel request'
                                : 'Follow request'
                            : 'Follow'}
                </p>
            </button>
            {errorMessage && <div className="error-message">{errorMessage}</div>}
        </div>
        <MembershipModal
            isOpen={showMembershipModal}
            onClose={() => setShowMembershipModal(false)}
            message={`Get membership for unlimited subjects.`}
        />
        </>
    );
}

export default FollowerChangeButton;
