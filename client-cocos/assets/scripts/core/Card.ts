// Card.ts — 卡牌视觉组件（无外部图片素材，纯代码渲染）
// 使用 Unicode 花色 + CSS 渐变模拟牌面

import { _decorator, Component, Node, Label, UITransform, Sprite, Color, tween, v3 } from 'cc';
const { ccclass, property } = _decorator;

export const SUIT = { SPADE: 0, HEART: 1, DIAMOND: 2, CLUB: 3, JOKER: 4 } as const;
export const SUIT_EMOJI = ['♠', '♥', '♦', '♣', '🃏'];
export const SUIT_COLOR = [0x212121, 0xd32f2f, 0xd32f2f, 0x212121, 0xff9800];

export function cardDisplay(cardStr: string): string {
  if (cardStr === 'SJ') return '🃏';
  if (cardStr === 'BJ') return '👑';
  const suit = cardStr[0];
  const rank = cardStr.slice(1);
  const emoji: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
  return `${rank}${emoji[suit] || suit}`;
}

export function cardColor(cardStr: string): Color {
  const suit = cardStr[0];
  if (suit === 'H' || suit === 'D') return new Color(200, 50, 50, 255);
  if (cardStr === 'SJ' || cardStr === 'BJ') return new Color(255, 152, 0, 255);
  return new Color(30, 30, 30, 255);
}

@ccclass('Card')
export class Card extends Component {
  @property suit: number = 0;
  @property rank: number = 0;
  @property faceUp: boolean = true;

  private _label: Label | null = null;
  private _bg: Sprite | null = null;

  onLoad(): void {
    // Add background
    this._bg = this.node.addComponent(Sprite);
    this._bg.color = new Color(255, 255, 255, 255);

    // Add label
    const labelNode = new Node('CardLabel');
    this._label = labelNode.addComponent(Label);
    this._label.fontSize = 18;
    this._label.lineHeight = 22;
    this.node.addChild(labelNode);

    // Ensure UITransform
    const ui = this.node.getComponent(UITransform) || this.node.addComponent(UITransform);
    ui.setContentSize(52, 72);
  }

  /** 设置牌面文字并更新颜色 */
  setCard(cardStr: string): void {
    if (!this._label) return;
    this._label.string = cardDisplay(cardStr);
    this._label.color = cardColor(cardStr);

    if (cardStr === 'SJ' || cardStr === 'BJ') {
      if (this._bg) this._bg.color = new Color(255, 248, 200, 255);
    } else {
      if (this._bg) this._bg.color = new Color(255, 255, 255, 255);
    }
  }

  /** 牌背 */
  setFaceDown(): void {
    if (this._label) this._label.string = '🂠';
    if (this._bg) this._bg.color = new Color(30, 60, 120, 255);
  }

  /** 选中上移 */
  setSelected(raised: boolean): void {
    const targetY = raised ? 18 : 0;
    tween(this.node).to(0.15, { position: v3(this.node.position.x, targetY, 0) }).start();
  }

  /** 弃牌飞出 */
  playDiscard(targetX: number, targetY: number): void {
    tween(this.node)
      .to(0.35, { position: v3(targetX, targetY, 0), scale: v3(0.6, 0.6, 1) })
      .start();
  }
}
