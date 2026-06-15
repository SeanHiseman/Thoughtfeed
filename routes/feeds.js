import { enrichPosts } from '../functions/enrichPosts.js';
import { attachLessonNavigation } from '../functions/lessons/nodeHelpers.js';
import randomFeedColor from '../functions/randomFeedColor.js';
import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { callGrok } from './lessons.js';
import { extractImageContent, extractPdfContent, extractPdfText } from '../functions/lessons/pdfExtractor.js';
import { logTokenCost } from '../functions/lessons/api.js';
import { createGraphForFeed, generateGraphLessons } from './knowledgeGraph.js';
import { generateLessonFromNode } from '../functions/lessons/lessonGenerator.js';
import { getNodeTargetConcepts } from '../functions/lessons/lessonContext.js';
import ConnectCheck from '../functions/checks/connectCheck.js';
import { Concepts, ConnectRequests, CourseProgress, DeepFeeds, DeepFeedContent, DeepFeedFollowers, Feeds, FeedChannels, FeedChannelMessages, FeedChannelViews, Followers, FollowRequests, KnowledgeGraphs, KnowledgeNodes, LessonConcepts, LessonConversations, LessonScores, LessonSections, Posts, PostVotes, Reposts, SavedPosts, SavedPostChannels, UserNodeProgress, UserSubjectXP, Users, XPEvents } from '../models/relationships.js';
import DeleteMedia from '../functions/media_handling/deleteMedia.js';
import { DeleteFromS3, UploadToS3 } from '../functions/media_handling/s3Handling.js';
import dotenv from 'dotenv';
import FollowerCheck from '../functions/checks/followerCheck.js';
import { getSiteRole, isSiteAdmin, isSiteMod } from '../functions/checks/permissionCheck.js';
import { fileURLToPath } from 'url';
import { GenerateFileName } from '../functions/media_handling/generateFileName.js';
import imageUpload from '../functions/media_handling/imageUpload.js';
import fs from 'fs';
import multer from 'multer';
import { Op, literal } from 'sequelize';
import OpenAI from 'openai';
import path from 'path';
import { Router } from 'express';
import sequelize from '../databaseSetup.js';
import { standardLimiter, higherLimiter } from '../functions/checks/limiters.js';
import { v4 } from 'uuid';
import { ValidateTextInput } from '../functions/validateTextInput.js'

dotenv.config();
const router = Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mediaDir = path.join(__dirname, '..', '/media', 'feed_images');
const feedProfileUpload = imageUpload('/media/feed_images', 'new_feed_photo');
// Accepts both the profile photo and an optional PDF/image attachment for subject creation
const createFeedUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 100 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.fieldname === 'new_feed_photo') cb(null, file.mimetype.startsWith('image/'));
        else if (file.fieldname === 'attachment') cb(null, file.mimetype === 'application/pdf' || file.mimetype.startsWith('image/'));
        else cb(null, false);
    },
}).fields([
    { name: 'new_feed_photo', maxCount: 1 },
    { name: 'attachment', maxCount: 1 },
]);

const defaultImages = [process.env.DEFAULT_USER_IMAGE, process.env.DEFAULT_GROUP_IMAGE];
const feedExcludeAttributes = ['category', 'follow_requests', 'connect_requests', 'connections'];

const calculateFileSize = (file) => {
    return file.size / (1024 * 1024);
};

const grok = new OpenAI({
    apiKey: process.env.XAI_API_KEY,
    baseURL: 'https://api.x.ai/v1'
});

const checkProfileStorageLimit = async (req, res, next) => {
    try {
        const user = await Users.findByPk(req.session.user_id);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }
        const maxStorage = user.has_membership ? 25 * 1024 : 100; //30GB for members, 300MB for non-members
        if (user.storage_count >= maxStorage) {
            return res.status(413).json({ success: false, message: `Weekly limit of ${maxStorage}MB exceeded` });
        }
        req.currentUser = user;
        next();
    } catch (error) {
        console.error(new Date().toISOString(), 'checkProfileStorageLimit error:', error);
        return res.status(500).json({ success: false, message: 'Error checking storage limit' });
    }
};

router.post('/accept_follow_request', higherLimiter, authenticateCheck, async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const { request } = req.body;
        const follow_request = await FollowRequests.findByPk(request.request_id, { transaction });
        await Followers.create({
            follow_id: v4(),
            follower_id: follow_request.sender_id,
            feed_id: follow_request.receiver_id
        }, { transaction });
        await Feeds.increment('follower_count', { where: { feed_id: follow_request.receiver_id }, transaction });
		await Feeds.decrement('follow_requests', { where: { feed_id: follow_request.receiver_id }, transaction });
        await follow_request.destroy({ transaction });
        await transaction.commit();
        res.status(200).json({ success: true });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error(new Date().toISOString(), '/accept_follow_request error:', error);
        res.status(500).json({ success: false, message: 'Error accepting request' });
    }
});

router.post('/add_feed_channel', standardLimiter, authenticateCheck, async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        let { channelName, feedId, isChat, isPosts, isSaved } = req.body;
        const nameCheck = ValidateTextInput(channelName, 1, 30);
        if (!nameCheck.valid) {
            return res.status(400).json({ message: nameCheck.error });
        }
        //If channel types are not specified
        if (isPosts === false && isChat === false) {
            isPosts = true;
            isChat = true;
        };
        if (isSaved) {
            const saverId = req.session.viewer_id;
            const maxOrderResult = await SavedPostChannels.findOne({
                attributes: [[sequelize.fn('COALESCE', sequelize.fn('MAX', sequelize.col('display_order')), -1), 'maxOrder']],
                where: { saver_id: saverId },
                transaction,
                raw: true
            });
            const nextDisplayOrder = (maxOrderResult ? maxOrderResult.maxOrder : -1) + 1;
            const newChannelData = { 
                channel_id: v4(),
                channel_name: channelName,
                saver_id: saverId,
                display_order: nextDisplayOrder
            };
            const newChannel = await SavedPostChannels.create(newChannelData, { transaction });
            await transaction.commit();
            return res.status(201).json({ success: true, newChannel });
        }
        const maxOrderResult = await FeedChannels.findOne({
            attributes: [[sequelize.fn('COALESCE', sequelize.fn('MAX', sequelize.col('display_order')), -1), 'maxOrder']],
            where: { feed_id: feedId },
            transaction,
            raw: true
        });
        const nextDisplayOrder = (maxOrderResult ? maxOrderResult.maxOrder : -1) + 1;
        const newChannelData = { 
            channel_id: v4(),
            channel_name: channelName,
            feed_id: feedId,
            is_posts: isPosts,
            is_chat: isChat,
            display_order: nextDisplayOrder
        };
        const newChannel = await FeedChannels.create(newChannelData, { transaction });
        await transaction.commit();
        res.status(201).json({ success: true, newChannel });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error(new Date().toISOString(), '/add_feed_channel error:', error);
        res.status(500).json({ success: false, message: 'Error adding channel' });
    }
});

router.post('/add_to_deep_feed', higherLimiter, async (req, res) => {
    try {
        const { deepFeedId, feedId } = req.body;
        if (!feedId) {
            return res.status(400).json({ success: false, message: 'Id missing' });
        }
        // Enforce type compatibility
        const [deepFeed, feed] = await Promise.all([
            DeepFeeds.findByPk(deepFeedId, { attributes: ['feed_type'], raw: true }),
            Feeds.findByPk(feedId, { attributes: ['is_group'], raw: true })
        ]);
        if (deepFeed && feed) {
            const expectedGroup = deepFeed.feed_type === 'subjects';
            if (!!feed.is_group !== expectedGroup) {
                return res.status(400).json({ success: false, message: 'Cannot mix subjects and users in the same combined feed' });
            }
        }
        const maxOrder = await DeepFeedContent.max('display_order', { where: { deep_feed_id: deepFeedId } }) || 0;
        const content = await DeepFeedContent.create({
            content_id: v4(),
            deep_feed_id: deepFeedId,
            feed_id: feedId,
            display_order: maxOrder + 1
        });
        res.status(201).json({ success: true, content });
    } catch (error) {
        console.error(new Date().toISOString(), '/add_to_deep_feed error:', error);
        res.status(500).json({ success: false, message: 'Error adding to feed' });
    }
});

router.post('/change_channel_name', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { channelId, newChannelName } = req.body;
        const nameCheck = ValidateTextInput(newChannelName, 1, 30);
        if (!nameCheck.valid) {
            return res.status(400).json({ message: nameCheck.error });
        }
        if (newChannelName === 'Main') {
            res.status(401).json({ success: false, message: "Channel can't be called main" })
        } else { 
            await FeedChannels.update(
                { channel_name: newChannelName },
                { where: { channel_id: channelId } }
            );
            res.status(200).json({ success: true });
        }
    } catch (error) {
        console.error(new Date().toISOString(), '/change_channel_name error:', error);
        res.status(500).json({ success: false, message: 'Error changing name' });
    }
});

router.post('/change_deep_feed_name', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { deepFeedId, newName } = req.body;
        const nameCheck = ValidateTextInput(newName, 1, 30);
        if (!nameCheck.valid) {
            return res.status(400).json({ message: nameCheck.error });
        }
        if (newName === 'Following') {
            res.status(401).json({ success: false, message: "Can't be called Following" })
        } else { 
            await DeepFeeds.update(
                { name: newName },
                { where: { deep_feed_id: deepFeedId } }
            );
            res.status(200).json({ success: true });
        }
    } catch (error) {
        console.error(new Date().toISOString(), '/change_deep_feed_name error:', error);
        res.status(500).json({ success: false, message: 'Error changing name' });
    }
});

// Update combined subject metadata (name, description, is_public)
router.put('/deep_feed/:deepFeedId', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { deepFeedId } = req.params;
        const { name, description, is_public } = req.body;
        const viewerId = req.session?.viewer_id;
        const deepFeed = await DeepFeeds.findByPk(deepFeedId, { attributes: ['owner_id'], raw: true });
        if (!deepFeed) return res.status(404).json({ success: false, message: 'Not found' });
        if (deepFeed.owner_id !== viewerId) return res.status(403).json({ success: false, message: 'Not authorised' });
        const updates = {};
        if (name !== undefined) {
            const nameCheck = ValidateTextInput(name, 1, 30);
            if (!nameCheck.valid) return res.status(400).json({ message: nameCheck.error });
            updates.name = name;
        }
        if (description !== undefined) updates.description = description?.slice(0, 500) || null;
        if (is_public !== undefined) updates.is_public = !!is_public;
        await DeepFeeds.update(updates, { where: { deep_feed_id: deepFeedId } });
        res.json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), 'PUT /deep_feed/:deepFeedId error:', error);
        res.status(500).json({ success: false, message: 'Error updating' });
    }
});

