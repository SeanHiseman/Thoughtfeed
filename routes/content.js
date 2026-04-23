import { CourseProgress, Feeds, FeedChannels, FeedWidgets, KnowledgeGraphs, KnowledgeNodes, LessonConcepts, LessonConversations, LessonScores, LessonSections, Posts, PostDrafts, PostVotes, Reposts, SavedPosts, Users, ViewedPosts } from '../models/relationships.js';
import { enrichPosts } from '../functions/enrichPosts.js';
import authenticateCheck from '../functions/checks/authenticateCheck.js';
import cheerio from 'cheerio';
import { ContentAnalyser } from '../functions/contentAnalyser.js';
import { DeleteFromS3, UploadToS3 } from '../functions/media_handling/s3Handling.js';
import DeleteMedia, { deleteLessonAudio } from '../functions/media_handling/deleteMedia.js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { GenerateFileName } from '../functions/media_handling/generateFileName.js';
import multer from 'multer';
import { Op, Sequelize } from 'sequelize';
import { Router } from 'express';
import path from 'path';
import sequelize from '../databaseSetup.js';
import { standardLimiter, higherLimiter } from '../functions/checks/limiters.js';
import { computeHotness } from '../functions/postRanking.js';
import UpdateMediaFiles from '../functions/media_handling/updateMediaFiles.js';
import { v4 } from 'uuid';
import { getSiteRole, isSiteMod } from '../functions/checks/permissionCheck.js';

