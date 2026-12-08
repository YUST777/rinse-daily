import { Hono } from 'hono';
import { redis } from '@devvit/web/server';
import { createPost } from '../core/post';
import { dayKey } from '../../shared/daily';

export const scheduler = new Hono();

// Cron at 00:00 UTC: post the new day's job.
scheduler.post('/daily-post', async (c) => {
  try {
    if (await redis.get(`day:${dayKey()}:post`)) return c.json({ status: 'success', skipped: 'already posted today' }, 200); // retries never double-post
    const post = await createPost();
    return c.json({ status: 'success', postId: post.id }, 200);
  } catch (error) {
    console.error(`daily post failed: ${error}`);
    return c.json({ status: 'error' }, 500);
  }
});
