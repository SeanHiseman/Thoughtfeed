// Migration: replace default placeholder images with random colours on all feeds.
//
// Usage (from the project root):
//   node scripts/migrateDefaultPhotos.js
//
// Safe to run multiple times — only touches feeds that still have a placeholder image.

import dotenv from 'dotenv';
import { Feeds } from '../models/feeds.js';
import randomFeedColor from '../functions/randomFeedColor.js';
import sequelize from '../databaseSetup.js';
import { Op } from 'sequelize';

dotenv.config();

const PLACEHOLDERS = [
    process.env.DEFAULT_USER_IMAGE,
    process.env.DEFAULT_GROUP_IMAGE,
].filter(Boolean);

async function migrate() {
    try {
        await sequelize.authenticate();
        console.log('Connected to database.');

        const feeds = await Feeds.findAll({
            where: { feed_photo: { [Op.in]: PLACEHOLDERS } },
            attributes: ['feed_id', 'feed_photo'],
        });

        if (feeds.length === 0) {
            console.log('No feeds with placeholder images found — nothing to do.');
            return;
        }

        console.log(`Updating ${feeds.length} feed(s)...`);

        for (const feed of feeds) {
            await feed.update({ feed_photo: randomFeedColor() });
        }

        console.log('Done.');
    } catch (err) {
        console.error('Migration failed:', err);
    } finally {
        await sequelize.close();
    }
}

migrate();
