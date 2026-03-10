import { Posts } from "../../models/relationships.js";
import { Op } from 'sequelize';

export async function fetchDefaultPosts({ locationId, feedId, isGroup, isMain, offset, limit, includeOptions, viewerId }) {
	const whereClause = {
		...(!isMain && locationId ? { channel_id: locationId } : {}),
		...(isMain && feedId && !isGroup ? { poster_id: feedId } : {}),
		...(isMain && isGroup ? { feed_id: feedId } : {}),
		// On a user's Main channel, non-owners only see public posts
		...(isMain && !isGroup && feedId && viewerId !== feedId ? { is_private: false } : {}),
	};
	const rows = await Posts.findAll({
		attributes: ['post_id'],
		where: whereClause,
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
