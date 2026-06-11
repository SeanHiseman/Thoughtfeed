import authenticateCheck from '../functions/checks/authenticateCheck.js';
import cron from 'node-cron';
import dotenv from 'dotenv';
import { Feeds, UserSubjectXP, Users } from '../models/relationships.js';
import { Op } from 'sequelize';
import { Router } from 'express';
import { standardLimiter, higherLimiter } from '../functions/checks/limiters.js';
import Stripe from 'stripe';
import { ValidateEmail } from '../functions/validateEmail.js';
import { ValidateTextInput } from '../functions/validateTextInput.js';

dotenv.config();
const router = Router();
const isDevelopment = process.env.NODE_ENV !== 'production';
const stripeConfig = {
    secretKey: isDevelopment 
        ? process.env.STRIPE_TEST_SECRET_KEY 
        : process.env.STRIPE_SECRET_KEY,
    publishableKey: isDevelopment 
        ? process.env.STRIPE_TEST_PUBLISHABLE_KEY 
        : process.env.STRIPE_PUBLISHABLE_KEY,
    monthlyPriceId: isDevelopment 
        ? process.env.STRIPE_MONTHLY_TEST_PRICE_ID 
        : process.env.STRIPE_MONTHLY_PRICE_ID,
    yearlyPriceId: isDevelopment 
        ? process.env.STRIPE_YEARLY_TEST_PRICE_ID 
        : process.env.STRIPE_YEARLY_PRICE_ID
};

const stripe = new Stripe(stripeConfig.secretKey);

router.post('/change_email', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { email, userId } = req.body;
        const emailCheck = ValidateEmail(email);
        if (!emailCheck.valid) {
            return res.status(400).json({ message: emailCheck.error });
        }
        const existingEmail = await Users.findOne({ where: { email } });
        if (existingEmail) {
            return res.status(409).json({ success: false, error: 'Email already in use' });
        }
        const user = await Users.findOne({ where: { user_id: userId } });
        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }
        const verificationToken = generateVerificationToken(userId, email);
        const verificationTokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await user.update({
            verification_token: verificationToken,
            verification_token_expires: verificationTokenExpires
        });
        try {
            await sendEmailChangeVerification(email, user.username, verificationToken, user.email);
            res.status(200).json({ success: true, message: 'Verification email sent to your new email address' });
        } catch (emailError) {
            res.status(500).json({ success: false, error: 'Failed to send verification email' });
        }
    } catch (error) {
        console.error(new Date().toISOString(), '/change_email error:', error);
        res.status(500).json({ success: false, message: 'Error changing email' });
    }
});

router.post('/change_theme', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const userId = req.session?.user_id;
        let { theme } = req.body;
        if (typeof theme === 'object') {
            theme = JSON.stringify(theme);
        }
        await Users.update({ theme: theme }, { where: { user_id: userId } });
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/change_theme error:', error);
        res.status(500).json({ success: false, message: 'Error changing theme' });
    }
});

router.post('/change_lesson_settings', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const userId = req.session?.user_id;
        const { lessonSettings } = req.body;
        if (!lessonSettings || typeof lessonSettings !== 'object') {
            return res.status(400).json({ success: false, message: 'Invalid settings' });
        }
        await Users.update({ lesson_settings: lessonSettings }, { where: { user_id: userId } });
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/change_lesson_settings error:', error);
        res.status(500).json({ success: false, message: 'Error saving lesson settings' });
    }
});

router.post('/change_username', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { feed_id, newName, user_id } = req.body;
        const usernameCheck = ValidateTextInput(newName, 3, 32);
        if (!usernameCheck.valid) {
            return res.status(400).json({ message: usernameCheck.error });
        }
        const trimmedName = newName.trim();
        const user = await Users.findOne({ where: { user_id } });
        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }
        if (user.username === trimmedName) {
            return res.status(200).json({ success: true, message: 'Name is unchanged' });
        }
        const existingUser = await Users.findOne({
            where: { username: { [Op.like]: trimmedName } }
        });
        if (existingUser && existingUser.user_id !== user_id) {
            return res.status(409).json({ success: false, message: 'Username already in use' });
        }
        const feed = await Feeds.findOne({ where: { feed_id } });
        if (!feed || !user) {
            return res.status(404).json({ success: false, error: 'Feed or user not found' });
        }
        feed.feed_name = newName.trim();
        user.username = newName.trim();
        await feed.save();
        await user.save();
        res.status(200).json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/change_username error:', error);
        res.status(500).json({ success: false, error: 'Failed to update username' });
    }
});

