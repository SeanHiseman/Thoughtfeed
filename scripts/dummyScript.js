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
import { KnowledgeNodes } from '../models/relationships.js';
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
const POSTS_TO_UPVOTE = 30;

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

const ADJECTIVES = [
    'ancient', 'arctic', 'atomic', 'autumn', 'bare', 'bitter', 'blazing', 'blind', 'blue', 'bold',
    'broken', 'calm', 'cardinal', 'clever', 'coastal', 'cold', 'cosmic', 'crimson', 'crystal', 'curious',
    'daily', 'dark', 'dawn', 'dead', 'deep', 'digital', 'dim', 'distant', 'double', 'drifting',
    'dry', 'dusk', 'dusty', 'early', 'east', 'electric', 'empty', 'endless', 'faint', 'falling',
    'far', 'fast', 'feral', 'final', 'first', 'flat', 'floating', 'foggy', 'frosty', 'frozen',
    'gentle', 'ghost', 'golden', 'grand', 'green', 'grey', 'grim', 'half', 'hidden', 'hollow',
    'honest', 'humid', 'hungry', 'icy', 'idle', 'inland', 'inner', 'invisible', 'iron', 'jade',
    'keen', 'kind', 'known', 'large', 'last', 'late', 'lazy', 'lean', 'left', 'light',
    'local', 'lone', 'long', 'loose', 'lost', 'loud', 'low', 'lunar', 'mad', 'marble',
    'mild', 'minor', 'misty', 'modern', 'narrow', 'neat', 'neon', 'new', 'next', 'night',
    'noble', 'north', 'odd', 'old', 'open', 'outer', 'pale', 'plain', 'polar', 'prime',
    'pure', 'quick', 'quiet', 'raw', 'real', 'red', 'remote', 'rogue', 'rough', 'round',
    'rural', 'rusty', 'sad', 'sharp', 'silent', 'silver', 'simple', 'slow', 'small', 'smart',
    'smooth', 'soft', 'solar', 'solid', 'sombre', 'south', 'spare', 'stale', 'static', 'steady',
    'steep', 'still', 'stone', 'strange', 'swift', 'tall', 'thin', 'tidal', 'tired', 'true',
    'twilight', 'vast', 'violet', 'warm', 'west', 'wild', 'winter', 'wise', 'yellow', 'young',
];

const NOUNS = [
    'anchor', 'arc', 'arch', 'arrow', 'atom', 'axe', 'bay', 'beacon', 'bear', 'bird',
    'blade', 'bloom', 'bone', 'book', 'branch', 'bridge', 'brook', 'canyon', 'cave', 'cedar',
    'cliff', 'clock', 'cloud', 'coast', 'code', 'comet', 'cove', 'crane', 'creek', 'crest',
    'crow', 'current', 'dawn', 'deer', 'delta', 'den', 'depth', 'dew', 'door', 'drift',
    'drum', 'dune', 'dust', 'echo', 'edge', 'elk', 'ember', 'eye', 'fang', 'field',
    'fire', 'flame', 'flare', 'flash', 'flight', 'flood', 'flow', 'flux', 'fog', 'fold',
    'forge', 'fork', 'fox', 'frost', 'gate', 'glade', 'glow', 'gorge', 'grove', 'gulf',
    'haze', 'hill', 'horn', 'hound', 'isle', 'ivy', 'jade', 'jay', 'key', 'kite',
    'lake', 'lance', 'lark', 'leaf', 'ledge', 'lens', 'line', 'lion', 'loch', 'log',
    'loop', 'lore', 'lynx', 'mark', 'marsh', 'mast', 'mesa', 'mist', 'moon', 'moth',
    'mound', 'mouse', 'muse', 'node', 'oak', 'orbit', 'owl', 'path', 'peak', 'pine',
    'pit', 'pixel', 'plain', 'pulse', 'range', 'raven', 'reed', 'reef', 'ridge', 'rift',
    'rim', 'ring', 'river', 'road', 'rock', 'root', 'rose', 'run', 'sage', 'shard',
    'shore', 'signal', 'slope', 'smoke', 'snow', 'spark', 'spine', 'spring', 'star', 'stem',
    'step', 'stone', 'storm', 'stream', 'sun', 'surge', 'tide', 'timber', 'torch', 'trail',
    'tree', 'vale', 'vault', 'veil', 'vine', 'void', 'wake', 'wave', 'wind', 'wolf',
];

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// Randomly transform case of a username segment
function applyCase(str) {
    const r = Math.random();
    if (r < 0.45) return str;                                                               // all lowercase
    if (r < 0.62) return str[0].toUpperCase() + str.slice(1);                              // Sentence case
    if (r < 0.76) return str.split(/([_.])/g)                                              // Title_Case
        .map(s => (s === '_' || s === '.') ? s : (s[0]?.toUpperCase() + s.slice(1) || s))
        .join('');
    if (r < 0.86) return str.toUpperCase();                                                // ALLCAPS
    return str.split('_').map((w, i) => i === 0 ? w : (w[0]?.toUpperCase() + w.slice(1))).join(''); // camelCase
}

