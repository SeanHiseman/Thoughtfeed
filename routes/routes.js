import { ApplyAlgorithm } from '../custom_algorithms/applyAlgorithm.js';
import authenticateCheck from '../functions/checks/authenticateCheck.js';
import ConnectCheck from '../functions/checks/connectCheck.js';
import { ConnectRequests, Feedback, Feeds, FeedChannels, FollowRequests, PostVotes } from '../models/relationships.js';
import dotenv from 'dotenv';
import FollowerCheck from '../functions/checks/followerCheck.js';
import fs from 'fs';
import multer from 'multer';
import { Op } from 'sequelize';
import OpenAI, { toFile } from 'openai';
import os from 'os';
import path from 'path';
import { Router } from 'express';
import Sequelize from 'sequelize';
import { standardLimiter } from '../functions/checks/limiters.js';
import { v4 } from 'uuid';
import { ValidateTextInput } from '../functions/validateTextInput.js';

dotenv.config();
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const router = Router();

router.post('/feedback', standardLimiter, authenticateCheck, async (req, res) => {
	try {
		const { isDeletion, message, userId } = req.body;
		const messageCheck = ValidateTextInput(message, 10, 5000, false);
		if (!messageCheck.valid) {
			return res.status(400).json({ message: messageCheck.error });
		}
		await Feedback.create({
            is_deletion: isDeletion, //Users leave feedback upon deleting account
			message,
            user_id: userId,
		});
		return res.status(200).json({ success: true, message: 'Feedback submitted. Thank you.' });
	} catch (error) {
        console.error(new Date().toISOString(), '/feedback error:', error);
		return res.status(500).json({ message: 'Failed to submit feedback.' });
	}
});

//Searches posts and feeds together
router.post('/search', standardLimiter, async (req, res) => { 
    try {
        const { keyword, limit = 50, feedOffset = 0, postOffset = 0 } = req.body;
        const trimmedKeyword = (keyword || '').trim();
        if (!trimmedKeyword) {
			return res.status(400).json({ success: false, message: 'Please enter a search term.' });
		}
        const userId = req.session.user_id || null;
        const searcherId = req.session.viewer_id || null;
        const feeds = await Feeds.findAll({
            where: Sequelize.literal(
                `MATCH (feed_name, description) AGAINST (${Feeds.sequelize.escape(keyword)} IN NATURAL LANGUAGE MODE)`
            ),
            limit,
            offset: feedOffset
        });
        const feedData = await Promise.all(feeds.map(async (feed) => {
            const feedJSON = feed.toJSON();
            const response = {
                ...feedJSON,
                isAdmin: false,
                isMod: false,
                isFollower: false,
            };
            const followStatus = await FollowerCheck(searcherId, feed.feed_id);
            response.isAdmin = followStatus?.isAdmin || false;
            response.isMod = followStatus?.isMod || false;
            response.isFollower = followStatus?.following || false;
            if (!feed.is_group && searcherId) { //Can only send connect requests to individuals
                const [connectStatus, connectRequest] = await Promise.all([
                    ConnectCheck(searcherId, feed.feed_id),
                    ConnectRequests.findOne({
                        where: {
                            [Op.or]: [
                                { sender_id: searcherId, receiver_id: feed.feed_id },
                                { sender_id: feed.feed_id, receiver_id: searcherId }
                            ]
                        }
                    })
                ]);
                response.isConnected = connectStatus?.connected || false;
                response.connectRequest = connectRequest || null;
            }
            if (feed.type === 'private' && searcherId) {
                const followRequest = await FollowRequests.findOne({
                    where: { sender_id: searcherId, receiver_id: feed.feed_id }
                });
                response.followRequest = followRequest || null;
            }
            return response;
        }));
        const includeOptions = [{
            model: Feeds,
            as: 'poster',
        }, {
            model: FeedChannels,
            as: 'parentChannel',
            attributes: ['channel_id', 'channel_name'],
            include: [{ model: Feeds, required: false }],
            required: false
        }, {
            model: PostVotes,
            as: 'votes',
            attributes: ['upvotes', 'downvotes']
        }];
        const algorithmResult = await ApplyAlgorithm({
            locationId: 'search',
            feedId: null,
            includeOptions: includeOptions,
            isMain: 'false',
            limit: limit,
            offset: postOffset,
            userId: userId,
            viewerId: searcherId,
            keyword: keyword
        });
        res.status(200).json({ 
            feeds: feedData, 
            posts: algorithmResult.posts, 
            status: algorithmResult.status, 
            message: algorithmResult.message, 
            success: true 
        });
    } catch (error) {
        console.error(new Date().toISOString(), '/search error:', error);
        res.status(500).json({ success: false });
    }
});

//Configure multer for voice file uploads
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 25 * 1024 * 1024 //25MB limit for OpenAI Whisper
    }
});

router.post('/transcribe_voice', authenticateCheck, upload.single('audio'), async (req, res) => {
    let tempFilePath = null;
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'No audio file provided.' });
        }
        //OpenAI Whisper requires a file, so we save the buffer temporarily
        const tempDir = os.tmpdir();
        const fileExtension = path.extname(req.file.originalname) || '.webm';
        tempFilePath = path.join(tempDir, `${v4()}${fileExtension}`);
        //Write buffer to temporary file
        await fs.promises.writeFile(tempFilePath, req.file.buffer);
        //Convert to a File object compatible with older Node versions
        const fileBuffer = await fs.promises.readFile(tempFilePath);
        const audioFile = await toFile(fileBuffer, `audio${fileExtension}`);
        //Transcribe using OpenAI Whisper
        const transcription = await openai.audio.transcriptions.create({ //Autodetects language
            file: audioFile,
            model: 'whisper-1',
            response_format: 'text'
        });
        res.status(200).json({ success: true, transcription: transcription });
    } catch (error) {
        console.error(new Date().toISOString(), '/transcribe_voice error:', error);
        //Handle specific OpenAI errors
        if (error.code === 'invalid_file_format') {
            return res.status(400).json({
                success: false,
                message: 'Invalid audio format. Please use a supported format.'
            });
        }
        res.status(500).json({ success: false, message: 'Failed to transcribe audio. Please try again.' });
    } finally {
        //Clean up temporary file
        if (tempFilePath) {
            try {
                await fs.promises.unlink(tempFilePath);
            } catch (cleanupError) {
                console.error('Failed to delete temp file:', cleanupError);
            }
        }
    }
});

export default router;