// Follow a public combined subject path
router.post('/deep_feed/:deepFeedId/follow', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { deepFeedId } = req.params;
        const userId = req.session?.user_id;
        const deepFeed = await DeepFeeds.findByPk(deepFeedId, { raw: true });
        if (!deepFeed?.is_public) return res.status(403).json({ success: false, message: 'This combined subject is not public' });
        const viewerFeed = await Feeds.findOne({ where: { feed_owner: userId }, attributes: ['feed_id'], raw: true });
        if (!viewerFeed) return res.status(404).json({ success: false, message: 'Feed not found' });
        if (deepFeed.owner_id === viewerFeed.feed_id) return res.status(400).json({ success: false, message: 'Cannot follow your own combined subject' });
        const [, created] = await DeepFeedFollowers.findOrCreate({ where: { follower_id: viewerFeed.feed_id, deep_feed_id: deepFeedId } });
        if (created) await DeepFeeds.increment('follower_count', { where: { deep_feed_id: deepFeedId } });
        // Also follow all contained subject feeds
        const contents = await DeepFeedContent.findAll({
            where: { deep_feed_id: deepFeedId },
            include: [{ model: Feeds, as: 'feed' }],
            order: [['display_order', 'ASC']],
            raw: false
        });
        const newlyFollowed = [];
        await Promise.all(contents.map(async (c) => {
            const subjectFeedId = c.feed_id;
            if (!subjectFeedId) return;
            const [, wasCreated] = await Followers.findOrCreate({
                where: { follower_id: viewerFeed.feed_id, feed_id: subjectFeedId },
                defaults: { follow_id: v4(), follower_id: viewerFeed.feed_id, feed_id: subjectFeedId }
            });
            if (wasCreated) {
                await Feeds.increment('follower_count', { where: { feed_id: subjectFeedId } });
                const subjectFeed = await Feeds.findByPk(subjectFeedId, { raw: true });
                if (subjectFeed) newlyFollowed.push(subjectFeed);
            }
        }));
        const updatedDeepFeed = await DeepFeeds.findByPk(deepFeedId, { raw: true });
        const contentsJson = contents.map(c => c.toJSON());
        res.json({ success: true, deepFeed: updatedDeepFeed, contents: contentsJson, newlyFollowedFeeds: newlyFollowed });
    } catch (error) {
        console.error(new Date().toISOString(), 'POST /deep_feed/:deepFeedId/follow error:', error);
        res.status(500).json({ success: false, message: 'Error following' });
    }
});

// Unfollow a combined subject path
router.delete('/deep_feed/:deepFeedId/follow', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { deepFeedId } = req.params;
        const userId = req.session?.user_id;
        const viewerFeed = await Feeds.findOne({ where: { feed_owner: userId }, attributes: ['feed_id'], raw: true });
        if (!viewerFeed) return res.status(404).json({ success: false, message: 'Feed not found' });
        const deleted = await DeepFeedFollowers.destroy({ where: { follower_id: viewerFeed.feed_id, deep_feed_id: deepFeedId } });
        if (deleted) await DeepFeeds.decrement('follower_count', { where: { deep_feed_id: deepFeedId } });
        res.json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), 'DELETE /deep_feed/:deepFeedId/follow error:', error);
        res.status(500).json({ success: false, message: 'Error unfollowing' });
    }
});

// List public combined subject paths
router.get('/my_deep_feeds', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const viewerId = req.session?.viewer_id;
        if (!viewerId) return res.status(401).json({ success: false, message: 'Not authorised' });
        const followedRows = await DeepFeedFollowers.findAll({ where: { follower_id: viewerId }, attributes: ['deep_feed_id'], raw: true });
        const followedIds = followedRows.map(r => r.deep_feed_id);
        const deepFeeds = followedIds.length
            ? await DeepFeeds.findAll({ where: { deep_feed_id: followedIds, parent_id: null }, order: [['name', 'ASC']], raw: true })
            : [];
        const contentsMap = {};
        await Promise.all(deepFeeds.map(async (df) => {
            const contents = await DeepFeedContent.findAll({
                where: { deep_feed_id: df.deep_feed_id },
                include: [{ model: Feeds, as: 'feed' }],
                order: [['display_order', 'ASC']],
                raw: false
            });
            contentsMap[df.deep_feed_id] = contents.map(c => (c.toJSON ? c.toJSON() : c));
        }));
        res.json({ success: true, deepFeeds, contentsMap });
    } catch (error) {
        console.error(new Date().toISOString(), 'GET /my_deep_feeds error:', error);
        res.status(500).json({ success: false, message: 'Error fetching combined feeds' });
    }
});

router.get('/combined_subjects', standardLimiter, async (req, res) => {
    try {
        const userId = req.session?.user_id;
        const { search, limit: reqLimit, offset: reqOffset } = req.query;
        const limit = parseInt(reqLimit, 10) || 20;
        const offset = parseInt(reqOffset, 10) || 0;
        const where = { is_public: true, feed_type: 'subjects' };
        if (search) where.name = { [Op.like]: `%${search}%` };
        const rows = await DeepFeeds.findAll({ where, order: [['follower_count', 'DESC']], limit, offset, raw: true });
        let viewerFeedId = null;
        if (userId) {
            const vf = await Feeds.findOne({ where: { feed_owner: userId }, attributes: ['feed_id'], raw: true });
            viewerFeedId = vf?.feed_id || null;
        }
        const result = await Promise.all(rows.map(async df => {
            const isFollowing = viewerFeedId
                ? !!(await DeepFeedFollowers.findOne({ where: { deep_feed_id: df.deep_feed_id, follower_id: viewerFeedId } }))
                : false;
            const contentCount = await DeepFeedContent.count({ where: { deep_feed_id: df.deep_feed_id } });
            return { ...df, is_following: isFollowing, subject_count: contentCount };
        }));
        res.json({ success: true, combined_subjects: result });
    } catch (error) {
        console.error(new Date().toISOString(), 'GET /combined_subjects error:', error);
        res.status(500).json({ success: false, message: 'Error fetching combined subjects' });
    }
});

router.post('/change_description', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { description, feedId } = req.body;
        const descriptionCheck = ValidateTextInput(description, 0, 200, false);
        if (!descriptionCheck.valid) {
            return res.status(400).json({ message: descriptionCheck.error });
        }
        const feed = await Feeds.findOne({ where: { feed_id: feedId } });
        if (!feed) return res.status(404).json({ success: false, message: 'Feed not found' });
        const siteRole = await getSiteRole(req.session.user_id);
        if (req.session.user_id !== feed.feed_owner && !(isSiteAdmin(siteRole) && feed.is_group)) {
            return res.status(403).json({ success: false, message: 'Not authorized' });
        }
        feed.description = description;
        await feed.save();
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/change_description error:', error);
        res.status(500).json({ success: false, message: 'Error changing description' });
    }
});

router.post('/change_feed_name', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { feed_id, newName } = req.body;
        const feed = await Feeds.findOne({ where: { feed_id } });
        if (!feed) return res.status(404).json({ success: false, message: 'Feed not found' });
        const maxNameLen = feed.is_group ? 60 : 32;
        const nameCheck = ValidateTextInput(newName, 2, maxNameLen);
        if (!nameCheck.valid) {
            return res.status(400).json({ message: nameCheck.error });
        }
        const siteRole = await getSiteRole(req.session.user_id);
        if (req.session.user_id !== feed.feed_owner && !(isSiteAdmin(siteRole) && feed.is_group)) {
            return res.status(403).json({ success: false, message: 'Not authorized' });
        }
        if (feed.feed_name === newName) {
            return res.status(200).json({ success: true, message: 'Name is unchanged' });
        }
        const existingFeed = await Feeds.findOne({
            where: {
                feed_id: { [Op.ne]: feed_id },
                feed_name: { [Op.like]: newName }
            }
        });
        if (existingFeed) {
            return res.status(409).json({ success: false, message: 'Name already in use' });
        }
        feed.feed_name = newName;
        await feed.save();
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/change_feed_name error:', error);
        res.status(500).json({ success: false, message: 'Error changing name' });
    }
});

