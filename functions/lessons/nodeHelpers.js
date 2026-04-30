import { Feeds, FeedChannels, KnowledgeGraphs, KnowledgeNodes, Posts } from '../../models/relationships.js';
import { Op } from 'sequelize';

export async function getPrevLessons(postId) {
	const currentNode = await KnowledgeNodes.findOne({ where: { post_id: postId } });
	if (!currentNode || !Array.isArray(currentNode.prerequisites) || !currentNode.prerequisites.length) return [];
	const predecessors = await KnowledgeNodes.findAll({
		where: { node_id: currentNode.prerequisites, graph_id: currentNode.graph_id },
		attributes: ['node_id', 'graph_id', 'title', 'description', 'topic_id', 'post_id', 'depth', 'is_generating']
	});
	if (!predecessors.length) return [];
	const graph = await KnowledgeGraphs.findByPk(currentNode.graph_id, { attributes: ['feed_id'] });
	let urlLetter = 'g', feed_name = null;
	if (graph?.feed_id) {
		const f = await Feeds.findByPk(graph.feed_id, { attributes: ['feed_name', 'is_group'] });
		feed_name = f?.feed_name || null;
		urlLetter = f?.is_group ? 'g' : 'u';
	}
	const topicIds = [...new Set(predecessors.map(n => n.topic_id).filter(Boolean))];
	const topicChannels = topicIds.length
		? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'] })
		: [];
	const topicNameMap = {};
	for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;
	return predecessors.sort((a, b) => a.depth - b.depth).slice(0, 3).map(n => {
		const channelName = n.topic_id ? topicNameMap[n.topic_id] : null;
		const channelUrl = feed_name && channelName ? `/${urlLetter}/${feed_name}/${channelName}` : null;
		return {
			node_id: n.node_id, graph_id: n.graph_id, title: n.title, description: n.description,
			post_id: n.post_id, is_generating: n.is_generating,
			channel_url: channelUrl,
			url: n.post_id && channelUrl ? `${channelUrl}/${n.post_id}` : null
		};
	});
}

export async function getNextLessons(postId) {
	const currentNode = await KnowledgeNodes.findOne({ where: { post_id: postId } });
	if (currentNode) {
		const allNodes = await KnowledgeNodes.findAll({
			where: { graph_id: currentNode.graph_id, node_id: { [Op.ne]: currentNode.node_id } },
			attributes: ['node_id', 'graph_id', 'title', 'description', 'topic_id', 'post_id', 'depth', 'prerequisites', 'is_generating']
		});
		const successors = allNodes.filter(n => Array.isArray(n.prerequisites) && n.prerequisites.includes(currentNode.node_id));
		if (successors.length) {
			const graph = await KnowledgeGraphs.findByPk(currentNode.graph_id, { attributes: ['feed_id'] });
			let urlLetter = 'g', feed_name = null;
			if (graph?.feed_id) {
				const f = await Feeds.findByPk(graph.feed_id, { attributes: ['feed_name', 'is_group'] });
				feed_name = f?.feed_name || null;
				urlLetter = f?.is_group ? 'g' : 'u';
			}
			const topicIds = [...new Set(successors.map(n => n.topic_id).filter(Boolean))];
			const topicChannels = topicIds.length > 0
				? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'] })
				: [];
			const topicNameMap = {};
			for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;
			return successors.sort((a, b) => a.depth - b.depth).slice(0, 3).map(n => {
				const channelName = n.topic_id ? topicNameMap[n.topic_id] : null;
				const channelUrl = feed_name && channelName ? `/${urlLetter}/${feed_name}/${channelName}` : null;
				return {
					node_id: n.node_id, graph_id: n.graph_id, title: n.title, description: n.description,
					post_id: n.post_id, is_generating: n.is_generating,
					channel_url: channelUrl,
					url: n.post_id && channelUrl ? `${channelUrl}/${n.post_id}` : null
				};
			});
		}
	}
	// Fallback: other lesson posts in same channel
	const currentPost = await Posts.findByPk(postId, { attributes: ['channel_id'] });
	if (!currentPost?.channel_id) return [];
	const siblings = await Posts.findAll({
		where: { channel_id: currentPost.channel_id, post_id: { [Op.ne]: postId }, lesson_content: { [Op.ne]: null } },
		attributes: ['post_id', 'lesson_content'],
		include: [{ model: FeedChannels, as: 'parentChannel', attributes: ['channel_name', 'feed_id'] }],
		limit: 3
	});
	const feedIds = [...new Set(siblings.map(s => s.parentChannel?.feed_id).filter(Boolean))];
	const feedMap = {};
	if (feedIds.length) {
		const feeds = await Feeds.findAll({ where: { feed_id: feedIds }, attributes: ['feed_id', 'feed_name', 'is_group'] });
		for (const f of feeds) feedMap[f.feed_id] = f;
	}
	return siblings.map(s => {
		const f = feedMap[s.parentChannel?.feed_id];
		const urlLetter = f?.is_group ? 'g' : 'u';
		let title = 'Lesson';
		try { const lc = typeof s.lesson_content === 'string' ? JSON.parse(s.lesson_content) : s.lesson_content; title = lc?.title || 'Lesson'; } catch {}
		return {
			node_id: s.post_id, graph_id: null, title, description: null, post_id: s.post_id, is_generating: false,
			url: f?.feed_name && s.parentChannel?.channel_name ? `/${urlLetter}/${f.feed_name}/${s.parentChannel.channel_name}/${s.post_id}` : null
		};
	});
}
