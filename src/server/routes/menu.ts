import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { createPost } from '../core/post';
import { resetDay } from './api';

export const menu = new Hono();

menu.post('/post-create', async (c) => {
  try {
    const post = await createPost();

    return c.json<UiResponse>(
      {
        navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>(
      {
        showToast: 'Failed to create post',
      },
      400
    );
  }
});

menu.post('/reset-day', async (c) => {
  const { postId } = context;
  if (!postId) return c.json<UiResponse>({ showToast: 'Open a Rinse post first' }, 400);
  try {
    const { date, users } = await resetDay(postId);
    return c.json<UiResponse>({ showToast: `Reset ${date}: ${users} result${users === 1 ? '' : 's'} cleared` }, 200);
  } catch (error) {
    console.error(`Error resetting day: ${error}`);
    return c.json<UiResponse>({ showToast: 'Reset failed' }, 400);
  }
});