router.post('/create_feed', standardLimiter, authenticateCheck, checkProfileStorageLimit, async (req, res) => {
    createFeedUpload(req, res, async function (error) {
        if (error instanceof multer.MulterError) {
            if (error.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ success: false, message: 'File cannot be more than 100MB' });
            }
            console.error(new Date().toISOString(), '/create_feed multer error:', error.code, error.message);
            return res.status(500).json({ success: false, message: 'Upload error occurred' });
        } else if (error) {
            console.error(new Date().toISOString(), 'file upload failed in /create_feed:', error);
            return res.status(500).json({ success: false, message: 'Upload failed' });
        }
        try {
            const photoFile = req.files?.['new_feed_photo']?.[0] || null;
            const attachmentFile = req.files?.['attachment']?.[0] || null;
            const { feed_id: clientFeedId, feedName, type, isGroup, feedOwner, viewerFeedId, description, difficulty: rawDifficulty, topics: topicsJson, autoGenerateTopics } = req.body;
            const difficulty = ['simple', 'intermediate', 'advanced'].includes(rawDifficulty) ? rawDifficulty : 'intermediate';
            console.log(`[create_feed] START "${feedName}" isGroup=${isGroup} autoTopics=${autoGenerateTopics} attachment=${attachmentFile?.originalname || 'none'}`);
            const nameCheck = ValidateTextInput(feedName, 3, 32);
            if (!nameCheck.valid) {
                return res.status(400).json({ success: false, message: nameCheck.error });
            }
            const existingFeed = await Feeds.findOne({ where: { feed_name: feedName } });
            if (existingFeed) {
                return res.status(400).json({ success: false, message: 'Name taken' });
            }
            // Extract attachment content — quick text for naming/topics/graph, full Haiku for lessons
            const log = (msg) => console.log(`[create_feed] ${msg}`);
            let attachmentContent = '';       // quick text, used for topic/graph generation
            let lessonAttachmentContent = ''; // rich Haiku content, used for lesson generation
            let richContentPromise = Promise.resolve({ content: '' });
            if (attachmentFile) {
                if (attachmentFile.mimetype === 'application/pdf') {
                    // Fire Haiku extraction immediately in background
                    richContentPromise = extractPdfContent(attachmentFile.buffer, null, log);
                    // Quick text extraction proceeds without waiting for Haiku
                    attachmentContent = await extractPdfText(attachmentFile.buffer, log);
                } else if (attachmentFile.mimetype.startsWith('image/')) {
                    // Images: single Haiku call serves both purposes
                    const { content } = await extractImageContent(attachmentFile.buffer, attachmentFile.mimetype, null, log);
                    attachmentContent = content;
                    lessonAttachmentContent = content;
                    richContentPromise = null;
                }
            }
            let feed_photo = randomFeedColor();
            if (photoFile) {
                const fileSize = calculateFileSize(photoFile);
                const user = req.currentUser;
                const maxStorage = user.has_membership ? 30 * 1024 : 300;
                if (user.storage_count + fileSize > maxStorage) {
                    return res.status(413).json({ success: false, message: `Weekly limit of ${maxStorage}MB exceeded` });
                }
                if (process.env.NODE_ENV === 'production') {
                    const fileName = GenerateFileName(photoFile, 'feed-image');
                    const s3Key = `feed-images/${fileName}`;
                    await UploadToS3(s3Key, photoFile.buffer, photoFile.mimetype);
                    feed_photo = `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
                } else {
                    const fileName = GenerateFileName(photoFile, 'feed-image');
                    const localPath = path.join(mediaDir, fileName);
                    fs.writeFileSync(localPath, photoFile.buffer);
                    feed_photo = '/' + path.join('media', 'feed_images', fileName).replace(/\\/g, '/');
                }
                user.storage_count += fileSize;
                await user.save();
            }
            const feed = await Feeds.create({
                feed_id: clientFeedId || v4(),
                feed_name: feedName,
                feed_photo,
                follower_count: 1,
                type: type,
                is_group: isGroup,
                feed_owner: (isGroup === 'true' || isGroup === true) && type !== 'private' ? process.env.ADMIN_ID : feedOwner,
                description: description || null,
                category: null
            });
            // Classify category in background
            if (isGroup === 'true' || isGroup === true) {
                (async () => {
                    try {
                        const { parsed, completion } = await callGrok({
                            client: grok,
                            systemPrompt: 'Given a subject name and optional description, choose the single best matching category from this exact list: arts, business, geography, health, humanities, language, law, social_sciences, stem, technology. Return JSON: {"category": "chosen_value"}.',
                            userPrompt: description ? `"${feedName}" — ${description}` : `"${feedName}"`,
                            imageAttachment: null,
                            maxTokensOverride: 64
                        });
                        logTokenCost('category classifier', completion.usage);
                        const VALID = new Set(['arts', 'business', 'geography', 'health', 'humanities', 'language', 'law', 'social_sciences', 'stem', 'technology']);
                        const cat = String(parsed?.category || '').toLowerCase().trim();
                        if (VALID.has(cat)) {
                            await Feeds.update({ category: cat }, { where: { feed_id: feed.feed_id } });
                        }
                    } catch (err) {
                        console.error('[create_feed] Category classification failed:', err.message);
                    }
                })();
            }
            await FeedChannels.create({
                channel_id: v4(),
                channel_name: 'Main',
                feed_id: feed.feed_id,
                is_posts: true,
                is_chat: isGroup ? true : false,
            });
            await Followers.create({
                follow_id: v4(),
                follower_id: viewerFeedId,
                feed_id: feed.feed_id,
            });
            const isGroupFeed = isGroup === 'true' || isGroup === true;
            // For group feeds, respond immediately and run all setup in background
            if (isGroupFeed) {
                res.status(201).json({ success: true, feed, setup_in_progress: true });
                const hasMembership = req.currentUser?.has_membership || false;
                // Capture closure vars before async
                const bgDifficulty = difficulty;
                const bgFeedId = feed.feed_id;
                const bgFeedName = feed.feed_name;
                const bgType = type;
                (async () => {
                    try {
                        // Step 1: Generate topic names
                        let topicNames = [];
                        if (autoGenerateTopics === 'true' && (feedName || description || attachmentContent)) {
                            try {
                                const attachmentSection = attachmentContent
                                    ? `\n\nDocument content (use this to derive specific topics):\n${attachmentContent.slice(0, 1500)}`
                                    : '';
                                const { parsed, completion } = await callGrok({
                                    client: grok,
                                    systemPrompt: attachmentContent
                                        ? 'You are an expert curriculum designer. Given a subject and attached document, generate 3-5 topics that directly reflect the content of the document. Topic names MUST be 1-3 words, max 25 characters.'
                                        : 'You are an expert curriculum designer. Given a subject name and description, generate a list of at least 10 core academic topics ordered by expected learning progression, starting with foundational topics first.',
                                    userPrompt: `Subject: "${feedName}"\nDescription: "${description || feedName}"${attachmentSection}\n\nReturn JSON: {"topics": ["Topic 1", "Topic 2", ...]} where topics are ordered from first to last in a typical learning sequence.`,
                                    imageAttachment: null,
                                    maxTokensOverride: 1024
                                });
                                logTokenCost('topic generation', completion.usage);
                                topicNames = Array.isArray(parsed?.topics) ? parsed.topics.slice(0, attachmentContent ? 5 : 10) : [];
                                console.log(`[create_feed] Topics generated: ${topicNames.join(', ')}`);
                            } catch (err) {
                                console.error('[create_feed] Auto topic generation failed:', err.message);
                            }
                        } else if (topicsJson) {
                            try { topicNames = JSON.parse(topicsJson); } catch {}
                        }
                        // Step 2: Create topic channels
                        const topicChannels = [];
                        let displayOrder = 1;
                        for (const name of topicNames) {
                            const trimmed = String(name).trim().slice(0, 50);
                            if (!trimmed) continue;
                            const ch = await FeedChannels.create({
                                channel_id: v4(),
                                channel_name: trimmed,
                                feed_id: bgFeedId,
                                is_posts: true,
                                is_chat: true,
                                display_order: displayOrder++,
                            });
                            topicChannels.push({ channel_id: ch.channel_id, channel_name: ch.channel_name });
                        }
                        if (topicChannels.length === 0) return;
                        // Step 3: Generate knowledge graph
                        let graphResult = null;
                        try {
                            graphResult = await createGraphForFeed(bgFeedId, bgFeedName, topicChannels, grok, hasMembership, attachmentContent || null, bgDifficulty);
                        } catch (err) {
                            console.error(`[create_feed] Graph generation failed for "${bgFeedName}":`, err.message);
                        }
                        if (!graphResult) return;
                        console.log(`[create_feed] Graph ready for "${bgFeedName}" — ${topicChannels.length} topics, ${graphResult.nodes?.length || 0} nodes`);
                        // Step 4: Generate first lesson immediately, rest via generateGraphLessons
                        // Await Haiku PDF content — has been running in parallel the whole time
                        if (richContentPromise) {
                            const { content: richContent } = await richContentPromise;
                            lessonAttachmentContent = richContent || attachmentContent;
                        }
                        const sortedNodes = [...(graphResult.nodes || [])].sort((a, b) => (a.depth || 0) - (b.depth || 0));
                        const firstNode = sortedNodes[0];
                        if (firstNode) {
                            const nodeById = {};
                            for (const n of graphResult.nodes) nodeById[n.node_id] = n;
                            const topicNameMap = {};
                            for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;
                            const firstNodePrereqIds = firstNode.prerequisites || [];
                            const firstNodePrereqs = firstNodePrereqIds.map(id => nodeById[id]?.title).filter(Boolean);
                            const firstNodeSubsequents = graphResult.nodes
                                .filter(n => Array.isArray(n.prerequisites) && n.prerequisites.includes(firstNode.node_id))
                                .map(n => n.title);
                            await KnowledgeNodes.update({ is_generating: true }, { where: { node_id: firstNode.node_id } });
                            await generateLessonFromNode({
                                grok,
                                node: firstNode,
                                feedId: bgFeedId,
                                channelId: firstNode.topic_id || null,
                                isPrivate: bgType === 'private',
                                callGrok,
                                logPrefix: '[create_feed:first]',
                                attachmentContent: lessonAttachmentContent || '',
                                difficulty: bgDifficulty,
                                subjectName: bgFeedName,
                                topicName: firstNode.topic_id ? (topicNameMap[firstNode.topic_id] || '') : '',
                                prerequisiteNodes: firstNodePrereqs,
                                subsequentNodes: firstNodeSubsequents,
                                prerequisiteConceptsList: [],
                                targetConcepts: await getNodeTargetConcepts(firstNode.node_id)
                            });
                            generateGraphLessons(graphResult.graph_id, bgFeedId, grok, [firstNode.node_id], lessonAttachmentContent || '', bgDifficulty);
                        }
                    } catch (err) {
                        console.error(`[create_feed] Background setup failed for "${feed.feed_name}":`, err.message);
                    }
                })();
                return;
            }
            console.log(`[create_feed] DONE "${feed.feed_name}"`);
            res.status(201).json({ success: true, feed, topicChannels: [] });
        } catch (error) {
            console.error(new Date().toISOString(), '/create_feed error:', error);
            res.status(500).json({ success: false, message: 'Failed to create subject' });
        }
    });
});

router.post('/create_deep_feed', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { deepFeedName, feedsToInclude = [], blueskyDidsToInclude = [], parentDeepFeedId, viewerId } = req.body;
        const nameCheck = ValidateTextInput(deepFeedName, 1, 30);
        if (!nameCheck.valid) {
            return res.status(400).json({ message: nameCheck.error });
        }
        const totalItems = (feedsToInclude?.length || 0) + (blueskyDidsToInclude?.length || 0);
        if (totalItems < 2) {
            return res.status(400).json({ success: false, message: 'At least two items are required' });
        }
        // Determine feed_type from included feeds — no mixing subjects and users
        let feedType = 'users';
        if (feedsToInclude?.length > 0) {
            const includedFeeds = await Feeds.findAll({
                where: { feed_id: feedsToInclude },
                attributes: ['feed_id', 'is_group'],
                raw: true
            });
            const hasGroups = includedFeeds.some(f => f.is_group);
            const hasUsers = includedFeeds.some(f => !f.is_group);
            if (hasGroups && hasUsers) {
                return res.status(400).json({ success: false, message: 'Cannot combine subjects and users in the same combined feed' });
            }
            feedType = hasGroups ? 'subjects' : 'users';
        }
        const deepFeed = await DeepFeeds.create({
            deep_feed_id: v4(),
            owner_id: viewerId,
            name: deepFeedName,
            parent_id: parentDeepFeedId || null,
            feed_type: feedType
        });
        //Create content entries for native feeds (with display_order)
        const feedContents = (feedsToInclude || []).map((feedId, index) => ({
            content_id: v4(),
            deep_feed_id: deepFeed.deep_feed_id,
            feed_id: feedId,
            display_order: index
        }));
        //Create content entries for bluesky follows
        const blueskyContents = (blueskyDidsToInclude || []).map((did, index) => ({
            content_id: v4(),
            deep_feed_id: deepFeed.deep_feed_id,
            feed_id: null,
            display_order: feedContents.length + index
        }));
        await DeepFeedContent.bulkCreate([...feedContents, ...blueskyContents]);
        // Creator is automatically a follower
        await DeepFeedFollowers.create({ follower_id: viewerId, deep_feed_id: deepFeed.deep_feed_id });
        await DeepFeeds.increment('follower_count', { where: { deep_feed_id: deepFeed.deep_feed_id } });
        if (parentDeepFeedId) {
            if (feedsToInclude?.length > 0) {
                await DeepFeedContent.destroy({
                    where: {
                        deep_feed_id: parentDeepFeedId,
                        feed_id: { [Op.in]: feedsToInclude }
                    }
                });
            }
            if (blueskyDidsToInclude?.length > 0) {
                await DeepFeedContent.destroy({ where: { deep_feed_id: parentDeepFeedId } });
            }
            await DeepFeedContent.create({
                content_id: v4(),
                deep_feed_id: parentDeepFeedId,
                feed_id: null,
                display_order: 0
            });
        }
        res.status(201).json({ success: true, deepFeed, feedsToInclude, blueskyDidsToInclude });
    } catch (error) {
        console.error(new Date().toISOString(), '/create_deep_feed error:', error);
        res.status(500).json({ success: false, message: 'Error creating feed' });
    }
});

router.get('/deep_feed_contents/:deepFeedId', standardLimiter, async (req, res) => {
    try {
        const { deepFeedId } = req.params;
        const userId = req.session?.user_id;
        const viewerId = req.session?.viewer_id;
        const [deepFeed, contents] = await Promise.all([
            DeepFeeds.findByPk(deepFeedId, { raw: true }),
            DeepFeedContent.findAll({
                where: { deep_feed_id: deepFeedId },
                include: [{ model: Feeds, as: 'feed' }],
                order: [['display_order', 'ASC']],
                raw: false
            })
        ]);
        if (deepFeed && !deepFeed.is_public && deepFeed.owner_id !== viewerId) {
            return res.status(403).json({ success: false, message: 'This combined feed is private' });
        }
        let formattedContents = contents.map(c => (c.toJSON ? c.toJSON() : c));
        // For subject paths, include completion % per subject
        if (deepFeed?.feed_type === 'subjects' && userId) {
            const feedIds = formattedContents.map(c => c.feed?.feed_id).filter(Boolean);
            const graphs = feedIds.length ? await KnowledgeGraphs.findAll({
                where: { feed_id: feedIds },
                attributes: ['graph_id', 'feed_id', 'node_count'],
                raw: true
            }) : [];
            const graphByFeed = {};
            for (const g of graphs) graphByFeed[g.feed_id] = g;
            const completionPcts = await Promise.all(feedIds.map(async feedId => {
                const graph = graphByFeed[feedId];
                if (!graph || !graph.node_count) return { feedId, pct: null };
                const completed = await UserNodeProgress.count({
                    where: { graph_id: graph.graph_id, user_id: userId, status: 'completed' }
                });
                return { feedId, pct: Math.round((completed / graph.node_count) * 100) };
            }));
            const pctByFeed = {};
            for (const { feedId, pct } of completionPcts) pctByFeed[feedId] = pct;
            formattedContents = formattedContents.map(c => ({
                ...c,
                completion_pct: c.feed?.feed_id ? (pctByFeed[c.feed.feed_id] ?? null) : null
            }));
        }
        // Attach follow status for subject paths
        let isFollowing = false;
        if (deepFeed?.feed_type === 'subjects' && deepFeed?.is_public && userId) {
            const viewerFeed = await Feeds.findOne({ where: { feed_owner: userId }, attributes: ['feed_id'], raw: true });
            if (viewerFeed) {
                isFollowing = !!(await DeepFeedFollowers.findOne({
                    where: { deep_feed_id: deepFeedId, follower_id: viewerFeed.feed_id }
                }));
            }
        }
        res.status(200).json({ success: true, deepFeed: deepFeed ? { ...deepFeed, is_following: isFollowing } : null, contents: formattedContents });
    } catch (error) {
        console.error(new Date().toISOString(), '/deep_feed_contents error:', error);
        res.status(500).json({ success: false, message: 'Error getting contents' });
    }
});

router.post('/deep_feed_posts', standardLimiter, async (req, res) => {
    try {
        const { deepFeedId, excludePostIds = [], followedFeedIds: rawFollowedFeedIds, limit = 50, offset = 0 } = req.body;
        let followedFeedIds = rawFollowedFeedIds || [];
        if (!Array.isArray(followedFeedIds)) {
            followedFeedIds = [followedFeedIds];
        }
        followedFeedIds = followedFeedIds.map(id => id?.toString().trim()).filter(Boolean);
        const userId = req.session?.user_id;
        const viewerId = req.session?.viewer_id;
        let deepFeed = null;
        if (deepFeedId === 'following' || deepFeedId === 'lessons') {
            deepFeed = {
                deep_feed_id: 'lessons',
                name: 'Lessons',
                owner_id: 'system',
                parent_id: null,
            };
        } else {
            let lookupDeepFeedId = deepFeedId;
            if (deepFeedId.startsWith('deep_')) {
                lookupDeepFeedId = deepFeedId.replace('deep_', '');
            }
            deepFeed = await DeepFeeds.findByPk(lookupDeepFeedId);
            if (!deepFeed) {
                return res.status(404).json({ error: 'Deep feed not found' });
            }
            if (!deepFeed.is_public && deepFeed.owner_id !== viewerId) {
                return res.status(403).json({ success: false, error: 'This combined feed is private' });
            }
        }
        const includeOptions = [{
            as: 'parentChannel',
            include: [{
                model: Feeds,
                attributes: { exclude: feedExcludeAttributes },
            }],
            model: FeedChannels,
            required: false
        },{
            as: 'poster',
            model: Feeds,
            attributes: { exclude: feedExcludeAttributes }
        },{
            as: 'quotedPost',
            model: Posts,
            required: false,
            include: [
                {
                    as: 'poster',
                    model: Feeds,
                    attributes: { exclude: feedExcludeAttributes },
                },
                {
                    as: 'parentChannel',
                    model: FeedChannels,
                    include: [{
                        model: Feeds,
                        attributes: { exclude: feedExcludeAttributes }
                    }]
                }
            ]
        }];
        const isUserFeed = deepFeedId === 'following' || deepFeedId === 'lessons';
        let queryFeedIds = [];
        if (isUserFeed) {
            queryFeedIds = followedFeedIds;
        } else {
            const lookupId = deepFeedId.startsWith('deep_') ? deepFeedId.replace('deep_', '') : deepFeedId;
            const contents = await DeepFeedContent.findAll({
                where: { deep_feed_id: lookupId },
                attributes: ['feed_id'],
                raw: true
            });
            queryFeedIds = contents.map(c => c.feed_id).filter(Boolean);
        }

        let posts = [];
        if (queryFeedIds.length) {
            const whereClause = {
                feed_id: { [Op.in]: queryFeedIds },
                ...(excludePostIds.length ? { post_id: { [Op.notIn]: excludePostIds } } : {})
            };
            const idRows = await Posts.findAll({
                attributes: ['post_id'],
                where: whereClause,
                order: isUserFeed
                    ? [['created_at', 'DESC']]
                    : [[literal('rank_hotness'), 'DESC'], ['created_at', 'DESC']],
                limit,
                offset,
                raw: true
            });
            const orderedIds = idRows.map(r => r.post_id);
            if (orderedIds.length) {
                const rawPosts = await Posts.findAll({
                    where: { post_id: { [Op.in]: orderedIds } },
                    include: includeOptions,
                    raw: false
                });
                const orderMap = new Map(orderedIds.map((id, i) => [id, i]));
                rawPosts.sort((a, b) => orderMap.get(a.post_id) - orderMap.get(b.post_id));
                // posts = await enrichPosts(rawPosts, viewerId, includeOptions);
                posts = await enrichPosts(rawPosts, viewerId, includeOptions, { includeVotes: false });
            }
        }

        if (posts.length) {
            await attachLessonNavigation(posts);
        }

        return res.status(200).json({ deepFeed, posts, status: 'ok', message: '', success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/deep_feed_posts error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.delete('/delete_deep_feed', standardLimiter, authenticateCheck, async (req, res) => {
    let transaction;
    try {
        const { deepFeedId } = req.body;
        const viewerId = req.session.viewer_id;
        const deepFeed = await DeepFeeds.findByPk(deepFeedId, { attributes: ['deep_feed_id', 'owner_id'] });
        if (!deepFeed) return res.status(404).json({ success: false, message: 'Feed not found' });
        if (deepFeed.owner_id !== viewerId) return res.status(403).json({ success: false, message: 'Not authorised' });
        transaction = await sequelize.transaction();
        await DeepFeedContent.destroy({ where: { deep_feed_id: deepFeedId }, transaction });
        await DeepFeedFollowers.destroy({ where: { deep_feed_id: deepFeedId }, transaction });
        await DeepFeeds.update({ parent_id: null }, { where: { parent_id: deepFeedId }, transaction });
        await DeepFeeds.destroy({ where: { deep_feed_id: deepFeedId }, transaction });
        await transaction.commit();
        res.status(200).json({ success: true });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error(new Date().toISOString(), '/delete_deep_feed error:', error);
        res.status(500).json({ success: false, message: 'Error deleting feed' });
    }
});

router.delete('/delete_follow_request', higherLimiter, authenticateCheck, async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const { receiverId, senderId } = req.body;
        await FollowRequests.destroy({
            where: { receiver_id: receiverId, sender_id: senderId },
            transaction
        });
        await Feeds.decrement('follow_requests', {
			where: { feed_id: receiverId },
			transaction
		});
        await transaction.commit();
        res.status(200).json({ success: true });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error(new Date().toISOString(), '/delete_follow_request error:', error);
        res.status(500).json({ success: false, message: 'Error deleting request' });
    }
});

router.delete('/delete_feed', standardLimiter, authenticateCheck, async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const { feedId } = req.body;
        const feed = await Feeds.findOne({ where: { feed_id: feedId } });
        if (!feed) {
            await transaction.rollback();
            return res.status(404).json({ success: false, message: 'Feed not found' });
        }
        if (req.session.user_id !== feed.feed_owner) {
            await transaction.rollback();
            return res.status(403).json({ success: false, message: 'Only the feed owner can delete a feed' });
        }
        // Gather channel IDs for this feed
        const channels = await FeedChannels.findAll({ where: { feed_id: feedId }, attributes: ['channel_id'], transaction });
        const channelIds = channels.map(c => c.channel_id);
        if (channelIds.length) {
            // Gather post IDs across all channels
            const posts = await Posts.findAll({ where: { channel_id: { [Op.in]: channelIds } }, attributes: ['post_id'], transaction });
            const postIds = posts.map(p => p.post_id);
            // Gather knowledge graph for this feed
            const graphs = await KnowledgeGraphs.findAll({ where: { feed_id: feedId }, attributes: ['graph_id'], transaction });
            const graphIds = graphs.map(g => g.graph_id);
            if (graphIds.length) {
                await UserNodeProgress.destroy({ where: { graph_id: { [Op.in]: graphIds } }, transaction });
                await KnowledgeNodes.destroy({ where: { graph_id: { [Op.in]: graphIds } }, transaction });
                await KnowledgeGraphs.destroy({ where: { graph_id: { [Op.in]: graphIds } }, transaction });
            }
            if (postIds.length) {
                await CourseProgress.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
                await SavedPosts.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
                await PostVotes.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
                await LessonConcepts.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
                await LessonSections.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
                await LessonScores.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
                await LessonConversations.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
            }
            // Delete concepts scoped to these channels
            await Concepts.destroy({ where: { channel_id: { [Op.in]: channelIds } }, transaction });
            await Posts.destroy({ where: { channel_id: { [Op.in]: channelIds } }, transaction });
            await FeedChannelMessages.destroy({ where: { channel_id: { [Op.in]: channelIds } }, transaction });
            await FeedChannels.destroy({ where: { feed_id: feedId }, transaction });
        }
        await DeepFeedContent.destroy({ where: { content_id: feedId }, transaction });
        await XPEvents.destroy({ where: { feed_id: feedId }, transaction });
        await UserSubjectXP.destroy({ where: { feed_id: feedId }, transaction });
        await Feeds.destroy({ where: { feed_id: feedId }, transaction });
        await transaction.commit();
        const feedPhoto = feed.feed_photo;
        if (feedPhoto && !defaultImages.includes(feedPhoto)) {
            DeleteMedia(feedPhoto);
        }
        res.status(200).json({ success: true });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error(new Date().toISOString(), '/delete_feed error:', error);
        res.status(500).json({ success: false, message: 'Error deleting feed' });
    }
});

router.delete('/delete_feed_channel', higherLimiter, authenticateCheck, async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const { channelId } = req.body;
        if (!channelId) {
            return res.status(400).json({ success: false, message: 'Channel ID is required' });
        }
        // Gather post IDs for cascading cleanup
        const posts = await Posts.findAll({ where: { channel_id: channelId }, attributes: ['post_id'], transaction });
        const postIds = posts.map(p => p.post_id);
        if (postIds.length) {
            await PostVotes.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
            await SavedPosts.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
            await CourseProgress.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
            await LessonConcepts.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
            await LessonSections.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
            await LessonScores.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
            await LessonConversations.destroy({ where: { post_id: { [Op.in]: postIds } }, transaction });
            await KnowledgeNodes.update({ post_id: null }, { where: { post_id: { [Op.in]: postIds } }, transaction });
        }
        // Remove only this topic's nodes from the subject graph (don't delete the whole graph)
        const topicNodes = await KnowledgeNodes.findAll({ where: { topic_id: channelId }, attributes: ['node_id', 'graph_id'], transaction });
        if (topicNodes.length) {
            const nodeIds = topicNodes.map(n => n.node_id);
            await UserNodeProgress.destroy({ where: { node_id: { [Op.in]: nodeIds } }, transaction });
            await KnowledgeNodes.destroy({ where: { node_id: { [Op.in]: nodeIds } }, transaction });
            // Decrement node_count on the graph
            const graphId = topicNodes[0].graph_id;
            await KnowledgeGraphs.decrement('node_count', { by: topicNodes.length, where: { graph_id: graphId }, transaction });
            // Also remove these node_ids from other nodes' prerequisites
            const remainingNodes = await KnowledgeNodes.findAll({ where: { graph_id: graphId }, transaction });
            for (const rn of remainingNodes) {
                if (Array.isArray(rn.prerequisites) && rn.prerequisites.some(pid => nodeIds.includes(pid))) {
                    await KnowledgeNodes.update(
                        { prerequisites: rn.prerequisites.filter(pid => !nodeIds.includes(pid)) },
                        { where: { node_id: rn.node_id }, transaction }
                    );
                }
            }
        }
        // Delete concepts scoped to this channel
        await Concepts.destroy({ where: { channel_id: channelId }, transaction });
        await FeedChannelMessages.destroy({ where: { channel_id: channelId }, transaction });
        await Posts.destroy({ where: { channel_id: channelId }, transaction });
        const deletedCount = await FeedChannels.destroy({ where: { channel_id: channelId }, transaction });
        if (deletedCount === 0) {
            await transaction.rollback();
            return res.status(404).json({ success: false, message: 'Channel not found' });
        }
        await transaction.commit();
        res.status(200).json({ success: true });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error(new Date().toISOString(), '/delete_feed_channel error:', error);
        res.status(500).json({ success: false, message: 'Failed to delete channel.' });
    }
});

router.delete('/delete_saved_channel', higherLimiter, authenticateCheck, async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const { channelId } = req.body;
        if (!channelId) {
            return res.status(400).json({ success: false, message: 'Channel ID is required' });
        }
        //Check if it's the Main channel
        const channel = await SavedPostChannels.findByPk(channelId, { transaction });
        if (!channel) {
            await transaction.rollback();
            return res.status(404).json({ success: false, message: 'Channel not found' });
        }
        if (channel.channel_name === 'Main') {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Cannot delete Main channel' });
        }
        //Delete all saved posts in this channel
        await SavedPosts.destroy({ where: { saved_channel_id: channelId }, transaction });
        //Delete the channel
        await SavedPostChannels.destroy({ where: { channel_id: channelId }, transaction });
        await transaction.commit();
        res.status(200).json({ success: true });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error(new Date().toISOString(), '/delete_saved_channel error:', error);
        res.status(500).json({ success: false, message: 'Failed to delete channel' });
    }
});

router.post('/change_saved_channel_name', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { channelId, newChannelName } = req.body;
        const nameCheck = ValidateTextInput(newChannelName, 1, 30);
        if (!nameCheck.valid) {
            return res.status(400).json({ message: nameCheck.error });
        }

        const channel = await SavedPostChannels.findByPk(channelId);
        if (!channel) {
            return res.status(404).json({ success: false, message: 'Channel not found' });
        }
        if (channel.channel_name === 'Main') {
            return res.status(400).json({ success: false, message: 'Cannot rename Main channel' });
        }
        if (newChannelName === 'Main') {
            return res.status(400).json({ success: false, message: "Channel can't be called Main" });
        }

        await SavedPostChannels.update(
            { channel_name: newChannelName },
            { where: { channel_id: channelId } }
        );
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/change_saved_channel_name error:', error);
        res.status(500).json({ success: false, message: 'Error changing name' });
    }
});

router.post('/explore_feeds', standardLimiter, async (req, res) => {
	try {
		const { exclude = [], limit: reqLimit, offset: reqOffset, search } = req.body;
		const viewerId = req.session?.viewer_id;
		const limit = parseInt(reqLimit, 10) || 60;
		const offset = parseInt(reqOffset, 10) || 0;
		let excludeArray = Array.isArray(exclude) ? exclude : [];
		if (viewerId) excludeArray.push(viewerId);
		const feedWhere = {
			type: { [Op.notIn]: ['private', 'hidden'] },
			is_group: true,
			is_locked: false,
			feed_id: { [Op.notIn]: excludeArray }
		};
		if (search) feedWhere.feed_name = { [Op.like]: `%${search}%` };
        const { rows: feeds } = await Feeds.findAndCountAll({
            where: feedWhere,
            order: [['follower_count', 'DESC'], ['created_at', 'DESC']],
            limit,
            offset,
            attributes: { exclude: feedExcludeAttributes },
        });
		const feedData = await Promise.all(feeds.map(async (feed) => {
			const feedJSON = feed.toJSON();
			const followStatus = viewerId ? await FollowerCheck(viewerId, feed.feed_id) : null;
			const response = { ...feedJSON, isFollower: followStatus?.following || false };
			if (viewerId && feed.type === 'private') {
				const followRequest = await FollowRequests.findOne({ where: { sender_id: viewerId, receiver_id: feed.feed_id } });
				response.followRequest = followRequest || null;
			}
			return response;
		}));
		// Include public combined subject paths on first page
		let combinedFeeds = [];
		if (offset === 0) {
			const combinedWhere = { is_public: true, feed_type: 'subjects' };
			if (search) combinedWhere.name = { [Op.like]: `%${search}%` };
			const rows = await DeepFeeds.findAll({ where: combinedWhere, order: [['follower_count', 'DESC']], limit: 20, raw: true });
			combinedFeeds = await Promise.all(rows.map(async (df) => {
				const isFollowing = viewerId
					? !!(await DeepFeedFollowers.findOne({ where: { deep_feed_id: df.deep_feed_id, follower_id: viewerId } }))
					: false;
				const contents = await DeepFeedContent.findAll({
					where: { deep_feed_id: df.deep_feed_id },
					include: [{ model: Feeds, as: 'feed', attributes: { exclude: feedExcludeAttributes } }],
					order: [['display_order', 'ASC']],
					raw: false
				});
				return {
					is_combined_feed: true,
					deep_feed_id: df.deep_feed_id,
					feed_id: df.deep_feed_id,
					feed_name: df.name,
					description: df.description,
					follower_count: df.follower_count,
					is_following: isFollowing,
					owner_id: df.owner_id,
					contents: contents.map(c => c.toJSON()),
				};
			}));
		}
		res.status(200).json({ success: true, feeds: feedData, combinedFeeds, hasMore: feedData.length >= limit });
	} catch (error) {
		console.error(new Date().toISOString(), '/explore_feeds error:', error);
		res.status(500).json({ success: false, message: 'Error while fetching feeds' });
	}
});

router.get('/feed/:feedName', standardLimiter, async (req, res) => {
    try {
        const feedName = req.params.feedName;
        const userId = req.session && req.session.user_id;
        const viewerId = req.session && req.session.feed_id;
        let isAdmin = false,
            isMod = false,
            isConnected = false,
            isFollower = false;
        let connectRequest = null; 
        let followRequest = null;  
        const feed = await Feeds.findOne({ where: { feed_name: feedName } });
        if (!feed) {
            return res.status(404).json({ success: false, message: 'Feed not found' }); 
        }
        // Site-wide role determines admin/mod — unrelated to feed ownership
        const siteRole = userId ? await getSiteRole(userId) : null;
        if (isSiteAdmin(siteRole)) {
            isAdmin = true;
            isMod = true;
        } else if (isSiteMod(siteRole)) {
            isMod = true;
        }
        // Ownership and follow/connection status
        if (userId && userId === feed.feed_owner) {
            isConnected = true;
            isFollower = true;
        } else if (viewerId) {
            const followStatus = await FollowerCheck(viewerId, feed.feed_id);
            isFollower = followStatus.following;
            if (!feed.is_group) {
                connectRequest = await ConnectRequests.findOne({
                    where: {
                        [Op.or]: [
                            { sender_id: viewerId, receiver_id: feed.feed_id },
                            { sender_id: feed.feed_id, receiver_id: viewerId }
                        ]
                    }
                });
                const connectStatus = await ConnectCheck(viewerId, feed.feed_id);
                isConnected = connectStatus.connected;
            }
            if (feed.type === 'private') {
                followRequest = await FollowRequests.findOne({
                    where: { sender_id: viewerId, receiver_id: feed.feed_id }
                });
            }
        }
        // Get the feed owner's site role and level for display
        let ownerSiteRole = null;
        let ownerLevel = null;
        let ownerTotalXP = 0;
        if (feed.feed_owner) {
            const ownerUser = await Users.findByPk(feed.feed_owner, { attributes: ['level', 'site_role', 'total_xp'] });
            ownerSiteRole = ownerUser?.site_role || null;
            ownerLevel = ownerUser?.level || 1;
            ownerTotalXP = ownerUser?.total_xp || 0;
        }
        const feedResult = {
            ...feed.toJSON(),
            isAdmin,
            isMod,
            isOwner: (userId === feed.feed_owner),
            isConnected,
            isFollower,
            ownerLevel,
            ownerSiteRole,
            ownerTotalXP,
        };
        if (!feed.is_group) {
            feedResult.connectRequest = connectRequest; 
        }
        if (feed.type === 'private') {
            feedResult.followRequest = followRequest; 
        }
        res.status(200).json({ success: true, feedResult });
    } catch (error) {
        console.error(new Date().toISOString(), '/feed error:', error);
        res.status(500).json({ success: false, message: 'Error retrieving the feed' });
    }
});

router.get('/feed_channel_messages', higherLimiter, async (req, res) => {
    try {
        const { channelId, limit, offset } = req.query;
        const messages = await FeedChannelMessages.findAll({
            where: { channel_id: channelId },
            include: [{ model: Feeds }],
            order: [['created_at', 'ASC']],
            limit: parseInt(limit) || 100,
            offset: parseInt(offset) || 0,
        });
        //Parse media if it's a string
        const processedMessages = messages.map(message => {
            const messageData = message.toJSON();
            if (messageData.media && typeof messageData.media === 'string') {
                try {
                    messageData.media = JSON.parse(messageData.media);
                } catch (e) {
                    console.error('Failed to parse media JSON:', e);
                    messageData.media = null;
                }
            }
            return messageData;
        });
        res.status(200).json({ messages: processedMessages, success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/feed_channel_messages error:', error);
        res.status(500).json({ success: false, message: 'Error getting messages' });
    }
});

router.post('/mark_channel_seen', higherLimiter, authenticateCheck, async (req, res) => {
    try {
        const { channelId, viewerId } = req.body;
        if (!channelId || !viewerId) {
            return res.status(400).json({ success: false, message: 'Missing required fields' });
        }
        await FeedChannelViews.upsert({
            view_id: v4(),
            viewer_id: viewerId,
            channel_id: channelId,
            last_seen_at: new Date()
        });
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/mark_channel_seen error:', error);
        res.status(500).json({ success: false, message: 'Error marking channel as seen' });
    }
});

router.post('/follow_feed', higherLimiter, authenticateCheck, async (req, res) => {
    try {
        const { followerId, followedFeedId } = req.body;
        await Followers.create({
            follow_id: v4(),
            follower_id: followerId,
            feed_id: followedFeedId,
        });
        const feed = await Feeds.findByPk(followedFeedId);
        await feed.increment('follower_count');
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/follow_feed error:', error);
        res.status(500).json({ success: false, message: 'Error following feed' });
    }
});

router.get('/follow_requests/:feedId', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const feedId = req.params.feedId;
        const requests = await FollowRequests.findAll({ 
            where: { receiver_id: feedId },
            include: [{
                model: Feeds, 
                as: 'sender',
                required: true,
                attributes: { exclude: feedExcludeAttributes }
            }],
        }); 
        res.status(200).json({ success: true, requests });
    } catch (error) {
        console.error(new Date().toISOString(), '/follow_requests error:', error);
        res.status(500).json({ success: false, message: 'Error getting requests' });
    }
});

router.get('/get_feed_channels/:feedId', standardLimiter, async (req, res) => {
    try {
        const feedId = req.params.feedId;
        const viewerId = req.session.viewer_id;
        if (feedId === 'saved') { //Channels in the 'saved' feed
            const channels = await SavedPostChannels.findAll({
                where: { saver_id: viewerId },
                include: [{
                    model: Feeds,
                    as: 'saver',
                    attributes: { exclude: feedExcludeAttributes }
                }],
                order: [['display_order', 'ASC'], ['channel_name', 'ASC']]
            });
            return res.status(200).json({ success: true, channels });
        }
        //Build include array conditionally
        const includeArray = [{
            model: Feeds,
            as: 'feed',
            attributes: { exclude: feedExcludeAttributes }
        }];
        //Only include views if user is authenticated
        if (viewerId) {
            includeArray.push({
                model: FeedChannelViews,
                as: 'views',
                where: { viewer_id: viewerId },
                required: false
            });
        }
        const channels = await FeedChannels.findAll({
            where: { feed_id: feedId },
            include: includeArray,
            order: [['display_order', 'ASC'], ['channel_name', 'ASC']]
        });
        //Add hasUnread flag to each channel (only for authenticated users with chat channels)
        const channelsWithStatus = channels.map(channel => {
            const channelJSON = channel.toJSON();
            //Only calculate hasUnread for authenticated users and chat-enabled channels
            let hasUnread = false;
            if (viewerId && channelJSON.is_chat) {
                const view = channelJSON.views && channelJSON.views.length > 0 ? channelJSON.views[0] : null;
                hasUnread = !view || new Date(channelJSON.updated_at) > new Date(view.last_seen_at);
            }
            return {
                ...channelJSON,
                hasUnread,
                views: undefined //Remove the views array from response
            };
        });
        // Include knowledge graph for group feeds (one graph per subject)
        const feed = await Feeds.findByPk(feedId, { attributes: { exclude: ['category', 'follow_requests', 'connect_requests', 'connections'] } });
        let knowledgeGraph = null;
        if (feed?.is_group) {
            const graph = await KnowledgeGraphs.findOne({
                where: { feed_id: feedId },
                include: [{ model: KnowledgeNodes, as: 'nodes' }]
            });
            if (graph) {
                let progress = {};
                if (viewerId) {
                    const userId = req.session.user_id;
                    if (userId) {
                        const progressRows = await UserNodeProgress.findAll({
                            where: { graph_id: graph.graph_id, user_id: userId }
                        });
                        for (const p of progressRows) {
                            progress[p.node_id] = { status: p.status, score: p.score };
                        }
                    }
                }
                // Build topic name lookup
                const topicIds = [...new Set(graph.nodes.map(n => n.topic_id).filter(Boolean))];
                const topics = topicIds.length ? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'] }) : [];
                const topicNameMap = {};
                for (const t of topics) topicNameMap[t.channel_id] = t.channel_name;
                knowledgeGraph = {
                    graph_id: graph.graph_id,
                    title: graph.title,
                    description: graph.description,
                    node_count: graph.node_count,
                    nodes: graph.nodes.map(n => ({
                        node_id: n.node_id,
                        title: n.title,
                        description: n.description,
                        topic_id: n.topic_id,
                        topic_name: n.topic_id ? topicNameMap[n.topic_id] || null : null,
                        post_id: n.post_id,
                        lesson_id: n.lesson_id,
                        position_x: n.position_x,
                        position_y: n.position_y,
                        depth: n.depth,
                        prerequisites: n.prerequisites || [],
                        is_generating: n.is_generating
                    })),
                    progress
                };
            }
        }
        res.status(200).json({ success: true, channels: channelsWithStatus, knowledgeGraph });
    } catch (error) {
        console.error(new Date().toISOString(), '/get_feed_channels error:', error);
        res.status(500).json({ success: false, message: 'Error getting channels' });
    }
});

router.get('/get_feed_followers/:feedId', higherLimiter, authenticateCheck, async (req, res) => {
    try {
        const feedId = req.params.feedId;
        const followers = await Followers.findAll({
            where: { feed_id: feedId },
            include: [{
                model: Feeds,
                as: 'followerFeed',
                required: true,
                attributes: { exclude: feedExcludeAttributes },
                include: [{
                    model: Users,
                    attributes: ['user_id', 'site_role']
                }]
            }],
            attributes: ['follow_id', 'follower_id', 'created_at'],
            order: [[{ model: Feeds, as: 'followerFeed', attributes: { exclude: feedExcludeAttributes } }, 'feed_name', 'ASC']]
        });
        res.status(200).json({ success: true, followers });
    } catch (error) {
        console.error(new Date().toISOString(), '/get_feed_followers error:', error);
        res.status(500).json({ success: false, message: 'Error getting followers' });
    }
});

router.get('/get_saved_posts', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const saverId = req.session.viewer_id;
        const { limit = 50, offset = 0, channelId } = req.query;
        //Build where clause
        const whereClause = { saver_id: saverId };
        if (channelId) {
            whereClause.saved_channel_id = channelId;
        }
        //Fetch native posts
        const nativeSavedPosts = await SavedPosts.findAll({
            where: whereClause,
            include: [{
                model: Posts,
                as: 'post',
                include: [
                    { model: Feeds, as: 'poster', attributes: { exclude: feedExcludeAttributes } },
                    { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds, attributes: { exclude: feedExcludeAttributes } }] }
                ]
            }],
            raw: false
        });
        //Format native posts and extract saved_at timestamps
        const savedAtMap = new Map();
        const rawPosts = nativeSavedPosts.map(r => {
            const saved = r.dataValues || r;
            const post = saved.post;
            if (!post) return null;
            const postData = post.dataValues || post;
            savedAtMap.set(postData.post_id, saved.created_at);
            return postData;
        }).filter(Boolean);

        const enrichedPosts = await enrichPosts(rawPosts, saverId, [
            { model: Feeds, as: 'poster', attributes: { exclude: feedExcludeAttributes } },
            { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds, attributes: { exclude: feedExcludeAttributes } }] }
        ]);
        const nativePosts = enrichedPosts.map(p => ({
            ...p,
            saved_at: savedAtMap.get(p.post_id)
        }));
        //Deduplicate posts by post_id (keep most recent save)
        const postMap = new Map();
        [...nativePosts].forEach(post => {
            const existing = postMap.get(post.post_id);
            if (!existing || new Date(post.saved_at) > new Date(existing.saved_at)) {
                postMap.set(post.post_id, post);
            }
        });
        //Merge and sort
        const allPosts = Array.from(postMap.values()).sort((a, b) => {
            return new Date(b.saved_at || b.created_at) - new Date(a.saved_at || a.created_at);
        });
        //Apply pagination
        const paginatedPosts = allPosts.slice(
            parseInt(offset, 10),
            parseInt(offset, 10) + parseInt(limit, 10)
        );
        res.status(200).json({ posts: paginatedPosts });
    } catch (error) {
        console.error(new Date().toISOString(), '/get_saved_posts error:', error);
        res.status(500).json({ posts: [], message: 'Error getting posts' });
    }
});

router.get('/user_reposts/:feedId', higherLimiter, async (req, res) => {
	try {
		const { feedId } = req.params;
		const { limit = 20, offset = 0 } = req.query;
		const viewerId = req.query.viewerId || req.session?.viewer_id;
		//Fetch reposts chronologically
		const reposts = await Reposts.findAll({
			where: { reposter_id: feedId },
			order: [['created_at', 'DESC']],
			limit: parseInt(limit),
			offset: parseInt(offset),
			include: [
				{
					model: Posts,
					required: false,
					include: [
						{ model: Feeds, as: 'poster', attributes: { exclude: feedExcludeAttributes } },
						{ model: FeedChannels, as: 'parentChannel' }
					]
				}
			]
		});
		const nativePostIds = [];
		reposts.forEach(repost => {
			nativePostIds.push(repost.post_id);
		});
		//Fetch vote status for native posts
		let voteMap = new Map();
		if (viewerId && nativePostIds.length) {
			// const votes = await PostVotes.findAll({
			// 	where: {
			// 		post_id: { [Op.in]: nativePostIds },
			// 		voter_id: viewerId
			// 	}
			// });
			// voteMap = new Map(votes.map(v => [v.post_id, {
			// 	has_upvoted: v.upvotes > 0,
			// 	has_downvoted: v.downvotes > 0
			// }]));
		}
		//Fetch repost status
		let repostMap = new Map();
		if (viewerId) {
			const allPostIds = [...nativePostIds];
			if (allPostIds.length > 0) {
				const userReposts = await Reposts.findAll({
					where: {
						post_id: { [Op.in]: allPostIds },
						reposter_id: viewerId
					}
				});
				repostMap = new Map(userReposts.map(r => [r.post_id, true]));
			}
		}
		//Fetch saved status
		let savedMap = new Map();
		if (viewerId) {
			if (nativePostIds.length > 0) {
				const savedNativePosts = await SavedPosts.findAll({
					where: {
						post_id: { [Op.in]: nativePostIds },
						saver_id: viewerId
					},
					attributes: ['post_id']
				});
				savedNativePosts.forEach(sp => savedMap.set(sp.post_id, true));
			}
		}
		//Format response
		const formattedPosts = reposts.map(repost => {
			const post = repost.Post;
			if (!post) return null;
			const votes = voteMap.get(post.post_id);
			return {
				...post.dataValues,
				reposted_by: feedId,
				reposted_at: repost.created_at,
				has_reposted: repostMap.get(post.post_id) || false,
				is_saved: savedMap.get(post.post_id) || false,
				...votes
			};
		}).filter(Boolean);
		return res.status(200).json({ posts: formattedPosts });
	} catch (error) {
		console.error(new Date().toISOString(), 'Error fetching reposts:', error);
		return res.status(500).json({ message: 'Error fetching reposts' });
	}
});

router.post('/remove_from_deep_feed', higherLimiter, authenticateCheck, async (req, res) => {
    try {
        const { deepFeedId, feedId } = req.body;
        if (!feedId) {
            return res.status(400).json({ success: false, message: 'Id missing' });
        }
        const where = {
            deep_feed_id: deepFeedId
        };
        if (feedId) {
            where.feed_id = feedId;
        }
        await DeepFeedContent.destroy({ where });
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/remove_from_deep_feed error:', error);
        res.status(500).json({ success: false, message: 'Error removing from feed' });
    }
});

router.delete('/remove_saved_post', higherLimiter, authenticateCheck, async (req, res) => {
    try {
        const { channelId, feedId, postId } = req.body;
        const count = await SavedPosts.destroy({
            where: { channel_id: channelId, post_id: postId, saver_id: feedId }
        });
        if (!count) return res.status(404).json({ success: false, message: 'Not saved' });
        res.status(200).json({ success: true });
    } catch {
        console.error(new Date().toISOString(), '/remove_saved_post error:', error);
        res.status(500).json({ success: false, message: 'Error removing saved post' });
    }
});

router.put('/reorder_feed_channels', higherLimiter, async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const { feed_id, orderedChannelIds } = req.body; 
        if (!feed_id || !Array.isArray(orderedChannelIds)) {
            return res.status(400).json({ success: false, message: 'Missing feed_id or orderedChannelIds.' });
        }
        const updatePromises = orderedChannelIds.map((channel_id, index) => {
            return FeedChannels.update(
                { display_order: index },
                {
                    where: {
                        channel_id: channel_id,
                        feed_id: feed_id 
                    },
                    transaction
                }
            );
        });
        await Promise.all(updatePromises);
        await transaction.commit();
        res.status(200).json({ success: true, message: 'Channels reordered successfully.' });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error(new Date().toISOString(), '/reorder_feed_channels error:', error);
        res.status(500).json({ success: false, message: 'Failed to reorder channels.' });
    }
});

router.post('/save_post', higherLimiter, authenticateCheck, async (req, res) => {
	try {
		const { channelId, feedId, postId } = req.body;
        //const { channelId, feedId, postId, savedChannelId } = req.body; //Upon proper channels implementation
		const where = { channel_id: channelId, post_id: postId, saver_id: feedId };
        const mainChannel = await SavedPostChannels.findOne({
            where: { saver_id: feedId, channel_name: 'Main' }
        })
		const existing = await SavedPosts.findOne({ where });
		if (existing) {
			await existing.destroy();
			return res.status(200).json({ saved: false });
		}
		await SavedPosts.create({ ...where, feed_id: feedId, saved_channel_id: mainChannel.channel_id });
		res.status(200).json({ saved: true });
	} catch (error) {
        console.error(new Date().toISOString(), '/save_post error:', error);
		res.status(500).json({ success: false, message: 'Error saving post' });
	}
});

router.get('/get_post_saved_channels', higherLimiter, authenticateCheck, async (req, res) => {
	try {
		const { postId } = req.query;
		const saverId = req.session.viewer_id;
		let channelIds = [];
        const savedPosts = await SavedPosts.findAll({
            where: { post_id: postId, saver_id: saverId },
            attributes: ['saved_channel_id']
        });
        channelIds = savedPosts.map(sp => sp.saved_channel_id);
		res.status(200).json({ success: true, channelIds });
	} catch (error) {
		console.error(new Date().toISOString(), '/get_post_saved_channels error:', error);
		res.status(500).json({ success: false, message: 'Error getting saved channels' });
	}
});

router.post('/save_post_to_channels', higherLimiter, authenticateCheck, async (req, res) => {
	let transaction;
	try {
		transaction = await sequelize.transaction();
		const { postId, channelIds = [], feedId, channelId } = req.body;
		const saverId = req.session.viewer_id;
		//Ensure Main channel exists
		let mainChannel = await SavedPostChannels.findOne({
			where: { saver_id: saverId, channel_name: 'Main' },
			transaction
		});
		if (!mainChannel) {
			mainChannel = await SavedPostChannels.create({
				channel_id: v4(),
				channel_name: 'Main',
				saver_id: saverId,
				display_order: 0
			}, { transaction });
		}
        //Handle native posts
        await SavedPosts.destroy({
            where: { post_id: postId, saver_id: saverId },
            transaction
        });
        if (channelIds.length > 0) {
            const saves = channelIds.map(savedChannelId => ({
                save_id: v4(),
                post_id: postId,
                saver_id: saverId,
                feed_id: feedId,
                channel_id: channelId,
                saved_channel_id: savedChannelId
            }));
            await SavedPosts.bulkCreate(saves, { transaction });
        }
		await transaction.commit();
		res.status(200).json({ success: true, saved: channelIds.length > 0 });
	} catch (error) {
		if (transaction) await transaction.rollback();
		console.error(new Date().toISOString(), '/save_post_to_channels error:', error);
		res.status(500).json({ success: false, message: 'Error saving post to channels' });
	}
});

router.post('/send_follow_request', higherLimiter, authenticateCheck, async (req, res) => {
    let transaction;
    try {
        transaction = await sequelize.transaction();
        const { receiverId, senderId } = req.body;
        await FollowRequests.create({
            request_id: v4(),
            sender_id: senderId,
            receiver_id: receiverId,
        });
        await Feeds.increment(
            { follow_requests: 1 },
            { where: { feed_id: receiverId }, transaction }
        );
        await transaction.commit();
        res.status(200).json({ success: true });
    } catch (error) {
        if (transaction) await transaction.rollback();
        console.error(new Date().toISOString(), '/send_follow_request error:', error);
        res.status(500).send({ success: false, message: 'Failed to send request.' });
    }
});

router.post('/update_site_role', higherLimiter, authenticateCheck, async (req, res) => {
    try {
        const { targetUserId, newRole } = req.body;
        if (![null, 'mod', 'admin'].includes(newRole)) {
            return res.status(400).json({ success: false, message: 'Invalid role' });
        }
        const callerRole = await getSiteRole(req.session.user_id);
        if (!isSiteAdmin(callerRole)) {
            return res.status(403).json({ success: false, message: 'Only admins can manage roles' });
        }
        if (targetUserId === req.session.user_id) {
            return res.status(400).json({ success: false, message: 'Cannot change your own role' });
        }
        await Users.update({ site_role: newRole }, { where: { user_id: targetUserId } });
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/update_site_role error:', error);
        res.status(500).json({ success: false, message: 'Failed to update role' });
    }
});

router.post('/toggle_lock', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { feedId } = req.body;
        const feed = await Feeds.findByPk(feedId);
        if (!feed) {
            return res.status(404).json({ error: 'Feed not found' });
        }
        const siteRole = await getSiteRole(req.session.user_id);
        if (req.session.user_id !== feed.feed_owner && !(isSiteAdmin(siteRole) && feed.is_group)) {
            return res.status(403).json({ success: false, message: 'Not authorized' });
        }
        feed.is_locked = !feed.is_locked;
        await feed.save();
        return res.status(200).json({ success: false, is_locked: feed.is_locked });
    } catch (error) {
        console.error(new Date().toISOString(), '/toggle_lock error:', error);
        return res.status(500).json({ success: false, message: 'Failed to set lock' });
    }
});

router.post('/toggle_private', standardLimiter, authenticateCheck, async (req, res) => {
	let transaction;
	try {
		transaction = await sequelize.transaction();
		const { feedId } = req.body;
		const feed = await Feeds.findOne({ where: { feed_id: feedId }, transaction });
		if (!feed) {
			await transaction.rollback();
			return res.status(404).json({ success: false, message: 'Feed not found' });
		}
		const siteRole = await getSiteRole(req.session.user_id);
		if (req.session.user_id !== feed.feed_owner && !(isSiteAdmin(siteRole) && feed.is_group)) {
			await transaction.rollback();
			return res.status(403).json({ success: false, message: 'Not authorized' });
		}
		const newType = feed.type === 'public' ? 'private' : 'public';
		const isPrivate = newType === 'private';
		await feed.update({ type: newType }, { transaction });
		await Posts.update({ is_private: isPrivate }, { where: { feed_id: feedId }, transaction });
		await transaction.commit();
		res.status(200).json({ success: true, type: newType });
	} catch (error) {
		if (transaction) await transaction.rollback();
		console.error(new Date().toISOString(), '/toggle_private error:', error);
		res.status(500).json({ success: false, message: 'Failed to toggle feed privacy' });
	}
});

router.post('/transfer_ownership', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { feedId, newOwnerId } = req.body;
        const feed = await Feeds.findByPk(feedId);
        if (!feed || req.session.user_id !== feed.feed_owner) {
            return res.status(403).json({ success: false, message: 'Only the feed owner can transfer ownership' });
        }
        await Feeds.update({ feed_owner: newOwnerId }, { where: { feed_id: feedId } });
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/transfer_ownership error:', error);
        res.status(500).json({ success: false, message: 'Failed to transfer ownership' });
    }
});

router.put('/update_feed_photo/:feedId', standardLimiter, authenticateCheck, checkProfileStorageLimit, async (req, res) => {
    feedProfileUpload(req, res, async function (error) {
        if (error instanceof multer.MulterError) {
            if (error.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ error: 'File cannot be more than 500MB' });
            }
            return res.status(400).json({ success: false, message: 'File too large' });
        } else if (error) {
            console.error(new Date().toISOString(), 'file upload error in /update_feed_photo:', error);
            return res.status(400).json({ success: false, message: 'Upload error' });
        }
        try {
            const feed_id = req.params.feedId; 
            const file = req.file; 
            if (!file) {
                return res.status(400).json({ success: false, message: 'No file uploaded' });
            }
            const fileSize = calculateFileSize(file);
            const user = req.currentUser;
            const maxStorage = user.has_membership ? 30 * 1024 : 300; //Weekly limit of 30GB for members, 300MB for non-members
            if (user.storage_count + fileSize > maxStorage) {
                if (process.env.NODE_ENV === 'production') {
                    const fileName = GenerateFileName(file, 'feed-image');
                    await DeleteFromS3(`feed-images/${fileName}`);
                } else {
                    fs.unlinkSync(file.path);
                }
                return res.status(413).json({ success: false, message: `Weekly limit of ${maxStorage}MB exceeded` });
            }
            let newPhotoPath;
                if (process.env.NODE_ENV === 'production') {
                    const fileName = GenerateFileName(file, 'feed-image');
                    const s3Key = `feed-images/${fileName}`;
                    await UploadToS3(s3Key, file.buffer, file.mimetype);
                    newPhotoPath = `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
                } else {
                const fileName = GenerateFileName(file, 'feed-image');
                const localPath = path.join(mediaDir, fileName);
                if (file.path !== localPath) {
                    fs.copyFileSync(file.path, localPath);
                }
                newPhotoPath = "/" + path.join('media', 'feed_images', fileName).replace(/\\/g, "/");
            }
            const feed = await Feeds.findOne({ where: { feed_id } });
            //Delete old photo if not default
            if (feed.feed_photo && !defaultImages.includes(feed.feed_photo)) {
                if (feed.feed_photo.startsWith('http')) {
                    if (feed.feed_photo.includes(process.env.CLOUDFRONT_DOMAIN)) {
                        const url = new URL(feed.feed_photo);
                        const s3Key = url.pathname.replace(/^\/+/, '');
                        await DeleteFromS3(s3Key);
                    }
                } else {
                    const oldPath = path.join(process.cwd(), feed.feed_photo);
                    if (fs.existsSync(oldPath)) {
                        fs.unlinkSync(oldPath);
                    }
                }
            }
            user.storage_count += fileSize;
            await user.save();
            feed.feed_photo = newPhotoPath;
            await feed.save();
            return res.status(200).json({ success: true, newPhotoPath });
        } catch (error) {
            console.error(new Date().toISOString(), '/update_feed_photo error:', error);
            if (req.file) {
                try {
                    if (process.env.NODE_ENV === 'production') {
                        const fileName = GenerateFileName(req.file, 'feed-image');
                        await DeleteFromS3(`feed-images/${fileName}`);
                    } else if (req.file.path) {
                        fs.unlinkSync(req.file.path);
                    }
                } catch (cleanupErr) {
                    console.error(new Date().toISOString(), 'Failed to cleanup file:', cleanupErr);
                }
            }
            res.status(500).json({ success: false, message: 'Failed to update photo' });
        }
    });
});