async function getPrevLessons(postId) {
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
	return predecessors.sort((a, b) => a.depth - b.depth).map(n => {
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

async function getNextLessons(postId) {
	const currentNode = await KnowledgeNodes.findOne({ where: { post_id: postId } });
	if (currentNode) {
		// Find all nodes in the graph, then filter to successors (nodes that list currentNode as a prerequisite)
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
			// Build URLs using each successor node's topic_id
			const topicIds = [...new Set(successors.map(n => n.topic_id).filter(Boolean))];
			const topicChannels = topicIds.length > 0
				? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'] })
				: [];
			const topicNameMap = {};
			for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;
			return successors.sort((a, b) => a.depth - b.depth).map(n => {
				const channelName = n.topic_id ? topicNameMap[n.topic_id] : null;
				const channelUrl = feed_name && channelName ? `/${urlLetter}/${feed_name}/${channelName}` : null;
				return {
					node_id: n.node_id,
					graph_id: n.graph_id,
					title: n.title,
					description: n.description,
					post_id: n.post_id,
					is_generating: n.is_generating,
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
		limit: 5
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

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mediaDir = path.join(__dirname, '..', 'media', 'content');
const postsDir = path.join(__dirname, '..', 'media', 'posts');
if (!fs.existsSync(mediaDir)) fs.mkdirSync(mediaDir, { recursive: true });
if (!fs.existsSync(postsDir)) fs.mkdirSync(postsDir, { recursive: true });
const contentAnalyser = new ContentAnalyser();
const router = Router();
//const calculateFileSizes = files => files.reduce((total, file) => total + file.size, 0) / (1024 * 1024);

const checkStorageLimit = async (req, res, next) => {
    try {
        const user = await Users.findByPk(req.session.user_id);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }
        const maxStorage = user.has_membership ? 30 * 1024 : 300; //Weekly limit of 30GB for members, 300MB for non-members
        if (user.storage_count >= maxStorage) {
            return res.status(413).json({ success: false, message: `Weekly limit of ${maxStorage}MB exceeded` });
        }
        req.currentUser = user;
        next();
    } catch (error) {
		console.error(new Date().toISOString(), 'Error checking storage limit:', error);
        return res.status(500).json({ success: false, error: error.message });
    }
};

router.post('/channel_posts', standardLimiter, async (req, res) => {
	try {
		const { channelId, feedId, includeReposts = true, isGroup, isMain, isSingle, postId, limit = 50, offset = 0 } = req.body;
		const userId = req.session.user_id;
		const viewerId = req.session.viewer_id;
		const includeOptions = [{
			as: 'parentChannel',
			attributes: ['channel_id', 'channel_name', 'feed_id'],
			include: [{ model: Feeds }],
			model: FeedChannels,
			required: false
		},{
			as: 'poster',
			model: Feeds,
			required: false
		},{
			as: 'quotedPost',
			model: Posts,
			required: false,
			include: [
				{
					as: 'poster',
					model: Feeds,
					attributes: ['feed_id', 'feed_name', 'feed_photo']
				},
				{
					as: 'parentChannel',
					model: FeedChannels,
					attributes: ['channel_id', 'channel_name'],
					include: [{
						model: Feeds,
						attributes: ['feed_id', 'feed_name', 'is_group']
					}]
				}
			]
		},{
			as: 'votes',
			attributes: ['downvotes', 'upvotes'],
			model: PostVotes,
			required: false
		}];
		if (isSingle === true) {
			const singlePost = await Posts.findOne({
				include: includeOptions,
				where: {
					...(channelId ? { channel_id: channelId } : {}),
					feed_id: feedId,
					post_id: postId
				}
			});
			// Block private posts from users who are neither the poster nor the feed owner
			if (singlePost?.is_private && viewerId !== singlePost.poster_id && viewerId !== feedId) {
				return res.status(404).json({ success: false, message: 'Post not found' });
			}
			if (!singlePost) {
				return res.status(404).json({ success: false, message: 'Post not found' });
			}
			let parentPost = null;
			if (singlePost.parent_id) {
				parentPost = await Posts.findOne({
					include: includeOptions,
					where: {
						post_id: singlePost.parent_id,
						feed_id: feedId
					}
				});
				//Add vote and bookmark information for parent post
				if (parentPost && viewerId) {
					const parentVoteRow = await PostVotes.findOne({
						attributes: ['upvotes', 'downvotes'],
						where: { post_id: parentPost.post_id, voter_id: viewerId },
						raw: true
					});
					parentPost.dataValues.has_upvoted = parentVoteRow ? parentVoteRow.upvotes > 0 : false;
					parentPost.dataValues.has_downvoted = parentVoteRow ? parentVoteRow.downvotes > 0 : false;
					const parentSaved = await SavedPosts.findOne({
						where: { post_id: parentPost.post_id, saver_id: viewerId }
					});
					parentPost.dataValues.is_saved = Boolean(parentSaved);
					const parentRepost = await Reposts.findOne({
						where: { post_id: parentPost.post_id, reposter_id: viewerId }
					});
					parentPost.dataValues.has_reposted = Boolean(parentRepost);
				}
			}
			const voteRow = viewerId
				? await PostVotes.findOne({
					attributes: ['upvotes', 'downvotes'],
					where: { post_id: postId, voter_id: viewerId },
					raw: true
				})
				: null;
			singlePost.dataValues.has_upvoted = voteRow ? voteRow.upvotes > 0 : false;
			singlePost.dataValues.has_downvoted = voteRow ? voteRow.downvotes > 0 : false;
			const existing = viewerId
				? await SavedPosts.findOne({ where: { post_id: postId, saver_id: viewerId } })
				: null;
			singlePost.dataValues.is_saved = Boolean(existing);
			const repostRow = viewerId
				? await Reposts.findOne({ where: { post_id: postId, reposter_id: viewerId } })
				: null;
			singlePost.dataValues.has_reposted = Boolean(repostRow);
			if (userId) {
				const conv = await LessonConversations.findOne({
					where: { user_id: userId, post_id: postId },
					attributes: ['messages']
				});
				if (conv) singlePost.dataValues.chat_messages = JSON.parse(conv.messages);
			}
			if (singlePost.lesson_content) {
				const [next_lessons, prev_lessons] = await Promise.all([getNextLessons(postId), getPrevLessons(postId)]);
				singlePost.dataValues.next_lessons = next_lessons;
				singlePost.dataValues.prev_lessons = prev_lessons;
			}
			return res.status(200).json({ success: true, post: singlePost, parent: parentPost });
		}
		const whereClause = {
			...(!isMain && channelId ? { channel_id: channelId } : {}),
			...(isMain && feedId && !isGroup ? { poster_id: feedId } : {}),
			...(isMain && isGroup ? { feed_id: feedId } : {}),
			...(isMain && !isGroup && feedId && viewerId !== feedId ? { is_private: false } : {}),
		};
		const idRows = await Posts.findAll({
			attributes: ['post_id'],
			where: whereClause,
			order: [['created_at', 'DESC']],
			limit,
			offset,
			raw: true
		});
		const orderedIds = idRows.map(r => r.post_id);
		const rawPosts = orderedIds.length ? await Posts.findAll({
			where: { post_id: { [Op.in]: orderedIds } },
			include: includeOptions,
			raw: false
		}) : [];
		const orderMap = new Map(orderedIds.map((id, i) => [id, i]));
		rawPosts.sort((a, b) => orderMap.get(a.post_id) - orderMap.get(b.post_id));
		const posts = await enrichPosts(rawPosts, viewerId, includeOptions);
		const status = 'ok';
		const message = '';
		const lessonPosts = posts.filter(p => (p.dataValues || p).lesson_content);
		if (lessonPosts.length) {
			const lessonPostIds = lessonPosts.map(p => (p.dataValues || p).post_id);
			const [convs, nodes] = await Promise.all([
				userId ? LessonConversations.findAll({
					where: { user_id: userId, post_id: lessonPostIds },
					attributes: ['post_id', 'messages']
				}) : [],
				KnowledgeNodes.findAll({
					where: { post_id: lessonPostIds },
					attributes: ['node_id', 'post_id', 'graph_id']
				})
			]);
			if (userId && convs.length) {
				const convMap = {};
				for (const c of convs) convMap[c.post_id] = JSON.parse(c.messages);
				for (const p of posts) {
					if (convMap[(p.dataValues || p).post_id]) {
						if (p.dataValues) p.dataValues.chat_messages = convMap[p.post_id];
						else p.chat_messages = convMap[p.post_id];
					}
				}
			}
				if (nodes.length) {
				const graphIds = [...new Set(nodes.map(n => n.graph_id))];
				const [allGraphNodes, graphs] = await Promise.all([
					// Fetch ALL nodes (including ungenerated) to find successors
					KnowledgeNodes.findAll({
						where: { graph_id: graphIds },
						attributes: ['node_id', 'graph_id', 'title', 'description', 'post_id', 'depth', 'prerequisites', 'is_generating', 'topic_id']
					}),
					KnowledgeGraphs.findAll({
						where: { graph_id: graphIds },
						attributes: ['graph_id', 'feed_id']
					})
				]);
				const graphUrlMap = {};
				const topicIds = [...new Set(allGraphNodes.map(n => n.topic_id).filter(Boolean))];
				const topics = topicIds.length ? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'] }) : [];
				const topicNameMap = {};
				for (const t of topics) topicNameMap[t.channel_id] = t.channel_name;
				await Promise.all(graphs.map(async g => {
					if (!g.feed_id) return;
					const f = await Feeds.findByPk(g.feed_id, { attributes: ['feed_name', 'is_group'] });
					if (!f) return;
					graphUrlMap[g.graph_id] = { feed_name: f.feed_name, urlLetter: f.is_group ? 'g' : 'u' };
				}));
				const nodePostMap = {};
				for (const n of nodes) nodePostMap[n.post_id] = n;
				const allGraphNodesMap = {};
				for (const n of allGraphNodes) allGraphNodesMap[n.node_id] = n;
				for (const p of lessonPosts) {
					const pid = (p.dataValues || p).post_id;
					const node = nodePostMap[pid];
					if (!node) continue;
					const fullNode = allGraphNodesMap[node.node_id] || node;
					const mapNode = n => {
						const urls = graphUrlMap[n.graph_id];
						const channelName = n.topic_id ? topicNameMap[n.topic_id] : null;
						const chanUrl = urls?.feed_name && channelName ? `/${urls.urlLetter}/${urls.feed_name}/${channelName}` : null;
						return {
							node_id: n.node_id, graph_id: n.graph_id, title: n.title, description: n.description,
							post_id: n.post_id, is_generating: n.is_generating,
							channel_url: chanUrl,
							url: n.post_id && chanUrl ? `${chanUrl}/${n.post_id}` : null
						};
					};
					// Find successors: nodes in same graph that list this node as a prerequisite
					const successors = allGraphNodes
						.filter(n => n.graph_id === node.graph_id && n.node_id !== node.node_id && Array.isArray(n.prerequisites) && n.prerequisites.includes(node.node_id))
						.sort((a, b) => a.depth - b.depth)
						.map(mapNode);
					// Find predecessors: nodes listed in this node's prerequisites
					const predecessors = Array.isArray(fullNode.prerequisites) && fullNode.prerequisites.length
						? allGraphNodes.filter(n => fullNode.prerequisites.includes(n.node_id)).sort((a, b) => a.depth - b.depth).map(mapNode)
						: [];
					if (p.dataValues) { p.dataValues.next_lessons = successors; p.dataValues.prev_lessons = predecessors; }
					else { p.next_lessons = successors; p.prev_lessons = predecessors; }
				}
			}
			// Fallback: for lesson posts still without next_lessons, use other lessons in same channel
			const unlinked = lessonPosts.filter(p => !(p.dataValues ? p.dataValues.next_lessons : p.next_lessons));
			if (unlinked.length) {
				const chanIds = [...new Set(unlinked.map(p => (p.dataValues || p).channel_id).filter(Boolean))];
				const chanSiblings = await Posts.findAll({
					where: { channel_id: chanIds, post_id: { [Op.notIn]: lessonPostIds }, lesson_content: { [Op.ne]: null } },
					attributes: ['post_id', 'channel_id', 'lesson_content'],
					include: [{ model: FeedChannels, as: 'parentChannel', attributes: ['channel_name', 'feed_id'] }],
					limit: 20
				});
				const sibFeedIds = [...new Set(chanSiblings.map(s => s.parentChannel?.feed_id).filter(Boolean))];
				const sibFeedMap = {};
				if (sibFeedIds.length) {
					const sibFeeds = await Feeds.findAll({ where: { feed_id: sibFeedIds }, attributes: ['feed_id', 'feed_name', 'is_group'] });
					for (const f of sibFeeds) sibFeedMap[f.feed_id] = f;
				}
				const sibsByChannel = {};
				for (const s of chanSiblings) {
					const cid = s.channel_id;
					if (!sibsByChannel[cid]) sibsByChannel[cid] = [];
					const f = sibFeedMap[s.parentChannel?.feed_id];
					let title = 'Lesson';
					try { const lc = typeof s.lesson_content === 'string' ? JSON.parse(s.lesson_content) : s.lesson_content; title = lc?.title || 'Lesson'; } catch {}
					sibsByChannel[cid].push({
						node_id: s.post_id, graph_id: null, title, description: null, post_id: s.post_id, is_generating: false,
						url: f?.feed_name && s.parentChannel?.channel_name ? `/${f.is_group ? 'g' : 'u'}/${f.feed_name}/${s.parentChannel.channel_name}/${s.post_id}` : null
					});
				}
				for (const p of unlinked) {
					const cid = (p.dataValues || p).channel_id;
					const siblings = (sibsByChannel[cid] || []).slice(0, 5);
					if (p.dataValues) p.dataValues.next_lessons = siblings;
					else p.next_lessons = siblings;
				}
			}
		}
		return res.status(200).json({ success: true, posts: posts, status: status, message: message });
	} catch (error) {
		console.error(new Date().toISOString(), '/channel_posts error:', error);
		return res.status(500).json({ success: false, message: 'Error getting posts.' });
	}
});

router.post('/content_vote', higherLimiter, authenticateCheck, async (req, res) => {
	const transaction = await sequelize.transaction();
	try {
		const { feedId, postId, voteType } = req.body;
		const content = await Posts.findByPk(postId, {
			transaction,
			lock: transaction.LOCK.UPDATE
		});
		if (!content) {
			await transaction.rollback();
			return res.status(404).json({ success: false, message: 'Content not found' });
		}
		const [vote] = await PostVotes.findOrCreate({
			where: { post_id: postId, voter_id: feedId },
			defaults: { vote_id: v4(), upvotes: 0, downvotes: 0 },
			transaction,
		});
		const prevDownvotes = vote.downvotes;
		const prevUpvotes = vote.upvotes;
		if (voteType === 'upvote') {
			vote.upvotes = prevUpvotes ? 0 : 1;
			vote.downvotes = 0;
		}
		if (voteType === 'downvote') {
			vote.downvotes = prevDownvotes ? 0 : 1;
			vote.upvotes = 0;
		}
		const deltaDownvotes = vote.downvotes - prevDownvotes;
		const deltaUpvotes = vote.upvotes - prevUpvotes;
		content.upvotes += deltaUpvotes;
		content.downvotes += deltaDownvotes;
		await vote.save({ transaction });
		await content.save({ transaction });
		const newHotness = computeHotness({
			upvotes: content.upvotes,
			downvotes: content.downvotes,
			createdAt: content.created_at,
			referenceTime: Math.floor(Date.now() / 1000),
			boost: content.boost_amount
		});
		await Posts.update(
			{ rank_hotness: newHotness, rank_updated_at: new Date() },
			{ where: { post_id: postId }, transaction }
		);
		await transaction.commit();
		return res.status(200).json({
			success: true,
			upvotes: content.upvotes,
			downvotes: content.downvotes,
			hasUpvoted: vote.upvotes === 1,
			hasDownvoted: vote.downvotes === 1
		});
	} catch (error) {
		await transaction.rollback();
		console.error(new Date().toISOString(), '/content_vote error:', error);
		return res.status(500).json({ success: false });
	}
});

//Checks individual file sizes
const postFilter = (req, file, cb) => {
	const ALLOWED_MIME_TYPES = [
		'image/jpeg',
		'image/png',
		'image/gif',
		'image/webp',
		'image/avif',
		'image/heic',
		'image/heif',
		'video/mp4',
		'video/quicktime',
		'video/webm',
		'video/x-matroska'
	];
	const ALLOWED_EXTENSIONS = [
		'.jpg',
		'.jpeg',
		'.png',
		'.gif',
		'.webp',
		'.avif',
		'.heic',
		'.heif',
		'.mp4',
		'.mov',
		'.webm',
		'.mkv'
	];
	const extname = path.extname(file.originalname).toLowerCase();
	const isValidExtension = ALLOWED_EXTENSIONS.includes(extname);
	const isValidMimeType = ALLOWED_MIME_TYPES.includes(file.mimetype);
	if (!isValidExtension || !isValidMimeType) {
		return cb(new Error('File type not allowed'));
	}
	const isVideo = file.mimetype.startsWith('video/');
	const maxImageSize = (req.session?.user?.has_membership ? 500 : 5) * 1024 * 1024; //500MB vs 5MB
	const maxVideoSize = (req.session?.user?.has_membership ? 10000 : 100) * 1024 * 1024; //10GB vs 100MB
	const maxSize = isVideo ? maxVideoSize : maxImageSize;
	if (file.size > maxSize) {
		return cb(new Error(`File exceeds the limit of ${maxSize / (1024 * 1024)}MB`));
	}
	cb(null, true);
};

let postUpload
if (process.env.NODE_ENV === 'production') {
	postUpload = multer({
		fileFilter: postFilter,
		storage: multer.memoryStorage()
	})
} else {
	const postStorage = multer.diskStorage({
		destination: (req, file, cb) => {
			cb(null, mediaDir)
		},
		filename: (req, file, cb) => {
			const uniqueFilename = `${v4()}${path.extname(file.originalname).toLowerCase()}`
			cb(null, uniqueFilename)
		}
	})
	postUpload = multer({
		fileFilter: postFilter,
		storage: postStorage
	})
}

//Unified route for creating and editing posts and drafts
router.post("/create_post", standardLimiter, authenticateCheck, checkStorageLimit, postUpload.array("files"), async (req, res) => {
    try {
        let { boost_amount, channel_id, content, draft_id, feed_id, is_private, parent_id, post_id, poster_id, quoted_post_id, title, publish_draft } = req.body;
        if (draft_id === 'null' || draft_id === 'undefined') draft_id = null;
        if (post_id === 'null' || post_id === 'undefined') post_id = null;
        if (quoted_post_id === 'null' || quoted_post_id === 'undefined') quoted_post_id = null;
        content = content || "";
        //Parse HTML content
        const $ = cheerio.load(content, { decodeEntities: false });
        //Handle local media uploads
        const mediaElements = $("img[src^='blob:'], video source[src^='blob:']").toArray();
        for (let i = 0; i < mediaElements.length; i++) {
            const el = mediaElements[i];
            const file = req.files[i];
            if (!file) continue;
            if (process.env.NODE_ENV === "production") {
                const fileName = GenerateFileName(file, "media");
				const s3Key = `content/${fileName}`; //Content folder of S3 bucket
                await UploadToS3(s3Key, file.buffer, file.mimetype);
                const src = `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
                $(el).attr("src", src).removeAttr("blob:");
            } else {
                const fileName = file.filename;
                const localPath = path.join(mediaDir, fileName);
                if (file.path !== localPath) fs.copyFileSync(file.path, localPath);
                const src = "/" + path.join("media", "content", fileName).replace(/\\/g, "/");
                $(el).attr("src", src).removeAttr("blob:");
            }
        }
        //Generate and store final HTML
        const finalHtml = $.html();
        let contentUrl;
        const htmlFileName = GenerateFileName({ originalname: "post.html" }, "post");
        if (process.env.NODE_ENV === "production") {
            const s3Key = `posts/${htmlFileName}`;
            await UploadToS3(s3Key, Buffer.from(finalHtml), "text/html");
            contentUrl = `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
        } else {
            const localPath = path.join(postsDir, htmlFileName);
            fs.writeFileSync(localPath, finalHtml);
            contentUrl = `/media/posts/${htmlFileName}`;
        }
        //Run text/embedding analysis
        const textBody = await contentAnalyser.extractTextBody(finalHtml);
        const analysis = {
            text_body: textBody,
            text_length: textBody.length,
        };
        let result = null;
        //Update existing post
        if (post_id) {
            const post = await Posts.findByPk(post_id);
            if (post) {
                await UpdateMediaFiles(post.content, contentUrl);
                post.content = contentUrl;
				post.title = title; //New post might not have title
                if (channel_id) post.channel_id = channel_id;
                if (feed_id) post.feed_id = feed_id;
                if (parent_id) post.parent_id = parent_id;
                if (quoted_post_id !== undefined) post.quoted_post_id = quoted_post_id;
                if (boost_amount) post.boost_amount = boost_amount;
                Object.assign(post, analysis, flags);
                post.updated_at = Sequelize.literal("CURRENT_TIMESTAMP(3)");
                await post.save();
                result = post;
            }
        }
        //Publish draft as post
        else if (draft_id && publish_draft === 'true') {
            const draft = await PostDrafts.findByPk(draft_id);
            const newPostId = v4();
            const postData = {
                post_id: newPostId,
                channel_id,
                content: contentUrl,
                feed_id,
                is_private,
                parent_id,
                poster_id,
                quoted_post_id,
                title,
                rank_hotness: 0.1,
                boost_amount,
                ...analysis,
            };
            result = await Posts.create(postData);
            await Feeds.increment('post_count', { by: 1, where: { feed_id } });
            await FeedChannels.increment('post_count', { by: 1, where: { channel_id } });
            //Also increment post count for the user's personal feed
            if (poster_id && poster_id !== feed_id) {
                await Feeds.increment('post_count', { by: 1, where: { feed_id: poster_id } });
            }
            if (draft) await PostDrafts.destroy({ where: { draft_id } });
            //Emit socket event for new reply notification
            if (parent_id) {
                const parentPost = await Posts.findOne({ where: { post_id: parent_id } });
                if (parentPost && parentPost.poster_id !== poster_id) {
                    const io = req.app.get('io');
                    if (io) {
                        io.to(parentPost.poster_id.toString()).emit('new_reply_notification', {
                            postId: newPostId,
                            replierId: poster_id,
                            parentPosterId: parentPost.poster_id
                        });
                    }
                }
            }
        }
        //Create or update draft
        else if (draft_id) {
            const existingDraft = await PostDrafts.findByPk(draft_id);
            if (existingDraft?.content) await UpdateMediaFiles(existingDraft.content, contentUrl);
            result = await PostDrafts.upsert({
                draft_id,
                feed_id,
                channel_id,
                parent_id: parent_id || null,
                content: contentUrl,
                title: title || null,
                poster_id
            });
        }
        //Create new post
        else {
            const newPostId = v4();
            const postData = {
                post_id: newPostId,
                channel_id,
                content: contentUrl,
                feed_id,
                is_private,
                parent_id,
                poster_id,
                quoted_post_id,
                title,
                rank_hotness: 0.1,
                boost_amount,
                ...analysis,
            };
            result = await Posts.create(postData);
            await Feeds.increment('post_count', { by: 1, where: { feed_id } });
            await FeedChannels.increment('post_count', { by: 1, where: { channel_id } });
            //Also increment post count for the user's personal feed
            if (poster_id && poster_id !== feed_id) {
                await Feeds.increment('post_count', { by: 1, where: { feed_id: poster_id } });
            }
            if (parent_id) {
                const parentPost = await Posts.findOne({ where: { post_id: parent_id } });
                if (parentPost) {
                    parentPost.replies += 1;
                    await parentPost.save();
                    //Emit socket event for new reply notification
                    if (parentPost.poster_id !== poster_id) {
                        const io = req.app.get('io');
                        if (io) {
                            io.to(parentPost.poster_id.toString()).emit('new_reply_notification', {
                                postId: newPostId,
                                replierId: poster_id,
                                parentPosterId: parentPost.poster_id
                            });
                        }
                    }
                }
            }
        }
        return res.status(200).json({ success: true, result });
    } catch (error) {
        if (req.files?.length > 0) {
            for (const file of req.files) {
                try {
                    if (process.env.NODE_ENV === "production") {
                        await DeleteFromS3(`content/${file.filename}`);
                    } else if (fs.existsSync(file.path)) {
                        fs.unlinkSync(file.path);
                    }
                } catch (cleanupErr) {
                    console.error(new Date().toISOString(), 'Failed to cleanup file:', cleanupErr);
                }
            }
        }
        console.error(new Date().toISOString(), '/create_post error:', error);
        return res.status(500).json({ success: false, message: "Error creating post" });
    }
});

router.post("/explore_posts", standardLimiter, async (req, res) => {
    try {
        const { limit = 50, offset = 0, lessonsOnly, excludeFeedIds } = req.body;
        const viewerId = req?.session?.viewer_id || null;
        const includeOptions = [{
            model: Feeds,
            as: "poster",
        },{
            model: FeedChannels,
            as: "parentChannel",
            attributes: ["channel_id", "channel_name", "feed_id"],
            include: [{ model: Feeds }],
            required: false
        },{
            as: 'quotedPost',
            model: Posts,
            required: false,
            include: [
                {
                    as: 'poster',
                    model: Feeds,
                    attributes: ['feed_id', 'feed_name', 'feed_photo']
                },
                {
                    as: 'parentChannel',
                    model: FeedChannels,
                    attributes: ['channel_id', 'channel_name'],
                    include: [{
                        model: Feeds,
                        attributes: ['feed_id', 'feed_name', 'is_group']
                    }]
                }
            ]
        },{
            model: PostVotes,
            as: "votes",
            attributes: ["upvotes", "downvotes"],
            required: false,
        }];
        const where = { is_private: false, parent_id: null };
        if (lessonsOnly) where.is_lesson = true;
        if (viewerId) where.poster_id = { [Op.ne]: viewerId };
        if (Array.isArray(excludeFeedIds) && excludeFeedIds.length) {
            const excludedChannels = await FeedChannels.findAll({
                where: { feed_id: { [Op.in]: excludeFeedIds } },
                attributes: ['channel_id'],
                raw: true
            });
            const excludedChannelIds = excludedChannels.map(c => c.channel_id);
            if (excludedChannelIds.length) where.channel_id = { [Op.notIn]: excludedChannelIds };
        }
        // Two-step fetch: get IDs by hotness first (index scan), then join for full data
        const idRows = await Posts.findAll({
            where,
            attributes: ['post_id'],
            order: [['rank_hotness', 'DESC']],
            limit,
            offset,
            raw: true,
        });
        const postIds = idRows.map(r => r.post_id);
        if (!postIds.length) return res.status(200).json({ hasMore: false, posts: [] });
        const posts = await Posts.findAll({
            where: { post_id: { [Op.in]: postIds } },
            include: includeOptions,
            order: [['rank_hotness', 'DESC']],
        });
        const hasMore = postIds.length === limit;
        res.status(200).json({ hasMore, posts });
    } catch (error) {
        console.error(new Date().toISOString(), '/explore_posts error:', error);
        res.status(500).json({ success: false, message: 'Error fetching explore posts.' });
    }
});

router.get('/get_post_drafts', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { channel_id, poster_id, limit = 50, offset = 0 } = req.query;
        const drafts = await PostDrafts.findAll({
            where: { channel_id, poster_id },
            order: [['updated_at','DESC']],
            limit: parseInt(limit,  10),
            offset: parseInt(offset, 10)
        });
        return res.status(200).json({ drafts });
    } catch (error) {
        console.error(new Date().toISOString(), '/get_post_drafts error:', error);   
        return res.status(500).json({ success: false, error: 'Failed to load drafts' });
    }
});

router.delete('/remove_draft', standardLimiter, authenticateCheck, async (req, res) => {
    let transaction;
	try {
        transaction = await sequelize.transaction();
		const { draft, isPosting } = req.body;
		const foundDraft = await PostDrafts.findByPk(draft.draft_id);
		if (foundDraft) {
			await DeleteMedia(foundDraft.content);
			await PostDrafts.destroy({ where: { draft_id: draft.draft_id } });
		}
        await transaction.commit();
		return res.status(200).json({ success: true });
	} catch (error) {
        if (transaction) await transaction.rollback();
		console.error(new Date().toISOString(), '/remove_draft error:', error);
		return res.status(500).json({ success: false });
	}
});

router.delete('/remove_post', standardLimiter, authenticateCheck, async (req, res) => {
	let transaction;
	try {
		transaction = await sequelize.transaction();
		const { post } = req.body;
		const foundPost = await Posts.findByPk(post.post_id);
		if (foundPost) {
			// Permission check: must be post author or site mod/admin
			const isOwnPost = req.session.feed_id === foundPost.poster_id;
			const siteRole = await getSiteRole(req.session.user_id);
			if (!isOwnPost && !isSiteMod(siteRole)) {
				await transaction.rollback();
				return res.status(403).json({ success: false, message: 'Not authorized to remove this post' });
			}
			await DeleteMedia(foundPost.content);
			await deleteLessonAudio(foundPost.lesson_content);
			if (post.parent_id) {
				const parentPost = await Posts.findByPk(post.parent_id);
				if (parentPost) {
					parentPost.replies -= 1;
					await parentPost.save();
				}
			}
			await PostVotes.destroy({ where: { post_id: post.post_id }, transaction });
			await SavedPosts.destroy({ where: { post_id: post.post_id }, transaction });
			await ViewedPosts.destroy({ where: { post_id: post.post_id }, transaction });
			await CourseProgress.destroy({ where: { post_id: post.post_id }, transaction });
			await LessonConcepts.destroy({ where: { post_id: post.post_id }, transaction });
			await LessonSections.destroy({ where: { post_id: post.post_id }, transaction });
			await LessonScores.destroy({ where: { post_id: post.post_id }, transaction });
			await LessonConversations.destroy({ where: { post_id: post.post_id }, transaction });
			await Posts.destroy({ where: { post_id: post.post_id }, transaction });
			await Feeds.decrement('post_count', { by: 1, where: { feed_id: foundPost.feed_id }, transaction });
			await FeedChannels.decrement('post_count', { by: 1, where: { channel_id: foundPost.channel_id }, transaction });
			//Also decrement post count for the user's personal feed
			if (foundPost.poster_id && foundPost.poster_id !== foundPost.feed_id) {
				await Feeds.decrement('post_count', { by: 1, where: { feed_id: foundPost.poster_id }, transaction });
			}
			// If this post was linked to a knowledge graph node, unlink it
			await KnowledgeNodes.update(
				{ post_id: null, is_generating: false },
				{ where: { post_id: post.post_id }, transaction }
			);
		}
		await transaction.commit();
		return res.status(200).json({ success: true });
	} catch (error) {
		if (transaction) await transaction.rollback();
		console.error(new Date().toISOString(), '/remove_post, error:', error);
		return res.status(500).json({ success: false });
	}
});

router.post('/increment_views', higherLimiter, authenticateCheck, async (req, res) => {
    try {
        const { postId } = req.body;
		const existingView = await ViewedPosts.findOne({
			where: { post_id: postId, viewer_id: req.session.viewer_id }
		});
		if (existingView && existingView.views >= 100) { //Cap at 100 views per user
			return res.status(200).json({ success: true });
		}
        const post = await Posts.findByPk(postId);
		post.views += 1;
        await post.save();
		const newHotness = computeHotness({
			upvotes: post.upvotes || 0,
			downvotes: post.downvotes || 0,
			createdAt: post.created_at,
			referenceTime: Math.floor(Date.now() / 1000),
			boost: post.boost_amount
		});
		await Posts.update({ rank_hotness: newHotness, rank_updated_at: new Date() }, { where: { post_id: postId } });
		if (existingView) {
			existingView.views += 1;
			await existingView.save();
		} else {
			await ViewedPosts.create({
				post_id: postId,
				viewer_id: req.session.viewer_id,	
				views: 1
			});
		}
        res.status(200).json({ success: true });
    } catch (error) {
		console.error(new Date().toISOString(), '/increment_views error:', error);
        res.status(500).json({ success: false, message: 'Error incrementing views.' });   
    }
});

router.get('/post_replies/:postId', standardLimiter, async (req, res) => {
    try {
        const { postId } = req.params;
        const viewerId = req?.session?.viewer_id || null;
        const parentPost = await Posts.findOne({ where: { post_id: postId } });
        if (!parentPost) return res.status(404).json({ success: false, message: 'Parent post not found.' });
        const includeOptions = [
            { model: Feeds, as: 'poster' },
            { model: PostVotes, as: 'votes', required: false },
            {
                model: FeedChannels,
                as: 'parentChannel',
                attributes: ['channel_name', 'channel_id'],
                required: false,
                include: [{ model: Feeds }]
            },
            {
                as: 'quotedPost',
                model: Posts,
                required: false,
                include: [
                    {
                        as: 'poster',
                        model: Feeds,
                        attributes: ['feed_id', 'feed_name', 'feed_photo']
                    },
                    {
                        as: 'parentChannel',
                        model: FeedChannels,
                        attributes: ['channel_id', 'channel_name'],
                        include: [{
                            model: Feeds,
                            attributes: ['feed_id', 'feed_name', 'is_group']
                        }]
                    }
                ]
            },
        ];
        const replies = await Posts.findAll({
            where: {
                parent_id: postId,
                feed_id: parentPost.feed_id,
                channel_id: parentPost.channel_id
            },
            include: includeOptions,
            order: [['created_at', 'DESC']]
        });
        const viewerVotes = viewerId
            ? await PostVotes.findAll({
                attributes: ['post_id', 'upvotes', 'downvotes'],
                where: { post_id: { [Op.in]: replies.map(r => r.post_id) }, voter_id: viewerId },
                raw: true
            })
            : [];
        const voteMap = new Map(viewerVotes.map(v => [
            v.post_id, { has_upvoted: v.upvotes > 0, has_downvoted: v.downvotes > 0 }
        ]));
        const formattedReplies = replies.map(reply => {
            const votes = reply.votes?.dataValues || { upvotes: 0, downvotes: 0 };
            const viewerVote = voteMap.get(reply.post_id) || { has_upvoted: false, has_downvoted: false };
            return {
                ...reply.dataValues,
				upvotes: reply.dataValues.upvotes || 0,
				downvotes: reply.dataValues.downvotes || 0,
                ...viewerVote,
                has_viewed: false,
            };
        });
        return res.status(200).json(formattedReplies);
    } catch (error) {
        console.error(new Date().toISOString(), '/post_replies error:', error);
        return res.status(500).json({ success: false });
    }
});

router.post('/toggle_repost', higherLimiter, authenticateCheck, async (req, res) => {
	const transaction = await sequelize.transaction();
	try {
		const { postId, feedId } = req.body;
		//Check if repost exists
		const existingRepost = await Reposts.findOne({
			where: { post_id: postId, reposter_id: feedId },
			transaction
		});
		if (existingRepost) {
			//Remove repost (toggle off)
			await existingRepost.destroy({ transaction });
			await Posts.decrement('repost_count', {
				where: { post_id: postId },
				transaction
			});
			await transaction.commit();
			//Fetch updated count
			const updatedPost = await Posts.findByPk(postId);
			return res.status(200).json({
				success: true,
				reposted: false,
				repost_count: updatedPost?.repost_count || 0
			});
		} else {
			await Reposts.create({
				repost_id: v4(),
				post_id: postId,
				reposter_id: feedId,
			}, { transaction });
			await Posts.increment('repost_count', {
				where: { post_id: postId },
				transaction
			});
			await transaction.commit();
			//Fetch updated count
			const updatedPost = await Posts.findByPk(postId);
			return res.status(200).json({
				success: true,
				reposted: true,
				repost_count: updatedPost?.repost_count || 0
			});
		}
	} catch (error) {
		await transaction.rollback();
		console.error(new Date().toISOString(), 'Error toggling repost:', error);
		return res.status(500).json({
			success: false,
			message: 'Error toggling repost'
		});
	}
});

// ============================================================
// POST /move_lesson — Move a lesson to a different subject/topic (admin/mod only)
// ============================================================
router.post('/move_lesson', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, message: 'Not authenticated' });

        const siteRole = await getSiteRole(userId);
        if (!isSiteMod(siteRole)) return res.status(403).json({ success: false, message: 'Permission denied' });

        const { postId, targetFeedId, targetChannelId } = req.body;
        if (!postId) return res.status(400).json({ success: false, message: 'postId is required' });
        if (!targetFeedId && !targetChannelId) return res.status(400).json({ success: false, message: 'targetFeedId or targetChannelId is required' });

        const post = await Posts.findByPk(postId);
        if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
        if (!post.is_lesson) return res.status(400).json({ success: false, message: 'Post is not a lesson' });

        const oldFeedId = post.feed_id;
        const oldChannelId = post.channel_id;

        // Validate target feed exists and is a subject
        let newFeedId = oldFeedId;
        if (targetFeedId) {
            const targetFeed = await Feeds.findByPk(targetFeedId);
            if (!targetFeed) return res.status(404).json({ success: false, message: 'Target subject not found' });
            if (!targetFeed.is_group) return res.status(400).json({ success: false, message: 'Target must be a subject' });
            newFeedId = targetFeedId;
        }

        // Validate target channel exists and belongs to the target feed
        let newChannelId = oldChannelId;
        if (targetChannelId) {
            const targetChannel = await FeedChannels.findByPk(targetChannelId);
            if (!targetChannel) return res.status(404).json({ success: false, message: 'Target topic not found' });
            if (targetChannel.feed_id !== newFeedId) return res.status(400).json({ success: false, message: 'Target topic does not belong to the target subject' });
            newChannelId = targetChannelId;
        } else if (targetFeedId && targetFeedId !== oldFeedId) {
            // Moving to a new subject without specifying a topic — use Main channel
            const mainChannel = await FeedChannels.findOne({ where: { feed_id: newFeedId, channel_name: 'Main' } });
            if (mainChannel) newChannelId = mainChannel.channel_id;
        }

        if (newFeedId === oldFeedId && newChannelId === oldChannelId) {
            return res.json({ success: true, message: 'Lesson is already in the target location' });
        }

        // Update the post
        await post.update({ feed_id: newFeedId, channel_id: newChannelId });

        // Update related lesson sections
        await LessonSections.update(
            { channel_id: newChannelId },
            { where: { post_id: postId } }
        );

        // Update knowledge node — move to the target subject's graph if subject changed
        if (newFeedId !== oldFeedId) {
            const oldNode = await KnowledgeNodes.findOne({ where: { post_id: postId } });
            if (oldNode) {
                // Find or note the target graph
                const targetGraph = await KnowledgeGraphs.findOne({ where: { feed_id: newFeedId } });
                if (targetGraph) {
                    // Move node to the new graph, clear prerequisites since they may not apply
                    await oldNode.update({
                        graph_id: targetGraph.graph_id,
                        prerequisites: [],
                        topic_id: newChannelId
                    });
                } else {
                    // No graph for target subject — just update topic_id
                    await oldNode.update({ topic_id: newChannelId });
                }
            }
        } else if (newChannelId !== oldChannelId) {
            // Same subject, different topic — update node topic_id
            await KnowledgeNodes.update(
                { topic_id: newChannelId },
                { where: { post_id: postId } }
            );
        }

        // Update any widgets sourced from this lesson
        await FeedWidgets.update(
            { feed_id: newFeedId, channel_id: newChannelId },
            { where: { source_post_id: postId } }
        );

        // Adjust post_count on old and new feeds/channels
        if (newFeedId !== oldFeedId) {
            await Feeds.decrement('post_count', { by: 1, where: { feed_id: oldFeedId } });
            await Feeds.increment('post_count', { by: 1, where: { feed_id: newFeedId } });
        }
        if (newChannelId !== oldChannelId) {
            await FeedChannels.decrement('post_count', { by: 1, where: { channel_id: oldChannelId } });
            await FeedChannels.increment('post_count', { by: 1, where: { channel_id: newChannelId } });
        }

        res.json({
            success: true,
            message: 'Lesson moved',
            from: { feed_id: oldFeedId, channel_id: oldChannelId },
            to: { feed_id: newFeedId, channel_id: newChannelId }
        });
    } catch (error) {
        console.error('/move_lesson error:', error);
        res.status(500).json({ success: false, message: 'Error moving lesson' });
    }
});

export default router;