// 游戏大厅 — Cocos Creator 4.0
// 选游戏 → 匹配 → 进牌桌

import { _decorator, Component, Node, Label, director, Button } from 'cc';
import nakamaClient from '../net/NakamaClient';
const { ccclass, property } = _decorator;

interface GameInfo {
  id: string;
  name: string;
  icon: string;
  players: string;
}

@ccclass('LobbyScene')
export class LobbyScene extends Component {
  @property(Label)  userLabel: Label | null = null;
  @property(Node)   gameListContainer: Node | null = null;
  @property(Node)   gameBtnPrefab: Node | null = null;

  private games: GameInfo[] = [
    { id: 'doudizhu',   name: '斗地主',   icon: '🃏', players: '3人' },
    { id: 'texas',      name: '德州扑克', icon: '♠️', players: '2-9人' },
    { id: 'zhaijinhua', name: '扎金花',   icon: '🎭', players: '2-6人' },
    { id: 'niuniu',     name: '牛牛',     icon: '🐂', players: '2-6人' },
    { id: 'paodekuai',  name: '跑得快',   icon: '🏃', players: '3-4人' },
    { id: 'guandan',    name: '掼蛋',     icon: '🥚', players: '4人' },
  ];

  start(): void {
    if (this.userLabel) {
      this.userLabel.string = `玩家: ${nakamaClient.getSession()?.username || '...'}`;
    }
    this.createGameList();
  }

  private createGameList(): void {
    if (!this.gameListContainer) return;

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
      // 匹配器或直接创建 match
      const playersNeeded = { doudizhu: 3, texas: 2, zhaijinhua: 2, niuniu: 2, paodekuai: 3, guandan: 4 }[gameType] || 2;
      await nakamaClient.matchmakerAdd(`+label.game_type:${gameType}`, playersNeeded, playersNeeded);
    } catch {
      // 匹配失败则直接创建 match
      try { await nakamaClient.createMatch(gameType); } catch {}
    }
    director.loadScene('MatchScene');
  }
}