function randomUsername() {
    const first = pick(FIRST_NAMES);
    const last  = pick(LAST_NAMES);
    const adj   = pick(ADJECTIVES);
    const noun  = pick(NOUNS);
    const num2  = () => Math.floor(Math.random() * 99) + 1;
    const num4  = () => 1970 + Math.floor(Math.random() * 36);
    const roll  = Math.random();

    // Occasionally wrap with decorative underscores e.g. _name_ or __name__
    const wrap  = (s) => {
        const r = Math.random();
        if (r < 0.08) return `_${s}_`;
        if (r < 0.12) return `__${s}__`;
        if (r < 0.16) return `_${s}`;
        return s;
    };

    let base;

    // ~50% real-name styles
    if      (roll < 0.07) base = `${first}_${last}`;                  // maya_chen
    else if (roll < 0.14) base = `${first}.${last}`;                  // maya.chen
    else if (roll < 0.20) base = `${first}${last}`;                   // mayachen
    else if (roll < 0.25) base = `${first}_${last}${num2()}`;         // maya_chen7
    else if (roll < 0.29) base = `${first}${last}${num4()}`;          // mayachen1998
    else if (roll < 0.33) base = `${first[0]}${last}`;                // mchen
    else if (roll < 0.37) base = `${first[0]}.${last}`;               // m.chen
    else if (roll < 0.41) base = `${first[0]}_${last}`;               // m_chen
    else if (roll < 0.45) base = `${last}_${first}`;                  // chen_maya
    else if (roll < 0.50) base = `${first[0].toUpperCase()}${last[0].toUpperCase()}${pick(LAST_NAMES).slice(0,3)}`; // MChe

    // ~25% first name + something
    else if (roll < 0.55) base = `${first}${num2()}`;                 // maya91
    else if (roll < 0.58) base = `${first}_${num4()}`;                // maya_1994
    else if (roll < 0.61) base = `its${first}`;                       // itsmaya
    else if (roll < 0.64) base = `the${first}`;                       // themaya
    else if (roll < 0.66) base = `${first}hq`;                        // mayahq
    else if (roll < 0.68) base = `real${first}`;                      // realmaya
    else if (roll < 0.70) base = `${first}irl`;                       // mayairl
    else if (roll < 0.72) base = `x${first}x`;                        // xmayax
    else if (roll < 0.75) base = `${first}`;                          // maya (just a first name)

    // ~25% word-combo styles
    else if (roll < 0.80) base = `${adj}_${noun}`;                    // silent_storm
    else if (roll < 0.84) base = `${adj}${noun}`;                     // silentstorm
    else if (roll < 0.87) base = `${adj}_${noun}${num2()}`;           // silent_storm4
    else if (roll < 0.90) base = `${noun}_${adj}`;                    // storm_silent
    else if (roll < 0.93) base = `${noun}${num2()}`;                  // storm42
    else if (roll < 0.96) base = `${adj}_${first}`;                   // silent_maya
    else                   base = `${noun}_${noun}`;                   // storm_ember

    return wrap(applyCase(base));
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

function pickWeighted(arr, n, weightFn) {
    const copy = [...arr];
    const results = [];
    for (let i = 0; i < Math.min(n, copy.length); i++) {
        const weights = copy.map(weightFn);
        const totalWeight = weights.reduce((sum, w) => sum + w, 0);
        let random = Math.random() * totalWeight;
        let idx = 0;
        for (; idx < weights.length; idx++) {
            random -= weights[idx];
            if (random <= 0) break;
        }
        results.push(copy[idx]);
        copy.splice(idx, 1);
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
        has_onboarded: true,
    }, { transaction });

    await Feeds.create({
        feed_id,
        feed_name: username,
        description: '',
        feed_photo: randomFeedColor(),
        type: 'public',
        is_group: false,
        feed_owner: user_id,
        category: 'test',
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
    const toFollow = pickWeighted(subjectFeeds, FEEDS_TO_FOLLOW, feed => feed.follower_count + 1);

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

const DEPTH_DECAY = 0.5;

async function upvotePosts(feed_id, posts, postDepthMap, transaction) {
    const toUpvote = pickWeighted(posts, POSTS_TO_UPVOTE, post => {
        const depth = postDepthMap.get(post.post_id) ?? 10;
        return (post.upvotes + 1) * Math.pow(DEPTH_DECAY, depth);
    });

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
        const allNodes = await KnowledgeNodes.findAll({ attributes: ['post_id', 'depth'], raw: true });
        const postDepthMap = new Map(allNodes.filter(n => n.post_id).map(n => [n.post_id, n.depth]));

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
                    await upvotePosts(user.feed_id, posts, postDepthMap, transaction);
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
