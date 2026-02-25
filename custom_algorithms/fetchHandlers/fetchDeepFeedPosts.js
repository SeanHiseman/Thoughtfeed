import { DeepFeedContent, Posts } from "../../models/relationships.js";
import { Op } from 'sequelize';

// feedIds can be passed directly (for the "following" case) to skip the DB lookup
export async function fetchDeepFeedPosts({ locationId, feedIds, offset, limit, includeOptions }) {
	let allFeedIds = feedIds || null;

	if (!allFeedIds) {
		const deepFeedId = locationId.replace(/^deep_/, '');
		const contents = await DeepFeedContent.findAll({
			where: { deep_feed_id: deepFeedId },
			attributes: ['feed_id'],
			raw: true
		});
		allFeedIds = contents.map(c => c.feed_id).filter(Boolean);
	}

	if (!allFeedIds.length) return [];

	const rows = await Posts.findAll({
		attributes: ['post_id'],
		where: { feed_id: { [Op.in]: allFeedIds } },
		order: [['created_at', 'DESC']],
		limit,
		offset,
		raw: true
	});
	if (!rows.length) return [];

	const orderedIds = rows.map(r => r.post_id);
	const posts = await Posts.findAll({
		where: { post_id: { [Op.in]: orderedIds } },
		include: includeOptions,
		raw: false
	});
	const orderMap = new Map(orderedIds.map((id, i) => [id, i]));
	posts.sort((a, b) => orderMap.get(a.post_id) - orderMap.get(b.post_id));
	return posts;
}
