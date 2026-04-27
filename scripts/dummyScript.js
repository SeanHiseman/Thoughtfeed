// Dummy data seed script
// Creates test users with randomised follows and upvotes for development/testing.
//
// Usage (from the project root):
//   node scripts/dummyScript.js [--users=N]
//
// Examples:
//   node scripts/dummyScript.js              # creates 20 users (default)
//   node scripts/dummyScript.js --users=50   # creates 50 users
//
// Requires a running MySQL database and a populated .env file.
// Users are created with email_verified=true so no email confirmation is needed.
// All generated emails use the @seedtest.example domain and are safe to ignore.

import { hash } from 'bcrypt';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { Feeds, FeedChannels, Followers, SavedPostChannels } from '../models/feeds.js';
import { Posts, PostVotes } from '../models/content.js';
import randomFeedColor from '../functions/randomFeedColor.js';
import { Users } from '../models/users.js';
import sequelize from '../databaseSetup.js';
import { v4 } from 'uuid';

dotenv.config();

const args = Object.fromEntries(
    process.argv.slice(2)
        .filter(a => a.startsWith('--'))
        .map(a => a.slice(2).split('='))
);
const USER_COUNT = args.users ? parseInt(args.users, 10) : 20;
if (isNaN(USER_COUNT) || USER_COUNT < 1) {
    console.error('--users must be a positive integer');
    process.exit(1);
}

const FEEDS_TO_FOLLOW = 20;
const POSTS_TO_UPVOTE = 100;

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function randomPastDate() {
    return new Date(Date.now() - Math.floor(Math.random() * THIRTY_DAYS_MS));
}

const FIRST_NAMES = [
    'aaron', 'ada', 'adam', 'aiden', 'alex', 'alice', 'amber', 'amelia', 'ana', 'anna',
    'aria', 'ariel', 'arthur', 'ash', 'ava', 'ben', 'bianca', 'blake', 'bria', 'caleb',
    'cam', 'cara', 'carlos', 'casey', 'chloe', 'chris', 'claire', 'cole', 'dana', 'daniel',
    'dani', 'dawn', 'dean', 'drew', 'dylan', 'elena', 'eli', 'eliot', 'ella', 'emily',
    'emma', 'eric', 'eva', 'evan', 'faith', 'felix', 'finn', 'fiona', 'frank', 'freya',
    'gabriel', 'gem', 'grace', 'greta', 'hana', 'harper', 'hayden', 'holly', 'hugo', 'hunter',
    'ian', 'ida', 'iris', 'ivan', 'ivy', 'jack', 'jade', 'jake', 'jamie', 'jasmine',
    'jay', 'jess', 'jo', 'joel', 'jordan', 'jose', 'josh', 'jules', 'julia', 'june',
    'kai', 'kate', 'kieran', 'kit', 'lana', 'lara', 'laura', 'lea', 'leo', 'liam',
    'lily', 'logan', 'lola', 'luna', 'lyra', 'marc', 'maria', 'matt', 'max', 'maya',
    'mia', 'miles', 'milo', 'mira', 'morgan', 'nadia', 'nat', 'nina', 'noah', 'nora',
    'oliver', 'omar', 'paige', 'paul', 'petra', 'phoebe', 'quinn', 'rafael', 'reese', 'rex',
    'riley', 'river', 'robin', 'rose', 'rowan', 'ruby', 'ryan', 'sage', 'sam', 'sara',
    'scout', 'sean', 'skye', 'skylar', 'sloane', 'sofia', 'sol', 'stella', 'tai', 'tara',
    'taylor', 'teo', 'theo', 'tia', 'tom', 'val', 'vera', 'victor', 'will', 'zoe',
];