router.post('/create_checkout_session', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const { planType } = req.body;
        console.log('Creating checkout session for planType:', planType);
        const userId = req.session?.user_id;
        const userEmail = req.session?.email;  
        console.log('Checkout session userId:', userId);
        console.log('Checkout session userEmail:', userEmail);
        const priceId = planType === 'yearly'
            ? stripeConfig.yearlyPriceId
            : stripeConfig.monthlyPriceId;
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            mode: 'subscription',
            line_items: [{
                price: priceId,
                quantity: 1,
            }],
            success_url: `${process.env.FRONTEND_URL}/settings/${req.session.username}/membership`,
            cancel_url: `${process.env.FRONTEND_URL}/settings/${req.session.username}/membership`,
            metadata: { userId: userId.toString() },
            customer_email: userEmail,
        });
        console.log('checkout session:', session);
        res.status(200).json({ success: true, url: session.url });
    } catch (error) {
        console.error(new Date().toISOString(), '/create_checkout_session error:', error);
        res.status(500).json({ error: 'Failed to create checkout session' });
    }
});

router.post('/cancel_subscription', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const userId = req.session?.user_id;
        console.log('Cancelling subscription for userId:', userId);
        const user = await Users.findOne({
            where: { user_id: userId },
            attributes: ['stripe_subscription_id']
        });
        console.log('User found:', user);
        if (!user?.stripe_subscription_id) {
            return res.status(400).json({ 
                success: false, 
                error: 'No active subscription found' 
            });
        }
        await stripe.subscriptions.update(user.stripe_subscription_id, {
            cancel_at_period_end: true
        });
        res.status(200).json({ success: true, message: 'Subscription will be cancelled at the end of the billing period' });
    } catch (error) {
        console.error(new Date().toISOString(), '/cancel_subscription error:', error);
        res.status(500).json({ success: false, error: 'Failed to cancel subscription' });
    }
});

router.get('/subscription_status', standardLimiter, authenticateCheck, async (req, res) => {
    try {
        const userId = req.session?.user_id;
        const user = await Users.findOne({
            where: { user_id: userId },
            attributes: ['has_membership', 'stripe_subscription_id', 'subscription_expires_at']
        });
        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }
        let subscriptionDetails = null;
        if (user.stripe_subscription_id) {
            try {
                subscriptionDetails = await stripe.subscriptions.retrieve(
                    user.stripe_subscription_id
                );
            } catch (stripeError) {
                console.error(new Date().toISOString(), 'Error fetching subscription from Stripe:', stripeError);
                if (stripeError.code === 'resource_missing') {
                    await Users.update({
                        stripe_subscription_id: null,
                        has_membership: false
                    }, {
                        where: { user_id: userId }
                    });
                }
            }
        }
        res.status(200).json({
            has_membership: user.has_membership,
            expires_at: user.subscription_expires_at,
            subscription: subscriptionDetails ? {
                status: subscriptionDetails.status,
                current_period_end: subscriptionDetails.current_period_end,
                cancel_at_period_end: subscriptionDetails.cancel_at_period_end,
                cancel_at: subscriptionDetails.cancel_at,
                canceled_at: subscriptionDetails.canceled_at
            } : null
        });
    } catch (error) {
        console.error(new Date().toISOString(), '/subscription_status error:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch subscription status' });
    }
});