router.post('/unfollow_feed', higherLimiter, authenticateCheck, async (req, res) => {
    try {
        const { followerId, followedFeedId } = req.body;
        await Followers.destroy({
            where: { follower_id: followerId, feed_id: followedFeedId }
        });
        const feed = await Feeds.findByPk(followedFeedId);
        await feed.decrement('follower_count');
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/unfollow_feed error:', error);
        res.status(500).json({ success: false, message: 'Failed to unfollow feed' });
    }
});

export const feedChatChannelSocket = (socket) => {
    socket.on('join_channel', (channel_id) => {
        socket.join(channel_id);
    });
    socket.on('leave_channel', (channel_id) => {
        socket.leave(channel_id);
    });
    socket.on('delete_feed_message', async (data) => {
        try {
            const { message_id, channel_id } = data;
            //Find message first to check for media
            const message = await FeedChannelMessages.findOne({ where: { message_id } });
            if (message?.media && Array.isArray(message.media)) {
                //Delete media from S3 in production
                if (process.env.NODE_ENV === 'production') {
                    for (const mediaItem of message.media) {
                        try {
                            const url = new URL(mediaItem.url);
                            const s3Key = url.pathname.slice(1); //Remove leading slash
                            await DeleteFromS3(s3Key);
                        } catch (mediaError) {
                            console.error('Error deleting media from S3:', mediaError);
                        }
                    }
                } else {
                    //Delete from local filesystem in development
                    for (const mediaItem of message.media) {
                        try {
                            const localPath = path.join(__dirname, '..', mediaItem.url);
                            if (fs.existsSync(localPath)) {
                                fs.unlinkSync(localPath);
                            }
                        } catch (mediaError) {
                            console.error('Error deleting media from filesystem:', mediaError);
                        }
                    }
                }
            }
            await FeedChannelMessages.destroy({ where: { message_id } });
            socket.to(channel_id).emit('delete_feed_message', { message_id });
        } catch (error) {
            console.error('delete_feed_message error:', error);
            socket.emit('error_message', { error: 'Failed to delete message' });
        }
    });
    socket.on('edit_feed_message', async (data) => {
        try {
            const { message_id, content, channel_id } = data;
            const validation = ValidateTextInput(content, 1, 1000, false);
            if (!validation.valid) {
                socket.emit('error_message', { error: validation.error });
                return;
            }
            await FeedChannelMessages.update(
                { content: content, updated_at: new Date() },
                { where: { message_id } }
            );
            const updatedMessage = await FeedChannelMessages.findOne({
                where: { message_id },
                include: [{ model: Feeds }]
            });
            //Parse media if it's a string
            const messageData = updatedMessage.toJSON();
            if (messageData.media && typeof messageData.media === 'string') {
                try {
                    messageData.media = JSON.parse(messageData.media);
                } catch (e) {
                    console.error('Failed to parse media JSON:', e);
                    messageData.media = null;
                }
            }
            socket.to(channel_id).emit('message_edited', messageData);
            socket.emit('message_edited', messageData);
        } catch (error) {
            console.error(new Date().toISOString(), 'edit_feed_message error:', error);
            socket.emit('error_message', { error: 'Failed to edit message' });
        }
    });
    socket.on('send_feed_message', async (message) => {
        try {
            //Allow empty content if media is present
            const hasMedia = message.media && Array.isArray(message.media) && message.media.length > 0;
            const hasContent = message.content && message.content.trim().length > 0;
            if (!hasContent && !hasMedia) {
                socket.emit('error_message', { error: 'Message must have content or media' });
                return;
            }
            if (hasContent && message.content.length > 1000) {
                socket.emit('error_message', { error: 'Message too long' });
                return;
            }
            //Check if sender is a follower of the feed
            const channel = await FeedChannels.findByPk(message.channel_id);
            if (!channel) {
                socket.emit('error_message', { error: 'Channel not found' });
                return;
            }
            const isFollower = await Followers.findOne({
                where: {
                    follower_id: message.sender_id,
                    feed_id: channel.feed_id
                }
            });
            if (!isFollower) {
                socket.emit('error_message', { error: 'Only followers can send messages' });
                return;
            }
            const newMessage = await FeedChannelMessages.create({
                message_id: message.message_id,
                content: hasContent ? message.content : '',
                channel_id: message.channel_id,
                sender_id: message.sender_id,
                media: message.media || null,
            });
            //Fetch the message with sender info to match the format from GET endpoint
            const messageWithSender = await FeedChannelMessages.findOne({
                where: { message_id: newMessage.message_id },
                include: [{ model: Feeds }]
            });
            await FeedChannels.update(
                { updated_at: new Date() },
                { where: { channel_id: message.channel_id } }
            );
            //Parse media if it's a string
            const messageData = messageWithSender.toJSON();
            if (messageData.media && typeof messageData.media === 'string') {
                try {
                    messageData.media = JSON.parse(messageData.media);
                } catch (error) {
                    console.error('Failed to parse media JSON:', error);
                    messageData.media = null;
                }
            }
            socket.emit('channel_message_confirmed', messageData);
            socket.to(message.channel_id).emit('channel_message_confirmed', messageData);
        } catch (error) {
            console.error(new Date().toISOString(), 'Error handling feed message:', error);
        }
    });
};

export default router;