const LAST_NAMES = [
    'abbott', 'acosta', 'adler', 'allen', 'andersen', 'archer', 'armstrong', 'ashby', 'atkins', 'austin',
    'bailey', 'baker', 'baldwin', 'banks', 'barnett', 'barry', 'barton', 'bass', 'bell', 'bishop',
    'black', 'bloom', 'bolt', 'booth', 'boyd', 'brady', 'brand', 'brennan', 'briggs', 'brooks',
    'brown', 'burns', 'butler', 'byrne', 'caldwell', 'callahan', 'campbell', 'carr', 'carter', 'casey',
    'castillo', 'chang', 'chen', 'cho', 'clark', 'clay', 'cole', 'coleman', 'collins', 'cook',
    'cooper', 'cox', 'craig', 'crane', 'cross', 'cruz', 'curtis', 'daley', 'dalton', 'dash',
    'davidson', 'davis', 'day', 'dean', 'diaz', 'dixon', 'doyle', 'dunn', 'edwards', 'elliot',
    'ellis', 'evans', 'falk', 'farrell', 'fields', 'fisher', 'fletcher', 'flores', 'ford', 'foster',
    'fox', 'fraser', 'freeman', 'frost', 'fuller', 'garcia', 'gardner', 'garrett', 'gates', 'gould',
    'graham', 'grant', 'graves', 'gray', 'green', 'griffin', 'grove', 'hall', 'hamilton', 'hammond',
    'hardy', 'harris', 'hart', 'harvey', 'hayes', 'hill', 'holt', 'hooper', 'horn', 'howard',
    'hunt', 'hunter', 'ibrahim', 'ingram', 'james', 'jenkins', 'jensen', 'jones', 'jordan', 'kane',
    'kapoor', 'kelly', 'kent', 'khan', 'kim', 'king', 'knight', 'lake', 'lane', 'larsen',
    'lawson', 'lee', 'lewis', 'lin', 'long', 'lowe', 'lynch', 'marsh', 'mason', 'matthews',
    'maxwell', 'mcallister', 'mckay', 'mills', 'mitchell', 'moon', 'moore', 'morgan', 'morris', 'moss',
    'murphy', 'murray', 'nash', 'neal', 'nelson', 'newman', 'nguyen', 'nichols', 'noble', 'norris',
    'oconnor', 'oliver', 'orr', 'owen', 'page', 'palmer', 'park', 'patel', 'payne', 'pearce',
    'perry', 'peters', 'pierce', 'price', 'quinn', 'ray', 'reed', 'reeves', 'reid', 'reynolds',
    'rhodes', 'rice', 'riley', 'robbins', 'roberts', 'robinson', 'rogers', 'ross', 'ryan', 'santos',
    'scott', 'sharma', 'shaw', 'shepherd', 'silva', 'simon', 'singh', 'smith', 'spencer', 'steel',
    'stone', 'sullivan', 'summers', 'taylor', 'thomas', 'thompson', 'thornton', 'todd', 'turner', 'tyler',
    'underwood', 'vance', 'wade', 'walker', 'wallace', 'walsh', 'ward', 'warren', 'watson', 'webb',
    'west', 'white', 'wilde', 'wilkins', 'williams', 'wilson', 'wolf', 'wood', 'wright', 'young',
];

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function randomUsername() {
    const first = pick(FIRST_NAMES);
    const last = pick(LAST_NAMES);
    const num2 = () => Math.floor(Math.random() * 99) + 1;
    const num4 = () => 1970 + Math.floor(Math.random() * 36); // birth year feel
    const num3 = () => Math.floor(Math.random() * 999) + 1;
    const roll = Math.random();

    if (roll < 0.18) return `${first}_${last}`;                         // maya_chen
    if (roll < 0.30) return `${first}.${last}`;                         // maya.chen
    if (roll < 0.40) return `${first}${last}`;                          // mayachen
    if (roll < 0.48) return `${first}_${last}${num2()}`;                // maya_chen7
    if (roll < 0.54) return `${first}${last}${num2()}`;                 // mayachen42
    if (roll < 0.60) return `${first}${num2()}`;                        // maya91
    if (roll < 0.64) return `${first}_${num4()}`;                       // maya_1994
    if (roll < 0.68) return `${last}_${first}`;                         // chen_maya
    if (roll < 0.72) return `${first[0]}${last}`;                       // mchen
    if (roll < 0.76) return `${first[0]}_${last}`;                      // m_chen
    if (roll < 0.80) return `${first[0]}${last}${num2()}`;              // mchen17
    if (roll < 0.83) return `${first}${last[0]}`;                       // mayac
    if (roll < 0.86) return `its${first}`;                              // itsmaya
    if (roll < 0.89) return `the${first}`;                              // themaya
    if (roll < 0.92) return `${first}hq`;                               // mayahq
    if (roll < 0.95) return `${first}_${pick(LAST_NAMES)}${num3()}`;    // maya_ross201
    return `${first}${last}${num4()}`;                                   // mayachen1998
}

