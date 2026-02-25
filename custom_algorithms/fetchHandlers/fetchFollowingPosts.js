import { Posts } from "../../models/relationships.js";
import { Op } from 'sequelize';

export async function fetchFollowingPosts({ followedFeedIdsSafe, viewerId, offset, limit, includeOptions }) {
	if (!followedFeedIdsSafe.length) return [];
	return Posts.findAll({
		where: {
			feed_id: { [Op.in]: followedFeedIdsSafe },
			parent_id: null,
			...(viewerId ? { poster_id: { [Op.not]: viewerId } } : {})
		},
		include: includeOptions,
		order: [['created_at', 'DESC']],
		limit,
		offset,
		raw: false
	});
}
