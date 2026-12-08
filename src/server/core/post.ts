import { reddit, redis } from '@devvit/web/server';
import { dayKey, shiftFor } from '../../shared/daily';

// One post per day; the post remembers which day's shift it shows.
export const createPost = async (date = dayKey()) => {
  const shift = shiftFor(date);
  const names = shift.rounds.map((r) => r.title).join(', ');
  const post = await reddit.submitCustomPost({ title: `Rinse #${shift.day}: ${names}`, postData: { date } }); // the splash reads its day from this
  await redis.set(`post:${post.id}:date`, date);
  await redis.set(`day:${date}:post`, post.permalink); // older posts link players here
  await post.sticky(2).catch((e: unknown) => console.error('pin', e)); // slot 2 (slot 1 is the welcome post); replaces yesterday's pin
  return post;
};

export const postDate = async (postId: string) => (await redis.get(`post:${postId}:date`)) ?? dayKey();
