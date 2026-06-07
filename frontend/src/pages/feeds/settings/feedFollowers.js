import api from '../../../api';
import { AuthContext } from '../../../components/authContext';
import FollowerWidget from './followerWidget';
import { FormatNumber } from '../../../functions/formatNumber';
import { useCallback, useContext, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';

const FeedFollowers = () => {
    const [errorMessage, setErrorMessage] = useState('');
    const [followers, setFollowers] = useState([]);
    const { feed, setFeed } = useOutletContext();
    const { user } = useContext(AuthContext);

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
        } catch (error) {
            setErrorMessage(error.response?.data?.message || "Error removing follower");
            setTimeout(() => { setErrorMessage(''); }, 5000);
        }
    };

    return (
        <div className="channel-content">
            <div className="followers-header">
                <p className="large-text bold">{FormatNumber(feed?.follower_count || 0)} {feed?.follower_count === 1 ? 'follower' : 'followers'}</p>
            </div>
            {errorMessage && <div className="error-message">{errorMessage}</div>}
            {followers.length === 0 ? (
                <p className="medium-text faded-text">No followers</p>
            ) : (
                <div className="grid grid-cols-3 gap-3 w-100 large-mar-bottom">
                    {followers.map((follower, idx) => (
                        <FollowerWidget
                            key={follower?.follower_id || `follower-${idx}`}
                            follower={follower}
                            feed={feed}
                            user={user}
                            onRemoveFollower={removeFollower}
                        />
                    ))}
                </div>
            )}
        </div>
    );
};

export default FeedFollowers;
