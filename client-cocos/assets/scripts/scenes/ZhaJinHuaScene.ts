// 扎金花牌桌 — Cocos Creator 4.0
// 使用 Nakama real-time match 同步状态

import { _decorator, Component, Node, Label, Button, Sprite, Color, director } from 'cc';
import nakamaClient, { OP_CODES } from '../net/NakamaClient';
const { ccclass, property } = _decorator;

@ccclass('ZhaJinHuaScene')
export class ZhaJinHuaScene extends Component {
  @property(Label) player0Label: Label | null = null;
  @property(Label) player1Label: Label | null = null;
  @property(Label) player2Label: Label | null = null;
  @property(Label) handLabel1: Label | null = null;
  @property(Label) handLabel2: Label | null = null;
  @property(Label) handLabel3: Label | null = null;
  @property(Label) potLabel: Label | null = null;
  @property(Label) betLabel: Label | null = null; // 当前下注额

  @property(Button) seeBtn: Button | null = null;
  @property(Button) darkBtn: Button | null = null;
  @property(Button) callBtn: Button | null = null;
  @property(Button) raiseBtn: Button | null = null;
  @property(Button) foldBtn: Button | null = null;
  @property(Button) compareBtn: Button | null = null;

  private isMyTurn: boolean = false;

  start(): void {
    this.setButtonsActive(false);

    nakamaClient.onMatchData((data) => this.onMatchData(data));
    nakamaClient.onMatchPresence((p) => console.log('[ZhaJinHua] Presence:', p));

    this.seeBtn?.node.on(Button.EventType.CLICK, this.onSee, this);
    this.darkBtn?.node.on(Button.EventType.CLICK, this.onDark, this);
    this.callBtn?.node.on(Button.EventType.CLICK, this.onCall, this);
    this.raiseBtn?.node.on(Button.EventType.CLICK, this.onRaise, this);
    this.foldBtn?.node.on(Button.EventType.CLICK, this.onFold, this);
    this.compareBtn?.node.on(Button.EventType.CLICK, this.onCompare, this);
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
    const players = state.players || [];
    const labels = [this.player0Label, this.player1Label, this.player2Label];
    labels.forEach((label, i) => {
      if (!label) return;
      const p = players[i] || {};
      const name = p.id || '等待...';
      const displayName = name === nakamaClient.getSession()?.user_id ? '你' : name.slice(0,6);
      const chips = p.chips ?? 0;
      const bet = p.bet ?? 0;
      const seen = p.seen ? '看牌' : '暗牌';
      const folded = p.folded ? ' (弃牌)' : '';
      label.string = `${displayName}\n筹码:${chips} 下注:${bet} ${seen}${folded}`;
      label.color = (state.turn === p.id) ? Color.YELLOW : Color.WHITE;
    });

    // 手牌
    if (self?.hand) {
      if (self.hand[0] && this.handLabel1) this.handLabel1.string = self.hand[0];
      if (self.hand[1] && this.handLabel2) this.handLabel2.string = self.hand[1];
      if (self.hand[2] && this.handLabel3) this.handLabel3.string = self.hand[2];
    }

    // 底池
    if (this.potLabel) {
      this.potLabel.string = `底池: ${state.pot ?? 0}`;
    }

    // 当前下注
    if (this.betLabel) {
      this.betLabel.string = `当前注: ${state.current_bet ?? 0}`;
    }

    this.isMyTurn = (state.turn === nakamaClient.getSession()?.user_id);
    const gameActive = !state.game_over;
    this.setButtonsActive(gameActive && this.isMyTurn);
  }

  private setButtonsActive(active: boolean): void {
    this.seeBtn?.node.setActive(active);
    this.darkBtn?.node.setActive(active);
    this.callBtn?.node.setActive(active);
    this.raiseBtn?.node.setActive(active);
    this.foldBtn?.node.setActive(active);
    this.compareBtn?.node.setActive(active);
  }

  private onSee(): void {
    this.sendAction(OP_CODES.ZHAJINHUA_SEE, {});
  }
  private onDark(): void {
    this.sendAction(OP_CODES.ZHAJINHUA_DARK, {});
  }
  private onCall(): void {
    this.sendAction(OP_CODES.ZHAJINHUA_CALL, {});
  }
  private onRaise(): void {
    this.sendAction(OP_CODES.ZHAJINHUA_RAISE, { amount: 10 });
  }
  private onFold(): void {
    this.sendAction(OP_CODES.ZHAJINHUA_FOLD, {});
  }
  private onCompare(): void {
    this.sendAction(OP_CODES.ZHAJINHUA_COMPARE, {});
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