function pickRandom(arr, n) {
    const copy = [...arr];
    const results = [];
    for (let i = 0; i < Math.min(n, copy.length); i++) {
        const idx = Math.floor(Math.random() * (copy.length - i));
        results.push(copy[idx]);
        copy[idx] = copy[copy.length - i - 1];
    }
    return results;
}

async function createUser(_index, transaction) {
    const user_id = v4();
    const feed_id = v4();
    const channel_id = v4();
    let username = randomUsername();
    while (await Users.findOne({ where: { username } })) {
        username = randomUsername();
    }
    const email = `${crypto.randomBytes(12).toString('hex')}@seedtest.example`;
    const password = await hash(crypto.randomBytes(16).toString('hex'), 10);
    const createdAt = randomPastDate();
    const lastActive = randomPastDate();

    await Users.create({
        email,
        user_id,
        username,
        password,
        created_at: createdAt,
        updated_at: createdAt,
        last_active_at: lastActive,
        email_verified: true,
        has_membership: false,
    }, { transaction });

    await Feeds.create({
        feed_id,
        feed_name: username,
        description: '',
        feed_photo: randomFeedColor(),
        type: 'public',
        is_group: false,
        feed_owner: user_id,
    }, { transaction });

    await FeedChannels.create({
        channel_id,
        channel_name: 'Main',
        feed_id,
        is_chat: false,
    }, { transaction });

    await SavedPostChannels.create({
        channel_id: v4(),
        saver_id: feed_id,
        channel_name: 'Main',
        display_order: 0,
    }, { transaction });

    return { user_id, feed_id, username };
}

async function followFeeds(feed_id, subjectFeeds, transaction) {
    const toFollow = pickRandom(subjectFeeds, FEEDS_TO_FOLLOW);

    for (const subject of toFollow) {
        if (subject.feed_id === feed_id) continue;
        await Followers.create({
            follow_id: v4(),
            follower_id: feed_id,
            feed_id: subject.feed_id,
        }, { transaction });
        await subject.increment('follower_count', { transaction });
    }
}

async function upvotePosts(feed_id, posts, transaction) {
    const toUpvote = pickRandom(posts, POSTS_TO_UPVOTE);

    for (const post of toUpvote) {
        await PostVotes.create({
            vote_id: v4(),
            post_id: post.post_id,
            voter_id: feed_id,
            upvotes: 1,
            downvotes: 0,
        }, { transaction });
        await post.increment('upvotes', { transaction });
    }
}

async function seed() {
    try {
        await sequelize.authenticate();
        console.log('Connected to database.');

        const subjectFeeds = await Feeds.findAll({ where: { is_group: true } });
        const posts = await Posts.findAll({ where: { is_private: false }, limit: 500 });

        if (subjectFeeds.length === 0) console.warn('Warning: no subject feeds found — users will not follow anything.');
        if (posts.length === 0) console.warn('Warning: no posts found — users will not upvote anything.');

        const users = [];

        for (let i = 1; i <= USER_COUNT; i++) {
            const transaction = await sequelize.transaction();
            try {
                const user = await createUser(i, transaction);

                if (subjectFeeds.length > 0) {
                    await followFeeds(user.feed_id, subjectFeeds, transaction);
                }

                if (posts.length > 0) {
                    await upvotePosts(user.feed_id, posts, transaction);
                }

                await transaction.commit();
                users.push(user);
                console.log(`Created user ${i}/${USER_COUNT}: ${user.username}`);
            } catch (err) {
                await transaction.rollback();
                console.error(`Failed to create user ${i}:`, err.message);
            }
        }

        console.log(`\nDone. Created ${users.length} test users.`);
        console.log('Usernames:', users.map(u => u.username).join(', '));
    } catch (err) {
        console.error('Seed failed:', err);
    } finally {
        await sequelize.close();
    }
}

seed();
