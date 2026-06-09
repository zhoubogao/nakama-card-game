// StatsManager — 通过 Nakama RPC 获取真实服务端数据

import nakamaClient from '../net/NakamaClient';

export interface PlayerProfile {
  user_id: string; username: string; gold: number; vip_level: number;
  total_games: number; wins: number; losses: number;
  streak: number; max_streak: number;
  game_stats: Record<string, GameStat>;
  achievements: Record<string, boolean>;
  is_bot: boolean; avatar: string;
}
export interface GameStat { played: number; won: number; lost: number; }
export interface VIPInfo { level: number; name: string; multiplier: number; next_need: number; }
export interface DailyRewardResult {
  gold_earned: number; daily_streak: number; day: number;
  total_gold: number; new_vip_level: number; vip_upgraded: boolean;
  new_achievements: string[];
}
export interface AchievementEntry {
  id: string; name: string; icon: string; description: string;
  category: string; unlocked: boolean;
}
export interface LeaderboardEntry { rank: number; user_id: string; username: string; score: number; }
export interface GameStatsResp {
  total_games: number; total_wins: number; total_losses: number;
  streak: number; max_streak: number;
  game_stats: { game_type: string; played: number; won: number; lost: number; win_rate: number }[];
}

class StatsManager {
  private cache: { profile?: PlayerProfile; vip?: VIPInfo; dailyAvailable?: boolean } = {};

  get isOnline(): boolean { return !!nakamaClient.getSession(); }

  // ═══ Profile ═══
  async refreshProfile(): Promise<PlayerProfile> {
    const raw = await nakamaClient.rpc('profile', '');
    const data = this.parseRpc(raw);
    this.cache.profile = data.profile;
    this.cache.vip = data.vip;
    this.cache.dailyAvailable = data.daily_available;
    return data.profile;
  }

  getProfile(): PlayerProfile {
    if (!this.cache.profile) throw new Error('not loaded');
    return this.cache.profile;
  }

  getGold(): number { return this.cache.profile?.gold ?? 0; }
  getVIPInfo(): VIPInfo {
    return this.cache.vip || { level: 0, name: '普通', multiplier: 1, next_need: 5000 };
  }
  isDailyAvailable(): boolean { return this.cache.dailyAvailable !== false; }

  // ═══ Daily ═══
  async claimDaily(): Promise<DailyRewardResult> {
    const raw = await nakamaClient.rpc('daily_reward', '');
    const data = this.parseRpc(raw);
    await this.refreshProfile(); // refresh after claim
    return data;
  }

  // ═══ Achievements ═══
  async getAchievements(): Promise<AchievementEntry[]> {
    const raw = await nakamaClient.rpc('achievements', '');
    const data = this.parseRpc(raw);
    return data.achievements || [];
  }

  // ═══ Leaderboard ═══
  async getLeaderboard(type: string = 'gold', limit: number = 20): Promise<LeaderboardEntry[]> {
    const raw = await nakamaClient.rpc('leaderboard', JSON.stringify({ type, limit }));
    const data = this.parseRpc(raw);
    return data.entries || [];
  }

  // ═══ Stats ═══
  async getGameStats(): Promise<GameStatsResp> {
    const raw = await nakamaClient.rpc('game_stats', '');
    return this.parseRpc(raw);
  }

  // ═══ Helpers ═══
  private parseRpc(raw: any): any {
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch { return {}; }
    }
    // nakama-js may already parse; if wrapped in {payload:...}, unwrap
    if (raw?.payload) {
      try { return typeof raw.payload === 'string' ? JSON.parse(raw.payload) : raw.payload; } catch { return raw.payload; }
    }
    return raw || {};
  }
}

const statsManager = new StatsManager();
export default statsManager;
