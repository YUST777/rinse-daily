import { Hono } from 'hono';
import { createPost } from '../core/post';

export const scheduler = new Hono();

// Cron at 00:00 UTC: post the new day's job.
scheduler.post('/daily-post', async (c) => {
  try {
    const post = await createPost();
    return c.json({ status: 'success', postId: post.id }, 200);
  } catch (error) {
    console.error(`daily post failed: ${error}`);
    return c.json({ status: 'error' }, 500);
  }
});
