// 游戏大厅 — Cocos Creator 4.0
// 选游戏 → 匹配 → 进牌桌

import { _decorator, Component, Node, Label, director, Button, ScrollView, Layout, Prefab, Sprite } from 'cc';
import nakamaClient from '../net/NakamaClient';
const { ccclass, property } = _decorator;

interface GameInfo {
  id: string;
  name: string;
  icon: string;
  players: string;
}

interface LeaderboardEntry {
  rank: number;
  username: string;
  score: number;
  winRate: number; // 0~1
}

interface HistoryEntry {
  gameType: string;
  result: string;  // '赢' or '输'
  scoreChange: number;
  timestamp: string;
}

enum Tab {
  GAME_LIST = 0,
  LEADERBOARD = 1,
  HISTORY = 2,
}

@ccclass('LobbyScene')
export class LobbyScene extends Component {
  // ---------- 已有属性 ----------
  @property(Label) userLabel: Label | null = null;
  @property(Node)  gameListContainer: Node | null = null;
  @property(Node)  gameBtnPrefab: Node | null = null;

  // ---------- 新增：Tab 按钮 ----------
  @property(Button) tabGameListBtn: Button | null = null;
  @property(Button) tabLeaderboardBtn: Button | null = null;
  @property(Button) tabHistoryBtn: Button | null = null;

  // ---------- 新增：面板容器 ----------
  @property(Node) gameListPanel: Node | null = null;
  @property(Node) leaderboardPanel: Node | null = null;
  @property(Node) historyPanel: Node | null = null;

  // ---------- 新增：排行榜 / 战绩 ScrollView content ----------
  @property(Node) leaderboardContent: Node | null = null;
  @property(Node) historyContent: Node | null = null;

  // ---------- 新增：底部金币余额 ----------
  @property(Label) coinLabel: Label | null = null;

  // ---------- 内部状态 ----------
  private currentTab: Tab = Tab.GAME_LIST;
  private currentGameFilter: string = 'all'; // 'all' 表示全部游戏

  // 服务器连接信息（与 NakamaClient 保持一致）
  private readonly host = '127.0.0.1';
  private readonly port = '7350';
  private readonly serverKey = 'defaultkey';

  private games: GameInfo[] = [
    { id: 'doudizhu',   name: '斗地主',   icon: '🃏', players: '3人' },
    { id: 'texas',      name: '德州扑克', icon: '♠️', players: '2-9人' },
    { id: 'zhaijinhua', name: '扎金花',   icon: '🎭', players: '2-6人' },
    { id: 'niuniu',     name: '牛牛',     icon: '🐂', players: '2-6人' },
    { id: 'paodekuai',  name: '跑得快',   icon: '🏃', players: '3-4人' },
    { id: 'guandan',    name: '掼蛋',     icon: '🥚', players: '4人' },
  ];

  start(): void {
    // 显示玩家信息
    if (this.userLabel) {
      this.userLabel.string = `玩家: ${nakamaClient.getSession()?.username || '...'}`;
    }

    // 注册 Tab 切换
    this.initTabs();

    // 初始化面板显示
    this.switchPanel(Tab.GAME_LIST);

    // 创建游戏列表（原有逻辑）
    this.createGameList();

    // 拉取底部余额
    this.fetchCoin();

    // 排行榜与战绩在初次打开时拉取，但需要等待面板显示时再拉取
    // 这里默认拉一次，后续切换时也会拉取
    this.updateLeaderboard();
    this.updateHistory();
  }

  // --------------------------------------------------------
  // Tab 切换
  // --------------------------------------------------------
  private initTabs(): void {
    if (this.tabGameListBtn) {
      this.tabGameListBtn.node.on(Button.EventType.CLICK, () => this.switchPanel(Tab.GAME_LIST), this);
    }
    if (this.tabLeaderboardBtn) {
      this.tabLeaderboardBtn.node.on(Button.EventType.CLICK, () => this.switchPanel(Tab.LEADERBOARD), this);
    }
    if (this.tabHistoryBtn) {
      this.tabHistoryBtn.node.on(Button.EventType.CLICK, () => this.switchPanel(Tab.HISTORY), this);
    }
  }

  private switchPanel(tab: Tab): void {
    this.currentTab = tab;

    if (this.gameListPanel) this.gameListPanel.active = (tab === Tab.GAME_LIST);
    if (this.leaderboardPanel) this.leaderboardPanel.active = (tab === Tab.LEADERBOARD);
    if (this.historyPanel) this.historyPanel.active = (tab === Tab.HISTORY);

    // 切换到对应面板时刷新数据
    if (tab === Tab.LEADERBOARD) {
      this.updateLeaderboard();
    } else if (tab === Tab.HISTORY) {
      this.updateHistory();
    }
  }

  // --------------------------------------------------------
  // 游戏列表（原有逻辑）
  // --------------------------------------------------------
  private createGameList(): void {
    if (!this.gameListContainer) return;

    // 清空原有内容，避免重复生成
    this.gameListContainer.destroyAllChildren();

    this.games.forEach((game, i) => {
      const btn = this.createGameButton(game, i);
      this.gameListContainer!.addChild(btn);
    });
  }

