// 斗地主牌桌 — Cocos Creator 4.0
// 使用 Nakama real-time match 同步状态

import { _decorator, Component, Node, Label, Button, Sprite, Color, director } from 'cc';
import nakamaClient, { OP_CODES } from '../net/NakamaClient';
import { DouDiZhuEngine } from '../game/DouDiZhuEngine';
const { ccclass, property } = _decorator;

@ccclass('MatchScene')
export class MatchScene extends Component {
  // ─── 编辑器绑定 ───
  @property(Label) player0Label: Label | null = null; // 自己 (下)
  @property(Label) player1Label: Label | null = null; // 左
  @property(Label) player2Label: Label | null = null; // 右
  @property(Label) bottomLabel: Label | null = null;  // 底牌
  @property(Label) lastPlayLabel: Label | null = null;// 出牌区
  @property(Node)  handContainer: Node | null = null; // 手牌容器
  @property(Node)  cardPrefab: Node | null = null;    // 牌预制体
  @property(Button) playBtn: Button | null = null;
  @property(Button) passBtn: Button | null = null;
  @property(Node)   bidContainer: Node | null = null; // 叫分按钮组

  // ─── 状态 ───
  private engine = new DouDiZhuEngine();
  private myHand: string[] = [];
  private selectedIndices: number[] = [];
  private isMyTurn: boolean = false;

  start(): void {
    this.playBtn?.node.setActive(false);
    this.passBtn?.node.setActive(false);
    this.bidContainer?.setActive(false);

    // 监听 Nakama match 消息
    nakamaClient.onMatchData((data) => this.onMatchData(data));
    nakamaClient.onMatchPresence((p) => console.log('[Match] Presence:', p));
  }

  private onMatchData(matchData: any): void {
    const raw = matchData.data;
    if (!raw) return;

    let msg: any;
    if (raw instanceof Uint8Array) {
      msg = JSON.parse(new TextDecoder().decode(raw));
    } else {
      msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
    }

    if (msg.state) this.syncState(msg.state, msg.self);
    else if (msg.result) this.showResult(msg.result);
  }

  private syncState(state: any, self: any): void {
    // 玩家信息
    const labels = [this.player0Label, this.player1Label, this.player2Label];
    const players = state.players || [];
    labels.forEach((label, i) => {
      if (!label) return;
      const pid = players[i] || '等待...';
      const remain = state.remain ? state.remain[i] : '?';
      const isMe = pid === nakamaClient.getSession()?.user_id;
      const star = pid === state.landlord ? '👑' : '';
      label.string = `${isMe ? '你' : pid.slice(0,6)}\n🃏×${remain} ${star}`;
      label.color = pid === state.turn ? Color.YELLOW : Color.WHITE;
    });

    // 手牌
    if (self?.hand) {
      this.myHand = self.hand;
      this.renderHand();
    }

    // 底牌
    if (state.bottom_cards?.length && this.bottomLabel) {
      this.bottomLabel.string = `底牌: ${state.bottom_cards.join(' ')}`;
    }

    // 最近出牌
    if (this.lastPlayLabel) {
      if (state.last_play) {
        this.lastPlayLabel.string = `${state.last_play.player?.slice(0,6)}: ${state.last_play.cards?.join(' ')}`;
      } else {
        this.lastPlayLabel.string = '';
      }
    }

    // 按钮
    this.isMyTurn = (state.turn === nakamaClient.getSession()?.user_id);
    this.playBtn?.node.setActive(state.phase === 'playing' && this.isMyTurn);
    const canPass = state.phase === 'playing' && this.isMyTurn &&
      state.last_play && state.last_play.player !== nakamaClient.getSession()?.user_id;
    this.passBtn?.node.setActive(canPass);
    this.bidContainer?.setActive(state.phase === 'bidding' && this.isMyTurn);
  }

  private renderHand(): void {
    if (!this.handContainer || !this.cardPrefab) return;
    this.handContainer.removeAllChildren();

    const cardW = 60;
    const startX = -(this.myHand.length * cardW * 0.4) / 2;

    this.myHand.forEach((cardStr, i) => {
      const card = cc.instantiate(this.cardPrefab!);
      card.setPosition(startX + i * cardW * 0.4, this.selectedIndices.includes(i) ? -20 : 0, 0);

      const label = card.getComponentInChildren(Label);
      if (label) label.string = cardStr;

      card.on(Node.EventType.TOUCH_END, () => {
        const idx = this.selectedIndices.indexOf(i);
        if (idx >= 0) this.selectedIndices.splice(idx, 1);
        else this.selectedIndices.push(i);
        this.renderHand();
      });

      this.handContainer!.addChild(card);
    });
  }

  // ─── 操作 ───
  onPlay(): void {
    if (!this.isMyTurn) return;
    const cards = this.selectedIndices.sort((a,b)=>a-b).map(i=>this.myHand[i]);
    if (!cards.length) return;
    const matchId = nakamaClient.getMatchId()!;
    nakamaClient.sendMatchState(matchId, OP_CODES.PLAY, { cards });
    this.selectedIndices = [];
    this.renderHand();
  }

  onPass(): void {
    if (!this.isMyTurn) return;
    nakamaClient.sendMatchState(nakamaClient.getMatchId()!, OP_CODES.PASS, {});
  }

  onBid(score: number): void {
    nakamaClient.sendMatchState(nakamaClient.getMatchId()!, OP_CODES.BID, { score });
    this.bidContainer?.setActive(false);
  }

  private showResult(result: any): void {
    const win = result.winners?.includes(nakamaClient.getSession()?.user_id);
    const label = new Node('ResultLabel');
    const lbl = label.addComponent(Label);
    lbl.string = win ? '🎉 你赢了!' : '😞 你输了';
    lbl.fontSize = 48;
    label.setPosition(0, 100, 0);
    this.node.addChild(label);

    this.scheduleOnce(() => director.loadScene('LobbyScene'), 3);
  }
}
