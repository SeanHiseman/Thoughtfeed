import { attachParentPosts } from "./algorithmFunctions/attachParentPosts.js";
import { PostVotes, Reposts, SavedPosts } from "../models/relationships.js";
import { fetchDefaultPosts } from "./fetchHandlers/fetchDefaultPosts.js";
import { fetchDeepFeedPosts } from "./fetchHandlers/fetchDeepFeedPosts.js";
import { fetchExplorePosts } from "./fetchHandlers/fetchExplorePosts.js";
import { fetchSearchPosts } from "./fetchHandlers/fetchSearchPosts.js";
import { Op } from 'sequelize';
import { stripExcludedAttributes } from "./algorithmFunctions/stripExcludedAttributes.js";

async function attachParentAndQuotedData(posts, includeOptions, viewerId, voteMap, savedSet, repostSet) {
	const postsWithParents = await attachParentPosts(posts, includeOptions);
	const parentPostIds = postsWithParents.filter(p => p.parentPost).map(p => p.parentPost.post_id);
	const quotedPostIds = postsWithParents.filter(p => p.quotedPost).map(p => (p.quotedPost.dataValues || p.quotedPost).post_id).filter(Boolean);
	const relatedNativeIds = [...new Set([...parentPostIds, ...quotedPostIds])];
	let relatedVotes = [], relatedSaved = [], relatedReposts = [];
	if (viewerId && relatedNativeIds.length > 0) {
		[relatedVotes, relatedSaved, relatedReposts] = await Promise.all([
			PostVotes.findAll({
				attributes: ['post_id', 'upvotes', 'downvotes'],
				where: { post_id: { [Op.in]: relatedNativeIds }, voter_id: viewerId },
				raw: true
			}),
			SavedPosts.findAll({
				attributes: ['post_id'],
				where: { post_id: { [Op.in]: relatedNativeIds }, saver_id: viewerId },
				raw: true
			}),
			Reposts.findAll({
				attributes: ['post_id'],
				where: { post_id: { [Op.in]: relatedNativeIds }, reposter_id: viewerId },
				raw: true
			})
		]);
	}
	const relatedVoteMap = new Map(relatedVotes.map(v => [v.post_id, { has_upvoted: v.upvotes > 0, has_downvoted: v.downvotes > 0 }]));
	const relatedSavedSet = new Set(relatedSaved.map(s => s.post_id));
	const relatedRepostSet = new Set(relatedReposts.map(r => r.post_id));
	return postsWithParents.map(p => {
		const votes = (voteMap.get(p.post_id) || { has_upvoted: false, has_downvoted: false });
		const parentPost = p.parentPost ? {
			...p.parentPost,
			...(relatedVoteMap.get(p.parentPost.post_id) || { has_upvoted: false, has_downvoted: false }),
			is_saved: relatedSavedSet.has(p.parentPost.post_id),
			has_reposted: relatedRepostSet.has(p.parentPost.post_id)
		} : undefined;
		const rawQuoted = p.quotedPost?.dataValues || p.quotedPost;
		const quotedPost = rawQuoted ? {
			...rawQuoted,
			...(relatedVoteMap.get(rawQuoted.post_id) || { has_upvoted: false, has_downvoted: false }),
			is_saved: relatedSavedSet.has(rawQuoted.post_id),
			has_reposted: relatedRepostSet.has(rawQuoted.post_id)
		} : undefined;
		return {
			...(p.dataValues || p),
			...votes,
			is_saved: savedSet.has(p.post_id),
			has_reposted: repostSet.has(p.post_id),
			...(parentPost ? { parentPost } : {}),
			...(quotedPost ? { quotedPost } : {}),
		};
	});
}

async function ApplyAlgorithm({ locationId, feedId, followedFeedIds, includeOptions, isGroup = true, isMain, limit = 50, offset, viewerId, keyword = '', userId }) {
	try {
		const followedFeedIdsSafe = (typeof followedFeedIds === "string")
			? followedFeedIds.split(",")
			: (Array.isArray(followedFeedIds) ? followedFeedIds : []);

		let posts = [];
		if (locationId === "search" && keyword) {
			posts = await fetchSearchPosts({ keyword, offset, limit, includeOptions });
			if (posts.status) return posts;
		} else if (locationId === "following" || locationId === "lessons") {
			posts = await fetchDeepFeedPosts({ feedIds: followedFeedIdsSafe, offset, limit, includeOptions });
			if (posts.status) return posts;
		} else if (locationId === "explore") {
			posts = await fetchExplorePosts({ offset, limit, includeOptions });
			if (posts.status) return posts;
		} else if (typeof locationId === 'string' && locationId.startsWith('deep_')) {
			posts = await fetchDeepFeedPosts({ locationId, offset, limit, includeOptions });
			if (posts.status) return posts;
		} else {
			posts = await fetchDefaultPosts({ locationId, feedId, isGroup, isMain, offset, limit, includeOptions, viewerId });
			if (posts.status) return posts;
		}

		if (!posts.length) return { posts: [], status: "ok", message: "" };

		const seenIds = new Set();
		posts = posts.filter(p => {
			const id = (p.dataValues || p).post_id;
			if (seenIds.has(id)) return false;
			seenIds.add(id);
			return true;
		});

		const nativeIds = posts.map(p => (p.dataValues || p).post_id);
		const [userVotes, savedRows, repostRows] = viewerId && nativeIds.length
			? await Promise.all([
				PostVotes.findAll({
					attributes: ['post_id', 'upvotes', 'downvotes'],
					where: { post_id: { [Op.in]: nativeIds }, voter_id: viewerId },
					raw: true
				}),
				SavedPosts.findAll({
					attributes: ['post_id'],
					where: { post_id: { [Op.in]: nativeIds }, saver_id: viewerId },
					raw: true
				}),
				Reposts.findAll({
					attributes: ['post_id'],
					where: { post_id: { [Op.in]: nativeIds }, reposter_id: viewerId },
					raw: true
				})
			])
			: [[], [], []];

		const voteMap = new Map(userVotes.map(v => [v.post_id, { has_upvoted: v.upvotes > 0, has_downvoted: v.downvotes > 0 }]));
		const savedSet = new Set(savedRows.map(s => s.post_id));
		const repostSet = new Set(repostRows.map(r => r.post_id));
		const postsWithVotes = await attachParentAndQuotedData(posts, includeOptions, viewerId, voteMap, savedSet, repostSet);
		return { posts: stripExcludedAttributes(postsWithVotes), status: "ok" };
	} catch (error) {
		console.error(new Date().toISOString(), 'Error in ApplyAlgorithm:', error);
		return { posts: [], status: "error", message: "" };
	}
}

export { ApplyAlgorithm };