//Check for expired subscriptions (runs every day at midnight)
cron.schedule('0 0 * * *', async () => { 
    try {
        const now = new Date();
        const expiredUsers = await Users.findAll({
            where: {
                has_membership: true,
                subscription_expires_at: {
                    [Op.lt]: now
                }
            }
        });
        for (const user of expiredUsers) {
            let shouldDeactivate = true;
            if (user.stripe_subscription_id) {
                try {
                    const subscription = await stripe.subscriptions.retrieve(user.stripe_subscription_id);
                    if (subscription.status === 'active') {
                        const newExpirationDate = new Date(subscription.current_period_end * 1000);
                        await Users.update({ 
                            subscription_expires_at: newExpirationDate,
                            updated_at: new Date()
                        }, { 
                            where: { user_id: user.user_id } 
                        });
                        shouldDeactivate = false;
                        console.log(`Updated expiration for user ${user.user_id} to ${newExpirationDate}`);
                    }
                } catch (stripeError) {
                    console.log(`Stripe subscription ${user.stripe_subscription_id} not found or error occurred`);
                }
            }
            if (shouldDeactivate) {
                await Users.update({ 
                    has_membership: false,
                    stripe_subscription_id: null,
                    subscription_expires_at: null,
                    updated_at: new Date()
                }, { 
                    where: { user_id: user.user_id } 
                });
                console.log(`Deactivated expired membership for user ${user.user_id}`);
            }
        }
        if (expiredUsers.length > 0) {
            console.log(`Processed ${expiredUsers.length} expired subscriptions`);
        }
    } catch (error) {
        console.error(new Date().toISOString(), 'Error in subscription expiration check:', error);
    }
});

const buildXPStats = async (userId, { includePrivate = true } = {}) => {
    const user = await Users.findOne({ where: { user_id: userId }, attributes: ['total_xp', 'level'] });
    if (!user) return null;
    const totalXp = user.total_xp || 0;
    const level = user.level || 1;
    const xpForLevel = (level - 1) * (level - 1) * 25;
    const xpForNextLevel = level * level * 25;
    const subjectRows = await UserSubjectXP.findAll({
        where: { user_id: userId },
        order: [['xp', 'DESC']]
    });
    // Fetch feeds separately to avoid cross-collation JOIN errors
    const feedIds = subjectRows.map(r => r.feed_id).filter(Boolean);
    const feedRows = feedIds.length
        ? await Feeds.findAll({
            where: {
                feed_id: feedIds,
                ...(includePrivate ? {} : { type: 'public' })
            },
            attributes: ['feed_id', 'feed_name', 'feed_photo']
        })
        : [];
    const feedMap = Object.fromEntries(feedRows.map(f => [f.feed_id, f]));
    const subjects = subjectRows
        .filter(row => feedMap[row.feed_id])
        .map(row => ({
        feed_id: row.feed_id,
        feed_name: feedMap[row.feed_id]?.feed_name || null,
        feed_photo: feedMap[row.feed_id]?.feed_photo || null,
        xp: row.xp
    }));
    return { totalXp, level, xpForLevel, xpForNextLevel, subjects };
};

// Returns XP stats for the authenticated user (own profile)
router.get('/my_xp_stats', authenticateCheck, standardLimiter, async (req, res) => {
    try {
        const stats = await buildXPStats(req.session.user_id, { includePrivate: true });
        if (!stats) return res.status(404).json({ success: false });
        res.json({ success: true, ...stats });
    } catch (error) {
        console.error(new Date().toISOString(), '/my_xp_stats error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Returns XP stats for any user by their feed name. Public endpoint.
router.get('/xp_stats/:feedName', standardLimiter, async (req, res) => {
    try {
        const feed = await Feeds.findOne({ where: { feed_name: req.params.feedName, is_group: false }, attributes: ['feed_owner'] });
        if (!feed) return res.status(404).json({ success: false, message: 'User not found' });
        const stats = await buildXPStats(feed.feed_owner, { includePrivate: req.session?.user_id === feed.feed_owner });
        if (!stats) return res.status(404).json({ success: false });
        res.json({ success: true, ...stats });
    } catch (error) {
        console.error(new Date().toISOString(), '/xp_stats error:', error);
        res.status(500).json({ success: false });
    }
});

export default router;
