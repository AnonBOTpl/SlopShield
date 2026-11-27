/**
 * YouTube manual-block keys (SPEC §4).
 *
 * Two forms, both stored in `manualBlocklist`:
 * - `youtube:@handle` hides every card from that channel.
 * - `youtube:video:<id>` hides one video, including its recommendations.
 */

export const YOUTUBE_CHANNEL_PREFIX = 'youtube:@';
export const YOUTUBE_VIDEO_PREFIX = 'youtube:video:';

export function youtubeChannelKey(handle: string): string {
  const bare = handle.startsWith('@') ? handle.slice(1) : handle;
  return `${YOUTUBE_CHANNEL_PREFIX}${bare.toLowerCase()}`;
}

export function youtubeVideoKey(videoId: string): string {
  return `${YOUTUBE_VIDEO_PREFIX}${videoId}`;
}

export function youtubeVideoIdFromKey(key: string): string | null {
  if (!key.startsWith(YOUTUBE_VIDEO_PREFIX)) return null;
  const id = key.slice(YOUTUBE_VIDEO_PREFIX.length);
  return id.length > 0 ? id : null;
}

export function isYoutubeManualKey(key: string): boolean {
  return key.startsWith(YOUTUBE_CHANNEL_PREFIX) || key.startsWith(YOUTUBE_VIDEO_PREFIX);
}