  private createGameButton(game: GameInfo, index: number): Node {
    const btn = new Node(`GameBtn_${game.id}`);
    const label = btn.addComponent(Label);
    label.string = `${game.icon} ${game.name}\n${game.players}`;
    label.fontSize = 18;
    label.lineHeight = 24;

    btn.setPosition(0, -60 - index * 50, 0);

    const button = btn.addComponent(Button);
    button.node.on(Button.EventType.CLICK, () => this.onGameSelected(game.id), this);

    return btn;
  }

  private async onGameSelected(gameType: string): Promise<void> {
    try {
      const playersNeeded: Record<string, number> = { doudizhu: 3, texas: 2, zhaijinhua: 2, niuniu: 2, paodekuai: 3, guandan: 4 };
      const min = playersNeeded[gameType] || 2;
      await nakamaClient.matchmakerAdd(`+label.game_type:${gameType}`, min, min);
    } catch {
      try { await nakamaClient.createMatch(gameType); } catch { /* 忽略 */ }
    }
    director.loadScene('MatchScene');
  }

  // --------------------------------------------------------
  // 排行榜面板
  // --------------------------------------------------------
  private async updateLeaderboard(): Promise<void> {
    if (!this.leaderboardContent) return;

    // 拉取数据
    const data = await this.callRpc<{ leaderboard: LeaderboardEntry[] }>('leaderboard', {
      game: this.currentGameFilter === 'all' ? '' : this.currentGameFilter,
    });
    const list = data?.leaderboard || [];

    // 重新生成子项
    this.leaderboardContent.destroyAllChildren();

    if (list.length === 0) {
      this.addEmptyTip(this.leaderboardContent, '暂无排行数据');
      return;
    }

    list.forEach((entry, idx) => {
      const item = this.createLeaderboardItem(entry);
      item.setPosition(0, -idx * 60, 0);
      this.leaderboardContent!.addChild(item);
    });
  }

  private createLeaderboardItem(entry: LeaderboardEntry): Node {
    const node = new Node('LeaderboardItem');
    const label = node.addComponent(Label);
    const winPercent = ((entry.winRate || 0) * 100).toFixed(1);
    label.string = `${entry.rank || '?'}. ${entry.username || '...'}  ${entry.score || 0}\n胜率 ${winPercent}%`;
    label.fontSize = 16;
    label.lineHeight = 22;
    return node;
  }

  // --------------------------------------------------------
  // 战绩面板
  // --------------------------------------------------------
  private async updateHistory(): Promise<void> {
    if (!this.historyContent) return;

    const data = await this.callRpc<{ history: HistoryEntry[] }>('game_history', {
      count: 20,
      game: this.currentGameFilter === 'all' ? '' : this.currentGameFilter,
    });
    const list = data?.history || [];

    this.historyContent.destroyAllChildren();

    if (list.length === 0) {
      this.addEmptyTip(this.historyContent, '暂无对局记录');
      return;
    }

    list.forEach((entry, idx) => {
      const item = this.createHistoryItem(entry);
      item.setPosition(0, -idx * 60, 0);
      this.historyContent!.addChild(item);
    });
  }

  private createHistoryItem(entry: HistoryEntry): Node {
    const node = new Node('HistoryItem');
    const label = node.addComponent(Label);
    const timeStr = entry.timestamp ? new Date(entry.timestamp).toLocaleString() : '--';
    const changeStr = entry.scoreChange >= 0 ? `+${entry.scoreChange}` : `${entry.scoreChange}`;
    label.string = `${entry.gameType || '--'}  ${timeStr}\n${entry.result || '--'}  ${changeStr} 分`;
    label.fontSize = 14;
    label.lineHeight = 20;
    return node;
  }

  // --------------------------------------------------------
  // 底部金币余额
  // --------------------------------------------------------
  private async fetchCoin(): Promise<void> {
    if (!this.coinLabel) return;
    try {
      const data = await this.callRpc<{ coins: number }>('wallet', {});
      const coins = data?.coins ?? 0;
      this.coinLabel.string = `金币: ${coins.toLocaleString()}`;
    } catch {
      this.coinLabel.string = '金币: ---';
    }
  }

  // --------------------------------------------------------
  // RPC 通用调用（兼容 NakamaClient 可能的实现）
  // --------------------------------------------------------
  private async callRpc<T = any>(funcName: string, payload: any): Promise<T> {
    try {
      // 如果 NakamaClient 实例提供了 rpc 方法则直接调用
      if (typeof (nakamaClient as any).rpc === 'function') {
        return await (nakamaClient as any).rpc(funcName, payload);
      }

      const session = nakamaClient.getSession();
      const client = (nakamaClient as any).client;
      if (client && session) {
        return await client.rpc(session, funcName, payload);
      }

      // HTTP 兜底
      const token = session ? session.token : '';
      const resp = await fetch(`http://${this.host}:${this.port}/v2/rpc/${funcName}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      return await resp.json();
    } catch (e) {
      console.error(`RPC ${funcName} failed`, e);
      return {} as T;
    }
  }

  // --------------------------------------------------------
  // 通用辅助
  // --------------------------------------------------------
  private addEmptyTip(parent: Node, msg: string): void {
    const tip = new Node('EmptyTip');
    const label = tip.addComponent(Label);
    label.string = msg;
    label.fontSize = 16;
    tip.setPosition(0, 0, 0);
    parent.addChild(tip);
  }
}
