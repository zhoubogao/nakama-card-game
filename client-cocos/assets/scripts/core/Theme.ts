// Theme — 棋牌大厅共享视觉主题

import { Color, Node, Label, UITransform, Sprite } from 'cc';

// ═══ 配色 ═══
export const C = {
  BG:        new Color(10, 42, 26, 255),     // 深绿背景
  PANEL:     new Color(13, 55, 34, 255),     // 面板绿
  PANEL_LIT: new Color(20, 70, 40, 255),     // 高亮面板
  GOLD:      new Color(255, 215, 0, 255),    // 金色
  GOLD_DIM:  new Color(200, 170, 30, 255),   // 暗金
  WHITE:     new Color(255, 255, 255, 255),  // 白
  GRAY:      new Color(180, 190, 180, 255),  // 灰
  DIM:       new Color(130, 145, 130, 255),  // 暗灰
  RED:       new Color(220, 60, 60, 255),    // 红
  GREEN:     new Color(76, 175, 80, 255),    // 绿
  ORANGE:    new Color(255, 152, 0, 255),    // 橙
  CARD_WHITE:new Color(248, 248, 245, 255),  // 牌面白
  CARD_RED:  new Color(200, 50, 50, 255),    // 红牌色
  CARD_BLACK:new Color(30, 30, 30, 255),     // 黑牌色
  CHIP_BLUE: new Color(40, 80, 180, 255),    // 筹码蓝
  TRANSPARENT: new Color(0,0,0,0),
};

// ═══ 尺寸 ═══
export const S = {
  W: 960, H: 640,                    // 设计分辨率
  CARD_W: 52, CARD_H: 74,           // 卡牌
  CARD_GAP: 22,                      // 手牌间距
  BTN_H: 44,                         // 按钮高度
  HEADER_H: 52,                      // 顶栏高度
  TAB_H: 36,                         // Tab 高度
};

// ═══ 工具方法 ═══

/** 创建纯色背景面板 */
export function mkPanel(parent: Node, name: string, x: number, y: number, w: number, h: number, color: Color, layer: number): Node {
  const n = new Node(name); n.layer = layer;
  const ui = n.addComponent(UITransform); ui.setContentSize(w, h);
  n.setPosition(x, y, 0);
  // 纯色背景用 Sprite（无色 texture = 纯色块）
  const sp = n.addComponent(Sprite);
  sp.color = color;
  parent.addChild(n);
  return n;
}

/** 创建文字标签 */
export function mkLabel(parent: Node, text: string, fontSize: number, x: number, y: number, w: number, h: number, color?: Color, layer?: number): Label {
  const n = new Node(); if (layer !== undefined) n.layer = layer;
  const l = n.addComponent(Label);
  l.string = text; l.fontSize = fontSize; l.lineHeight = fontSize + 6;
  l.color = color || C.WHITE;
  l.horizontalAlign = Label.HorizontalAlign.CENTER;
  l.verticalAlign = Label.VerticalAlign.CENTER;
  n.addComponent(UITransform).setContentSize(w, h);
  n.setPosition(x, y, 0);
  parent.addChild(n);
  return l;
}

/** 创建按钮 */
export function mkBtn(parent: Node, text: string, x: number, y: number, w: number, h: number, bgColor: Color, textColor: Color, cb: () => void, layer?: number): Node {
  const n = new Node('Btn'); if (layer !== undefined) n.layer = layer;
  n.addComponent(UITransform).setContentSize(w, h);
  n.setPosition(x, y, 0);
  const sp = n.addComponent(Sprite);
  sp.color = bgColor;
  const lbl = new Node(); if (layer !== undefined) lbl.layer = layer;
  const l = lbl.addComponent(Label);
  l.string = text; l.fontSize = 16; l.lineHeight = 20;
  l.color = textColor;
  l.horizontalAlign = Label.HorizontalAlign.CENTER;
  l.verticalAlign = Label.VerticalAlign.CENTER;
  lbl.addComponent(UITransform).setContentSize(w - 8, h - 4);
  n.addChild(lbl);
  n.on(Node.EventType.TOUCH_END, cb);
  parent.addChild(n);
  return n;
}
