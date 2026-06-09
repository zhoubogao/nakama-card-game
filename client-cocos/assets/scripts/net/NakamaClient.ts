// NakamaClient — 封装 + 断线重连 + 状态回调

import { Client, Session, Socket, Match, MatchData } from '@heroiclabs/nakama-js';

export const OP_CODES = {
  BID: 2, PLAY: 3, PASS: 4, BET: 5, FOLD: 6, COMPARE: 7, AUTO: 8, CHAT: 9, READY: 10,
} as const;

export type StatusCallback = (status: 'connected'|'disconnected'|'reconnecting'|'reconnected') => void;

class NakamaClient {
  private client: Client | null = null;
  private session: Session | null = null;
  private socket: Socket | null = null;
  private _matchId: string | null = null;
  private _matchToken: string | null = null;
  private _onMatchData: ((d: any) => void) | null = null;
  private _onStatus: StatusCallback | null = null;
  private _host: string = '127.0.0.1';
  private _port: string = '7350';
  private _key: string = 'defaultkey';
  private _ssl: boolean = false;
  private _deviceId: string = '';
  private _username: string = 'Player';
  private _reconnecting: boolean = false;

  // ═══ 初始化 ═══
  init(key: string, host: string, port: string | number, ssl: boolean = false): void {
    this._key = key; this._host = host; this._port = String(port); this._ssl = ssl;
    this.client = new Client(key, host, String(port), ssl);
  }

  // ═══ 认证 ═══
  async authenticateDevice(deviceId: string, create: boolean = true, username?: string): Promise<Session> {
    if (!this.client) throw new Error('not initialized');
    this._deviceId = deviceId;
    if (username) this._username = username;
    this.session = await this.client.authenticateDevice(deviceId, create, this._username);
    return this.session;
  }

  // ═══ Socket ═══
  async connectSocket(ssl: boolean = false, verbose: boolean = false): Promise<Session> {
    if (!this.client || !this.session) throw new Error('not authenticated');
    this.socket = this.client.createSocket(ssl, verbose);
    await this.socket.connect(this.session, true);

    // 断线处理
    this.socket.ondisconnect = () => {
      this._onStatus?.('disconnected');
      if (!this._reconnecting) this._tryReconnect();
    };

    this._onStatus?.('connected');
    return this.session;
  }

  private async _tryReconnect(): Promise<void> {
    this._reconnecting = true;
    this._onStatus?.('reconnecting');
    for (let i = 0; i < 5; i++) {
      await this._sleep(1000 + i * 500);
      try {
        if (!this.client || !this._deviceId) continue;
        this.session = await this.client.authenticateDevice(this._deviceId, true, this._username);
        this.socket = this.client.createSocket(this._ssl, false);
        await this.socket.connect(this.session, true);
        if (this.socket.ondisconnect === undefined) {
          this.socket.ondisconnect = () => { this._onStatus?.('disconnected'); this._tryReconnect(); };
        }
        if (this._onMatchData) this.socket.onmatchdata = this._onMatchData;
        this._reconnecting = false;
        this._onStatus?.('reconnected');
        return;
      } catch { continue; }
    }
    this._reconnecting = false;
  }

  private _sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

  // ═══ 回调 ═══
  onMatchData(cb: (d: any) => void): void {
    this._onMatchData = cb;
    if (this.socket) this.socket.onmatchdata = cb;
  }
  onStatus(cb: StatusCallback): void { this._onStatus = cb; }

  // ═══ 匹配 ═══
  async createMatchViaRpc(gameType: string): Promise<string | null> {
    // 通过 RPC 创建权威匹配，返回 match_id
    try {
      const raw = await this.rpc('matchmaking', JSON.stringify({ game_type: gameType }));
      const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const payload = typeof data?.payload === 'string' ? JSON.parse(data.payload) : (data?.payload || data);
      const matchId = payload?.match_id;
      if (matchId) this._matchId = matchId;
      return matchId || null;
    } catch { return null; }
  }

  async joinMatch(matchId: string, token?: string): Promise<Match> {
    if (!this.socket) throw new Error('no socket');
    const match = await this.socket.joinMatch(matchId, token);
    this._matchId = matchId;
    this._matchToken = match.token;
    return match;
  }

  async matchmakerAdd(query: string, min: number, max: number): Promise<any> {
    if (!this.socket) throw new Error('no socket');
    return this.socket.matchmakerAdd(query, min, max, {}, {});
  }

  // ═══ 消息 ═══
  async sendMatchState(opCode: number, data: any): Promise<void> {
    if (!this.socket || !this._matchId) return;
    const payload = typeof data === 'string' ? data : JSON.stringify(data);
    await this.socket.sendMatchState(this._matchId, opCode, payload);
  }

  // ═══ 聊天 ═══
  async sendChat(message: string): Promise<void> {
    await this.sendMatchState(OP_CODES.CHAT, { msg: message });
  }

  // ═══ RPC ═══
  async rpc(funcId: string, payload?: any): Promise<any> {
    if (!this.client || !this.session) throw new Error('not connected');
    const p = payload ? (typeof payload === 'string' ? payload : JSON.stringify(payload)) : '';
    return this.client.rpc(this.session, funcId, p);
  }

  // ═══ 访问器 ═══
  getSession(): Session | null { return this.session; }
  getMatchId(): string | null { return this._matchId; }
  get isConnected(): boolean { return this.socket !== null && !this._reconnecting; }
  disconnect(): void { this.socket?.disconnect(); this.socket = null; this._reconnecting = false; }
}

const nakamaClient = new NakamaClient();
export default nakamaClient;
