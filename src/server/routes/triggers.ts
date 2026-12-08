import { Hono } from 'hono';
import type { OnAppInstallRequest, OnCommentCreateRequest, OnCommentDeleteRequest, OnPostDeleteRequest, TriggerResponse } from '@devvit/web/shared';
import { context, reddit, redis } from '@devvit/web/server';
import { createPost } from '../core/post';
import { squareLine } from '../core/square';
import { resetDay } from './api';

export const triggers = new Hono();

// Comment "!square" in a Rinse post and the app replies with the square's progress.
triggers.post('/on-comment-create', async (c) => {
  const { comment, author } = await c.req.json<OnCommentCreateRequest>();
  // One reply per author per 10 minutes, so the app can't be used to spam a thread.
  if (comment && author?.name && /!square\b/i.test(comment.body) && (await redis.get(`post:${comment.postId}:date`)) && (await redis.set(`squareReply:${author.name}`, '1', { nx: true, expiration: new Date(Date.now() + 600_000) })))
    await reddit
      .submitComment({ id: comment.id as `t1_${string}`, text: await squareLine(author?.name), runAs: 'APP' })
      .catch((e: unknown) => console.error('square reply', e));
  return c.json<TriggerResponse>({ status: 'success', message: 'ok' }, 200);
});

// Deleted content takes its stored data with it (Devvit Rules).
triggers.post('/on-post-delete', async (c) => {
  const { postId } = await c.req.json<OnPostDeleteRequest>();
  const date = await redis.get(`post:${postId}:date`);
  // The day's own post: its times, cards and styles go with it.
  if (date && (await redis.get(`day:${date}:post`))?.includes(postId.replace(/^t3_/, ''))) {
    await resetDay(postId, false);
    await redis.del(`day:${date}:post`);
  }
  await redis.del(`post:${postId}:date`, `post:${postId}:board`);
  return c.json<TriggerResponse>({ status: 'success', message: 'ok' }, 200);
});

triggers.post('/on-comment-delete', async (c) => {
  const { commentId, postId } = await c.req.json<OnCommentDeleteRequest>();
  const keys = await redis.get(`cmt:${commentId}`);
  if (keys) await redis.del(`cmt:${commentId}`, ...(JSON.parse(keys) as string[]));
  if ((await redis.get(`post:${postId}:board`)) === commentId) await redis.del(`post:${postId}:board`);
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
