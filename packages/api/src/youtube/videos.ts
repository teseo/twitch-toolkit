// YouTube video listing and management

import { google, Auth } from 'googleapis';
import type { YouTubeVideo, ListVideosOptions } from '../types';
import { parseDuration } from '@toolkit/shared';

export interface VideoDetails {
  id: string;
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  publishedAt: string;
  duration: string;  // Formatted as HH:MM:SS
}

export interface UpdateVideoOptions {
  title?: string;
  description?: string;
  tags?: string[];
  categoryId?: string;
}

type OAuth2Client = Auth.OAuth2Client;

/**
 * List videos from authenticated user's channel
 * Supports pagination to fetch all videos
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

  // Fetch all playlist items with pagination
  const allVideoIds: string[] = [];
  let nextPageToken: string | undefined;

  while (allVideoIds.length < maxResults) {
    const pageSize = Math.min(50, maxResults - allVideoIds.length);

    const playlistResponse = await youtube.playlistItems.list({
      part: ['snippet'],
      playlistId: uploadsPlaylistId,
      maxResults: pageSize,
      pageToken: nextPageToken,
    });

    const videoIds = playlistResponse.data.items
      ?.map(item => item.snippet?.resourceId?.videoId)
      .filter((id): id is string => !!id) || [];

    allVideoIds.push(...videoIds);

    nextPageToken = playlistResponse.data.nextPageToken || undefined;
    if (!nextPageToken) break;
  }

  if (allVideoIds.length === 0) {
    return [];
  }

  // Get video details in batches of 50 (API limit)
  const allVideos: YouTubeVideo[] = [];

  for (let i = 0; i < allVideoIds.length; i += 50) {
    const batchIds = allVideoIds.slice(i, i + 50);

    const videosResponse = await youtube.videos.list({
      part: ['snippet', 'contentDetails'],
      id: batchIds,
    });

    const videos = (videosResponse.data.items || []).map(video => ({
      id: video.id!,
      title: video.snippet?.title || 'Unknown',
      publishedAt: video.snippet?.publishedAt || '',
      duration: parseDuration(video.contentDetails?.duration || 'PT0S'),
    }));

    allVideos.push(...videos);
  }

  return allVideos;
}

/**
 * Get detailed information about a video
 */
export async function getVideoDetails(
  auth: OAuth2Client,
  videoId: string
): Promise<VideoDetails | null> {
  const youtube = google.youtube({ version: 'v3', auth });

  const response = await youtube.videos.list({
    part: ['snippet', 'contentDetails'],
    id: [videoId],
  });

  const video = response.data.items?.[0];
  if (!video) return null;

  return {
    id: video.id!,
    title: video.snippet?.title || '',
    description: video.snippet?.description || '',
    tags: video.snippet?.tags || [],
    categoryId: video.snippet?.categoryId || '22',
    publishedAt: video.snippet?.publishedAt || '',
    duration: parseDuration(video.contentDetails?.duration || 'PT0S'),
  };
}

/**
 * Update video metadata (title, description, tags)
 */
export async function updateVideo(
  auth: OAuth2Client,
  videoId: string,
  options: UpdateVideoOptions
): Promise<void> {
  const youtube = google.youtube({ version: 'v3', auth });

  // First get current video to preserve unchanged fields
  const current = await getVideoDetails(auth, videoId);
  if (!current) {
    throw new Error(`Video not found: ${videoId}`);
  }

  await youtube.videos.update({
    part: ['snippet'],
    requestBody: {
      id: videoId,
      snippet: {
        title: options.title ?? current.title,
        description: options.description ?? current.description,
        tags: options.tags ?? current.tags,
        categoryId: options.categoryId ?? current.categoryId,
      },
    },
  });
}
