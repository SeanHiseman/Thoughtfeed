import { Op } from 'sequelize';
import { Posts } from "../../models/relationships.js";

export async function fetchExplorePosts({ offset, limit, includeOptions }) {
	const rows = await Posts.findAll({
		attributes: ['post_id'],
		where: { parent_id: null },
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
