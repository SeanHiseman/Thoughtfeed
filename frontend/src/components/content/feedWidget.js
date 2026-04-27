import { AuthContext } from "../authContext";
import FeedPhoto from "../common/FeedPhoto";
import FollowerChangeButton from "../followerChangeButton";
import { Link } from "react-router-dom";
import { useContext } from "react";

const FeedWidget = ({ feed, updateFeeds }) => {
	const { viewer } = useContext(AuthContext);

	return (
		<div className="explore-block bg-gray-800 rounded-lg flex flex-col items-flex-start feed-widget-container">
			<div className="feed-widget-info">
				<Link className="feed-widget-link" to={`/${feed?.is_group ? "s" : "u"}/${feed?.feed_name}/Main`}>
					<FeedPhoto className="small-feed-photo" photo={feed?.feed_photo} loading="lazy" />
					<p className="feed-list-text feed-widget-name">{feed?.feed_name || "(Unknown Feed)"}</p>
				</Link>
				<p className="small-text faded-text feed-widget-type">{feed?.is_group ? "Subject" : "User"}</p>
			</div>
			<p className="description">{feed?.description}</p>
			{viewer && feed?.feed_id !== viewer?.feed_id ? (
				<FollowerChangeButton feed={feed} showFollowers={true} showName={false} showVertical={true} updateFeeds={updateFeeds} viewerId={viewer?.feed_id} />
			) : (
				<p className="small-text">{feed?.follower_count || '0'} {feed?.follower_count === 1 ? 'follower' : 'followers'}</p>
			)}
		</div>
	);
};

export default FeedWidget;