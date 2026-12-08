import { Hono } from 'hono';
import type { OnAppInstallRequest, OnCommentCreateRequest, TriggerResponse } from '@devvit/web/shared';
import { context, reddit, redis } from '@devvit/web/server';
import { createPost } from '../core/post';
import { squareLine } from '../core/square';

export const triggers = new Hono();

// Comment "!square" (or ask how many tiles/pixels are left) and the app replies with the square's progress.
triggers.post('/on-comment-create', async (c) => {
  const { comment, author } = await c.req.json<OnCommentCreateRequest>();
  // One reply per author per 10 minutes, so the app can't be used to spam a thread.
  if (comment && author?.name && /!square\b|(pixels?|tiles?) (are )?left/i.test(comment.body) && (await redis.set(`squareReply:${author.name}`, '1', { nx: true, expiration: new Date(Date.now() + 600_000) })))
    await reddit
      .submitComment({ id: comment.id as `t1_${string}`, text: await squareLine(author?.name), runAs: 'APP' })
      .catch((e: unknown) => console.error('square reply', e));
  return c.json<TriggerResponse>({ status: 'success', message: 'ok' }, 200);
});

triggers.post('/on-app-install', async (c) => {
  try {
    const post = await createPost();
    const input = await c.req.json<OnAppInstallRequest>();

    return c.json<TriggerResponse>(
      {
        status: 'success',
        message: `Post created in subreddit ${context.subredditName} with id ${post.id} (trigger: ${input.type})`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<TriggerResponse>(
      {
        status: 'error',
        message: 'Failed to create post',
      },
      400
    );
  }
});
