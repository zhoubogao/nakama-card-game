// Nakama 客户端封装
import { Client, Session, WebSocketAdapter } from '@heroiclabs/nakama-js';
import CONFIG from '../config.js';

class NakamaClient {
  constructor() {
    this.client = null;
    this.session = null;
    this.socket = null;
    this.matchID = null;
    this.userID = null;
    this.listeners = {};
    this.connected = false;
    this.init(); // 自动初始化客户端
  }

  // 初始化 Nakama Client
  init() {
    const ssl = CONFIG.useSSL;
    this.client = new Client(
      CONFIG.serverKey,
      CONFIG.host,
      CONFIG.port,
      ssl
    );
    console.log('[Nakama] Client initialized');
  }

  // 设备登录 (简化，生产环境用 email/auth)
  async login(deviceID) {
    try {
      this.session = await this.client.authenticateDevice(deviceID, true, 'Player');
      this.userID = this.session.user_id;
      console.log('[Nakama] Logged in as:', this.userID);
      return this.session;
    } catch (err) {
      console.error('[Nakama] Login failed:', err);
      throw err;
    }
  }

  // 创建 WebSocket 连接
  async connectSocket() {
    if (this.socket) {
      await this.socket.disconnect();
    }
    this.socket = this.client.createSocket(CONFIG.useSSL, false);
    this.connected = true;

    this.socket.ondisconnect = (evt) => {
      console.warn('[Nakama] Socket disconnected:', evt);
      this.connected = false;
      if (CONFIG.autoReconnect) {
        setTimeout(() => this.connectSocket(), CONFIG.reconnectDelay);
      }
    };

    // 接收实时 match 消息
    this.socket.onmatchdata = (matchData) => {
      const handler = this.listeners.matchData;
      if (handler) {
        handler(matchData);
      }
    };

    await this.socket.connect(this.session, true);
    console.log('[Nakama] Socket connected');
    return this.socket;
  }

  // ─── Matchmaking ───

  async findOrCreateMatch(gameType) {
    const payload = JSON.stringify({ game_type: gameType });
    const result = await this.client.rpc(this.session, 'matchmaking', payload);
    const data = JSON.parse(result.payload);
    this.matchID = data.match_id;
    console.log('[Nakama] Match:', this.matchID, 'Game:', gameType);

    // 加入 match socket
    const match = await this.socket.joinMatch(this.matchID);
    return match;
  }

  // ─── 实时消息 ───

  onMatchData(handler) {
    this.listeners.matchData = handler;
  }

  // 发送游戏操作
  send(opCode, data = {}) {
    if (!this.socket || !this.matchID) {
      console.warn('[Nakama] Cannot send: not connected to match');
      return;
    }
    const payload = JSON.stringify(data);
    this.socket.sendMatchState(this.matchID, opCode, payload);
  }

  // ─── 大厅 RPC ───

  async getLeaderboard(gameType, limit = 50) {
    const payload = JSON.stringify({ game_type: gameType, limit });
    const result = await this.client.rpc(this.session, 'leaderboard', payload);
    return JSON.parse(result.payload);
  }

  async getHistory() {
    const result = await this.client.rpc(this.session, 'game_history', '{}');
    return JSON.parse(result.payload);
  }

  async getWallet() {
    const result = await this.client.rpc(this.session, 'wallet', '{}');
    return JSON.parse(result.payload);
  }

  // ─── 清理 ───

  async disconnect() {
    if (this.socket) {
      await this.socket.disconnect();
      this.connected = false;
    }
  }
}

// 单例
const nakama = new NakamaClient();
export default nakama;

// ─── OpCode 常量 ───
export const OP = {
  READY: 1,
  BID: 2,
  PLAY_CARDS: 3,
  PASS: 4,
  BET: 5,
  FOLD: 6,
  COMPARE: 7,
  AUTO: 8,
  CHAT: 9,
  NEXT_ROUND: 10,
};
