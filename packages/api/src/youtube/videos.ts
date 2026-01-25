// YouTube video listing

import { google, Auth } from 'googleapis';
import type { YouTubeVideo, ListVideosOptions } from '../types';
import { parseDuration } from '@toolkit/shared';

type OAuth2Client = Auth.OAuth2Client;

/**
 * List videos from authenticated user's channel
 */
export async function listYouTubeVideos(
  auth: OAuth2Client,
  options: ListVideosOptions = {}
): Promise<YouTubeVideo[]> {
  const youtube = google.youtube({ version: 'v3', auth });
  const maxResults = options.maxResults || 10;

  // Get channel uploads playlist
  const channelResponse = await youtube.channels.list({
    part: ['contentDetails'],
    mine: true,
  });

  const uploadsPlaylistId =
    channelResponse.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;

  if (!uploadsPlaylistId) {
    throw new Error('Could not find uploads playlist');
  }

  // Get playlist items
  const playlistResponse = await youtube.playlistItems.list({
    part: ['snippet'],
    playlistId: uploadsPlaylistId,
    maxResults,
  });

  const videoIds = playlistResponse.data.items
    ?.map(item => item.snippet?.resourceId?.videoId)
    .filter((id): id is string => !!id) || [];

  if (videoIds.length === 0) {
    return [];
  }

  // Get video details
  const videosResponse = await youtube.videos.list({
    part: ['snippet', 'contentDetails'],
    id: videoIds,
  });

  return (videosResponse.data.items || []).map(video => ({
    id: video.id!,
    title: video.snippet?.title || 'Unknown',
    publishedAt: video.snippet?.publishedAt || '',
    duration: parseDuration(video.contentDetails?.duration || 'PT0S'),
  }));
}
