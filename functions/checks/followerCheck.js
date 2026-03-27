import { Followers } from '../../models/feeds.js';

//Could add checking requests as well
async function FollowerCheck(follower_id, feed_id) {
    try {
        const following = await Followers.findOne({
            where: {
                follower_id,
                feed_id
            }
        });
        return { following: !!following };
    } catch (error) {
        return { following: false };
    }
}

export default FollowerCheck;