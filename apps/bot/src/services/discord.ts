// DiscordService - Discord webhook integration
import type { ClipData } from '../types';
import type { MemoryManager } from '../managers/memory';

interface DiscordServiceConfig {
  webhookUrl: string;
}

export class DiscordService {
  private webhookUrl: string;

  constructor(config: DiscordServiceConfig) {
    this.webhookUrl = config.webhookUrl;
  }

  /**
   * Sets the MemoryManager (kept for compatibility)
   */
  setMemoryManager(_memory: MemoryManager): void {
    // No-op: no longer used for clip notifications
  }

  /**
   * Checks if webhook is configured
   */
  hasWebhook(): boolean {
    return !!this.webhookUrl;
  }

  /**
   * Sends an emergency notification
   */
  async sendEmergencyNotification(message: string): Promise<void> {
    if (!this.webhookUrl) {
      console.error('⚠️ No webhook configured for emergency notification');
      return;
    }

    const payload = {
      username: 'TwitchToolkitBot',
      embeds: [{
        title: '⚠️ ALERT',
        description: message,
        color: 0xFF0000,
        timestamp: new Date().toISOString(),
        footer: { text: 'TwitchToolkit Bot' }
      }]
    };

    try {
      await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      console.log('🚨 Emergency notification sent to Discord');
    } catch (err) {
      console.error('❌ Error sending emergency notification:', (err as Error).message);
    }
  }

  /**
   * Sends a clip to Discord
   */
  async sendClip(clipData: ClipData): Promise<boolean> {
    if (!this.webhookUrl) {
      throw new Error('No Discord webhook configured');
    }

    const { url } = clipData;

    const payload = {
      username: 'TwitchToolkitBot',
      content: `🎬 New clip created!\n\n${url}`,
    };

    const response = await fetch(this.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Discord webhook error: ${response.status} - ${error}`);
    }

    return true;
  }
}

export default DiscordService;
