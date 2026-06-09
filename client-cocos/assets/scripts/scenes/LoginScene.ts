// LoginScene — 赌场风格登录页

import { _decorator, Component, Camera, director } from 'cc';
import nakamaClient from '../net/NakamaClient';
import { C, S, mkPanel, mkLabel, mkBtn } from '../core/Theme';
const { ccclass } = _decorator;

@ccclass('LoginScene')
export class LoginScene extends Component {
  async start(): Promise<void> {
    const cam = this.node.getComponentInChildren(Camera);
    if (cam) cam.backgroundColor = C.BG;

    const canvas = this.node.getChildByName('Canvas');
    if (!canvas) return;
    const L = canvas.layer;

    // ── 中央面板 ──
    const panel = mkPanel(canvas, 'Panel', 0, 20, 420, 340, C.PANEL, L);

    // 标题
    mkLabel(panel, '🃏', 64, 0, 120, 120, 72, C.GOLD, L);
    mkLabel(panel, '棋 牌 大 厅', 30, 0, 60, 280, 40, C.WHITE, L);
    mkLabel(panel, 'Card Game Hall', 14, 0, 30, 280, 22, C.DIM, L);

    // 分隔线
    const sep = mkPanel(panel, 'Sep', 0, 5, 300, 2, C.GOLD_DIM, L);

    // 状态文字
    const status = mkLabel(panel, '连接服务器中...', 16, 0, -40, 340, 30, C.GRAY, L);

    // 连接步骤
    const steps = [
      mkLabel(panel, '🔑', 20, -110, -72, 60, 28, C.DIM, L),
      mkLabel(panel, '🌐', 20, 0, -72, 60, 28, C.DIM, L),
      mkLabel(panel, '✅', 20, 110, -72, 60, 28, C.DIM, L),
    ];

    // ── 连接 Nakama ──
    try {
      this.setStep(steps, 0, '🔑'); status.string = '设备认证中...';
      nakamaClient.init('defaultkey', '127.0.0.1', '7350', false);
      await nakamaClient.authenticateDevice(this.deviceId(), true, 'Player');

      this.setStep(steps, 1, '🌐'); status.string = '连接游戏服务器...';
      await nakamaClient.connectSocket(false, false, true);

      this.setStep(steps, 2, '✅');
      status.string = '欢迎回来!';
      status.color = C.GREEN;
      this.scheduleOnce(() => director.loadScene('LobbyScene'), 0.8);
    } catch (err: any) {
      status.string = err.message?.slice(0, 40) || '连接失败';
      status.color = C.RED;
      mkBtn(panel, '重新连接', 0, -120, 160, S.BTN_H, C.GOLD_DIM, C.WHITE, () => director.loadScene('LoginScene'), L);
    }
  }

  private setStep(steps: any[], idx: number, icon: string): void {
    for (let i = 0; i <= idx; i++) {
      if (steps[i]) { steps[i].string = icon; steps[i].color = C.GREEN; }
    }
  }

  private deviceId(): string {
    const k = 'nk_device_id';
    let id = typeof localStorage !== 'undefined' ? localStorage.getItem(k) : null;
    if (!id) { id = 'device-' + crypto.randomUUID(); if (typeof localStorage !== 'undefined') localStorage.setItem(k, id); }
    return id!;
  }
}
