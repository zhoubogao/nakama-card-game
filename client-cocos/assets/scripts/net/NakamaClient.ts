// 基于 @heroiclabs/nakama-js 封装的 Nakama 客户端单例
// 支持 Cocos Creator 4.0 TypeScript 项目

import { Client, Session, Socket } from '@heroiclabs/nakama-js';

// ---------- OpCode 常量 ----------
// 与服务端 server/platform/match.go 保持一致
export const OP_CODES = {
  BID: 2,
  PLAY: 3,
  PASS: 4,
  BET: 5,
  FOLD: 6,
  COMPARE: 7,
  AUTO: 8,
  CHAT: 9,
  READY: 10,
  RESULT: 0, // 服务端广播游戏结果时使用 opCode 0

  // 德州扑克操作码 (20‑29)
  TEXAS_FOLD: 20,
  TEXAS_CALL: 21,
  TEXAS_RAISE: 22,
  TEXAS_ALL_IN: 23,

  // 扎金花操作码 (30‑39)
  ZHAJINHUA_SEE: 30,
  ZHAJINHUA_DARK: 31,
  ZHAJINHUA_CALL: 32,
  ZHAJINHUA_RAISE: 33,
  ZHAJINHUA_FOLD: 34,
  ZHAJINHUA_COMPARE: 35,
} as const;

export type OpCode = typeof OP_CODES[keyof typeof OP_CODES];

// ---------- 客户端封装类 ----------
export class NakamaClient {
  private client: Client | null = null;
  private session: Session | null = null;
  private socket: Socket | null = null;
  private _matchId: string | null = null;

  // ---------- 初始化 ----------
  /**
   * 初始化 Nakama Client
   * @param serverKey Nakama 服务器 key (defaultkey)
   * @param host 服务器地址
   * @param port 端口号
   * @param useSSL 是否使用 SSL
   */
  init(serverKey: string, host: string, port: string | number, useSSL: boolean = false): void {
    this.client = new Client(serverKey, host, port, useSSL);
  }

  // ---------- 认证 ----------
  /**
   * 设备认证
   * @param deviceId 设备唯一标识
   * @param create 是否允许创建 (默认 true)
   * @param username 可选用户名
   * @returns 认证后的 Session
   */
  async authenticateDevice(
    deviceId: string,
    create: boolean = true,
    username?: string
  ): Promise<Session> {
    if (!this.client) throw new Error('Client not initialized');
    this.session = await this.client.authenticateDevice(deviceId, create, username);
    return this.session;
  }

  // ---------- Socket 连接 ----------
  /**
   * 创建并连接 Socket
   * @param useSSL 是否使用 SSL
   * @param verbose 是否打印详细日志
   * @param appearOnline 是否标记为在线
   * @returns 当前 Session
   */
  async connectSocket(
    useSSL: boolean = false,
    verbose: boolean = false,
    appearOnline: boolean = true
  ): Promise<Session> {
    if (!this.client) throw new Error('Client not initialized');
    if (!this.session) throw new Error('Not authenticated');
    this.socket = this.client.createSocket(useSSL, verbose);
    await this.socket.connect(this.session, appearOnline);
    return this.session;
  }

  // ---------- 回调设置 ----------
  /**
   * 设置 match data 回调
   * @param callback 接收到 match 数据时的回调
   */
  onMatchData(callback: (matchData: any) => void): void {
    if (!this.socket) throw new Error('Socket not connected');
    this.socket.onmatchdata = callback;
  }

  /**
   * 设置 match presence 回调
   * @param callback 玩家加入/离开时的回调
   */
  onMatchPresence(callback: (presence: any) => void): void {
    if (!this.socket) throw new Error('Socket not connected');
    this.socket.onmatchpresence = callback;
  }

  // ---------- Match 操作 ----------
  /**
   * 创建 authoritative match
   * @param name 游戏类型 (e.g., 'doudizhu')
   * @returns 创建的 Match 对象
   */
  async createMatch(name: string): Promise<any> {
    if (!this.socket) throw new Error('Socket not connected');
    const match = await this.socket.createMatch(name);
    this._matchId = match.match_id;
    return match;
  }

  /**
   * 加入已有 match
   * @param matchId 要加入的 match ID
   * @param token 加入 token
   * @param metadata 可选自定义元数据
   * @returns 加入的 Match 对象
   */
  async joinMatch(matchId: string, token: string, metadata?: Record<string, any>): Promise<any> {
    if (!this.socket) throw new Error('Socket not connected');
    const match = await this.socket.joinMatch(matchId, token, metadata);
    this._matchId = matchId;
    return match;
  }

  // ---------- 发送消息 ----------
  /**
   * 向 match 发送状态消息
   * @param matchId 目标 match ID
   * @param opCode 操作码 (使用 OP_CODES 常量)
   * @param data 字符串或可序列化对象
   * @param presences 目标玩家 (可选)
   * @param reliable 是否可靠传输
   */
  async sendMatchState(
    matchId: string,
    opCode: number,
    data: string | object,
    presences?: any[],
    reliable: boolean = true
  ): Promise<void> {
    if (!this.socket) throw new Error('Socket not connected');
    const payload = typeof data === 'string' ? data : JSON.stringify(data);
    await this.socket.sendMatchState(matchId, opCode, payload, presences, reliable);
  }

  // ---------- RPC ----------
  /**
   * 调用服务端 RPC
   * @param rpcId RPC 函数 ID (如 'rpc_get_cards')
   * @param payload 可选参数 (字符串或对象)
   * @returns RPC 返回结果
   */
  async rpc(rpcId: string, payload?: string | object): Promise<any> {
    if (!this.client) throw new Error('Client not initialized');
    if (!this.session) throw new Error('Not authenticated');
    const payloadStr =
      payload === undefined ? undefined
        : typeof payload === 'string' ? payload
        : JSON.stringify(payload);
    return this.client.rpc(this.session, rpcId, payloadStr);
  }

  // ---------- 匹配器 ----------
  /**
   * 加入匹配队列
   * @param query 匹配查询 (如 '+label.game_type:doudizhu')
   * @param minPlayers 最少玩家
   * @param maxPlayers 最多玩家
   * @param stringProperties 字符串属性
   * @param numericProperties 数值属性
   * @returns 匹配票据
   */
  async matchmakerAdd(
    query: string,
    minPlayers: number,
    maxPlayers: number,
    stringProperties?: Record<string, string>,
    numericProperties?: Record<string, number>
  ): Promise<any> {
    if (!this.socket) throw new Error('Socket not connected');
    const ticket = await this.socket.matchmakerAdd(
      query,
      minPlayers,
      maxPlayers,
      stringProperties || {},
      numericProperties || {}
    );
    return ticket;
  }

  // ---------- 工具方法 ----------
  /**
   * 获取当前 Session
   */
  getSession(): Session | null {
    return this.session;
  }

  /**
   * 获取当前 Match ID
   */
  getMatchId(): string | null {
    return this._matchId;
  }

  /**
   * 手动断开 Socket
   */
  disconnectSocket(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

// ---------- 单例导出 ----------
const nakamaClient = new NakamaClient();
export default nakamaClient;
