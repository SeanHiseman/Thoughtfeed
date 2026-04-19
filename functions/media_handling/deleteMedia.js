import cheerio from 'cheerio';
import fs from 'fs';
import path from 'path';
import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { DeleteFromS3, GetFromS3 } from './s3Handling.js';
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename); 
const rootDir = path.resolve(__dirname, '../../');

async function deleteS3OrLocal(url) {
    if (!url) return;
    if (process.env.NODE_ENV === 'production') {
        const s3Key = new URL(url).pathname.slice(1);
        await DeleteFromS3(s3Key);
    } else {
        const absolutePath = path.join(rootDir, url);
        if (fs.existsSync(absolutePath)) fs.unlinkSync(absolutePath);
    }
}

/** Delete audio files stored in lesson_content (flat audio_url or per-part audio_url). */
export async function deleteLessonAudio(lessonContent) {
    if (!lessonContent) return;
    try {
        const urls = [];
        if (lessonContent.audio_url) urls.push(lessonContent.audio_url);
        if (lessonContent.parts) {
            for (const part of Object.values(lessonContent.parts)) {
                if (part?.audio_url) urls.push(part.audio_url);
            }
        }
        for (const url of urls) await deleteS3OrLocal(url);
    } catch (error) {
        console.error('Error in deleteLessonAudio:', error);
    }
}

export default async function DeleteMedia(contentUrl) {
    if (!contentUrl) return;
    try {
        let htmlContent;
        if (process.env.NODE_ENV === 'production') {
            const s3Key = new URL(contentUrl).pathname.slice(1);
            htmlContent = await GetFromS3(s3Key);
            await DeleteFromS3(s3Key);
        } else {
            const absoluteHtmlPath = path.join(rootDir, contentUrl);
            if (fs.existsSync(absoluteHtmlPath)) {
                htmlContent = fs.readFileSync(absoluteHtmlPath, 'utf-8');
                fs.unlinkSync(absoluteHtmlPath);
            }
        }
        if (!htmlContent) return;
        const $ = cheerio.load(htmlContent);
        const sources = [];
        $('img[src], video source[src]').each((_, el) => sources.push($(el).attr('src')));
        for (const src of sources) await deleteS3OrLocal(src);
    } catch (error) {
        console.error('Error in deleteMedia:', error);
    }
}