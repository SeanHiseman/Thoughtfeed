import { Op } from 'sequelize';
import { Posts, PostVotes, Reposts, SavedPosts } from '../models/relationships.js';

const EXCLUDED_ATTRS = ['rank_hotness', 'rank_updated_at', 'language', 'boost_amount'];

export async function enrichPosts(posts, viewerId, includeOptions = [], options = {}) {
    if (!posts.length) return [];
    const { includeVotes = true } = options;

    const nativeIds = posts.map(p => (p.dataValues || p).post_id);

    const [userVotes, savedRows, repostRows] = viewerId && nativeIds.length
        ? await Promise.all([
            includeVotes
                ? PostVotes.findAll({
                    attributes: ['post_id', 'upvotes', 'downvotes'],
                    where: { post_id: { [Op.in]: nativeIds }, voter_id: viewerId },
                    raw: true
                })
                : [],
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

    const postsWithParents = await attachParentPosts(posts, includeOptions, voteMap, savedSet, repostSet);

    return postsWithParents.map(p => {
        const obj = p.dataValues ? { ...p.dataValues } : { ...p };
        const votes = voteMap.get(obj.post_id) || { has_upvoted: false, has_downvoted: false };
        if (obj.quotedPost?.dataValues) obj.quotedPost = { ...obj.quotedPost.dataValues };
        EXCLUDED_ATTRS.forEach(attr => delete obj[attr]);
        return { ...obj, ...votes, is_saved: savedSet.has(obj.post_id), has_reposted: repostSet.has(obj.post_id) };
    });
}

async function attachParentPosts(posts, includeOptions, voteMap, savedSet, repostSet) {
    const withParent = posts.filter(p => (p.dataValues || p).parent_id);
    if (!withParent.length) return posts;

    const parentIds = [...new Set(withParent.map(p => (p.dataValues || p).parent_id))];
    const parentRows = await Posts.findAll({
        where: { post_id: { [Op.in]: parentIds } },
        include: includeOptions,
        raw: false
    });
    const parentMap = new Map(parentRows.map(pp => {
        const d = pp.dataValues || pp;
        return [d.post_id, d];
    }));

    return posts.map(p => {
        const d = p.dataValues || p;
        if (!d.parent_id || !parentMap.has(d.parent_id)) return p;
        const parentData = parentMap.get(d.parent_id);
        const parentVotes = voteMap.get(parentData.post_id) || { has_upvoted: false, has_downvoted: false };
        return {
            ...d,
            parentPost: {
                ...parentData,
                ...parentVotes,
                is_saved: savedSet.has(parentData.post_id),
                has_reposted: repostSet.has(parentData.post_id)
            }
        };
    });
}
