// 登录场景 — Cocos Creator 4.0
// 设备认证 + 连接 Nakama → 跳转大厅

import { _decorator, Component, Label, director } from 'cc';
import nakamaClient from '../net/NakamaClient';
const { ccclass, property } = _decorator;

@ccclass('LoginScene')
export class LoginScene extends Component {
  @property(Label)
  statusLabel: Label | null = null;

  private readonly host = '127.0.0.1';
  private readonly port = '7350';
  private readonly serverKey = 'defaultkey';

  async start(): Promise<void> {
    if (this.statusLabel) this.statusLabel.string = '连接中...';
    await this.connect();
  }

  private async connect(): Promise<void> {
    try {
      nakamaClient.init(this.serverKey, this.host, this.port, false);

      const deviceId = this.getDeviceId();
      await nakamaClient.authenticateDevice(deviceId, true, 'Player');

      if (this.statusLabel) this.statusLabel.string = '连接游戏服务器...';
      await nakamaClient.connectSocket(false, false, true);

      if (this.statusLabel) this.statusLabel.string = '✅ 就绪';
      this.scheduleOnce(() => director.loadScene('LobbyScene'), 0.6);

    } catch (err: any) {
      if (this.statusLabel) this.statusLabel.string = `连接失败: ${err.message}`;
    }
  }

  private getDeviceId(): string {
    const key = 'nk_device_id';
    let id = localStorage.getItem(key);
    if (!id) {
      id = 'device-' + crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return id;
  }
}
