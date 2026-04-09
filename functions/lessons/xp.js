import { v4 } from 'uuid';
import { Posts, Users, UserSubjectXP, XPEvents } from '../../models/relationships.js';

const calcLevel = (totalXp) => Math.floor(Math.sqrt((totalXp || 0) / 25)) + 1;

const awardXP = async (userId, xpAmount, postId, source) => {
    try {
        const post = postId ? await Posts.findOne({ where: { post_id: postId }, attributes: ['feed_id'] }) : null;
        const feedId = post?.feed_id || null;
        await XPEvents.create({ xp_id: v4(), user_id: userId, feed_id: feedId, post_id: postId || null, source, xp_earned: xpAmount });
        const user = await Users.findOne({ where: { user_id: userId }, attributes: ['total_xp'] });
        const newTotal = (user?.total_xp || 0) + xpAmount;
        await Users.update({ total_xp: newTotal, level: calcLevel(newTotal) }, { where: { user_id: userId } });
        if (feedId) {
            const existing = await UserSubjectXP.findOne({ where: { user_id: userId, feed_id: feedId } });
            if (existing) {
                await existing.update({ xp: existing.xp + xpAmount, updated_at: new Date() });
            } else {
                await UserSubjectXP.create({ id: v4(), user_id: userId, feed_id: feedId, xp: xpAmount });
            }
        }
        return newTotal;
    } catch (err) {
        console.error('[awardXP] failed:', err.message);
    }
};

const convXP = (turns, score = 1.0) => {
    const t = parseInt(turns) || 0;
    const base = t >= 8 ? 15 : t >= 6 ? 12 : t >= 4 ? 8 : 5;
    return Math.max(1, Math.round(base * Math.min(1.0, Math.max(0.0, parseFloat(score) || 0.5))));
};

export { calcLevel, awardXP, convXP };
