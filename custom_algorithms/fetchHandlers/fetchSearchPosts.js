import { Op } from 'sequelize';
import { Posts } from "../../models/relationships.js";
import Sequelize from 'sequelize';

export async function fetchSearchPosts({ keyword, offset, limit, includeOptions }) {
	const searchTerm = keyword.trim().includes(' ')
		? `"${keyword.replace(/"/g, '\\"')}"`
		: keyword;
	const escapedKeyword = Posts.sequelize.escape(searchTerm);
	const rows = await Posts.findAll({
		attributes: ['post_id'],
		where: {
			[Op.and]: Sequelize.literal(`MATCH (title, text_body) AGAINST (${escapedKeyword} IN BOOLEAN MODE)`),
			is_private: false
		},
		order: [['created_at', 'DESC']],
		limit,
		offset,
		raw: true
	});
	if (!rows.length) return { posts: [], status: "ok", message: "" };
	const orderedIds = rows.map(r => r.post_id);
	const posts = await Posts.findAll({
		where: { post_id: { [Op.in]: orderedIds } },
		include: includeOptions,
		raw: false
	});
	const orderMap = new Map(orderedIds.map((id, i) => [id, i]));
	return posts.sort((a, b) => orderMap.get(a.post_id) - orderMap.get(b.post_id));
}
