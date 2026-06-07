// 德州扑克牌桌 — Cocos Creator 4.0
// 使用 Nakama real-time match 同步状态

import { _decorator, Component, Node, Label, Button, Sprite, Color, director } from 'cc';
import nakamaClient, { OP_CODES } from '../net/NakamaClient';
const { ccclass, property } = _decorator;

@ccclass('TexasScene')
export class TexasScene extends Component {
  // ─── UI 绑定 ───
  @property(Label) player0Label: Label | null = null;
  @property(Label) player1Label: Label | null = null;
  @property(Label) player2Label: Label | null = null;
  @property(Label) handLabel1: Label | null = null;   // 手牌第一张
  @property(Label) handLabel2: Label | null = null;   // 手牌第二张
  @property(Label) communityLabel: Label | null = null; // 社区牌（5张）
  @property(Label) potLabel: Label | null = null;
  @property(Label) phaseLabel: Label | null = null;

  @property(Button) foldBtn: Button | null = null;
  @property(Button) callBtn: Button | null = null;
  @property(Button) raiseBtn: Button | null = null;
  @property(Button) allInBtn: Button | null = null;

  private isMyTurn: boolean = false;

  start(): void {
    this.setButtonsActive(false);

    // 监听 Nakama 消息
    nakamaClient.onMatchData((data) => this.onMatchData(data));
    nakamaClient.onMatchPresence((p) => console.log('[Texas] Presence:', p));

    // 按钮事件
    this.foldBtn?.node.on(Button.EventType.CLICK, this.onFold, this);
    this.callBtn?.node.on(Button.EventType.CLICK, this.onCall, this);
    this.raiseBtn?.node.on(Button.EventType.CLICK, this.onRaise, this);
    this.allInBtn?.node.on(Button.EventType.CLICK, this.onAllIn, this);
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
    // 玩家显示
    const players = state.players || [];
    const labels = [this.player0Label, this.player1Label, this.player2Label];
    labels.forEach((label, i) => {
      if (!label) return;
      const p = players[i] || {};
      const name = p.id || '等待...';
      const displayName = name === nakamaClient.getSession()?.user_id ? '你' : name.slice(0,6);
      const chips = p.chips ?? 0;
      const bet = p.bet ?? 0;
      const folded = p.folded ? ' (弃牌)' : '';
      label.string = `${displayName}\n筹码:${chips} 下注:${bet}${folded}`;
      label.color = (state.turn === p.id) ? Color.YELLOW : Color.WHITE;
    });

    // 手牌
    if (self?.hand) {
      if (self.hand[0] && this.handLabel1) this.handLabel1.string = self.hand[0];
      if (self.hand[1] && this.handLabel2) this.handLabel2.string = self.hand[1];
    }

    // 社区牌
    if (this.communityLabel) {
      const comm = state.community_cards || [];
      this.communityLabel.string = comm.length ? `社区牌: ${comm.join(' ')}` : '';
    }

    // 底池
    if (this.potLabel) {
      this.potLabel.string = `底池: ${state.pot ?? 0}`;
    }

    // 回合
    if (this.phaseLabel) {
      const phaseMap: Record<string,string> = {
        preflop: 'Pre‑Flop',
        flop: 'Flop',
        turn: 'Turn',
        river: 'River',
        showdown: '摊牌'
      };
      this.phaseLabel.string = phaseMap[state.phase] || state.phase || '';
    }

    this.isMyTurn = (state.turn === nakamaClient.getSession()?.user_id);
    const gameActive = state.phase && state.phase !== 'showdown' && !state.game_over;
    this.setButtonsActive(gameActive && this.isMyTurn);
  }

  private setButtonsActive(active: boolean): void {
    this.foldBtn?.node.setActive(active);
    this.callBtn?.node.setActive(active);
    this.raiseBtn?.node.setActive(active);
    this.allInBtn?.node.setActive(active);
  }

  // ─── 动作 ───
  private onFold(): void {
    this.sendAction(OP_CODES.TEXAS_FOLD, {});
  }
  private onCall(): void {
    this.sendAction(OP_CODES.TEXAS_CALL, {});
  }
  private onRaise(): void {
    // 简单固定加注额，服务端会验证
    this.sendAction(OP_CODES.TEXAS_RAISE, { amount: 10 });
  }
  private onAllIn(): void {
    this.sendAction(OP_CODES.TEXAS_ALL_IN, {});
  }

  private sendAction(opCode: number, payload: any): void {
    const matchId = nakamaClient.getMatchId();
    if (!matchId) return;
    nakamaClient.sendMatchState(matchId, opCode, payload);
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
