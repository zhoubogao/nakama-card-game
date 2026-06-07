// 登录场景
import Phaser from 'phaser';
import nakama from '../../net/nakama.js';

export default class LoginScene extends Phaser.Scene {
  constructor() {
    super('LoginScene');
  }

  create() {
    const { width, height } = this.cameras.main;

    // 背景 (纯色)
    this.cameras.main.setBackgroundColor('#1a3a2a');

    // 标题
    this.add.text(width / 2, height / 3, '🃏 棋牌大厅', {
      fontSize: '48px',
      fontFamily: 'Arial, sans-serif',
      color: '#ffd700',
      fontStyle: 'bold',
    }).setOrigin(0.5);

    this.add.text(width / 2, height / 3 + 55, 'Nakama Card Game Hall', {
      fontSize: '18px',
      fontFamily: 'Arial, sans-serif',
      color: '#a5d6a7',
    }).setOrigin(0.5);

    // 状态文字
    const statusText = this.add.text(width / 2, height / 2 + 40, '正在连接服务器...', {
      fontSize: '16px',
      fontFamily: 'Arial, sans-serif',
      color: '#81c784',
    }).setOrigin(0.5);

    // 游戏列表 (静态展示)
    const games = ['斗地主', '德州扑克', '扎金花', '牛牛', '跑得快', '掼蛋'];
    let y = height / 2 + 100;
    games.forEach((name, i) => {
      this.add.text(width / 2 - 120 + (i % 3) * 120, y + Math.floor(i / 3) * 35, `• ${name}`, {
        fontSize: '14px', fontFamily: 'Arial', color: '#66bb6a',
      }).setOrigin(0, 0.5);
    });

    // 自动登录
    this.autoLogin(statusText);
  }

  async autoLogin(statusText) {
    try {
      nakama.init();
      const deviceID = localStorage.getItem('device_id') ||
        'device_' + Math.random().toString(36).substring(2, 15);
      localStorage.setItem('device_id', deviceID);

      statusText.setText('正在登录...');
      await nakama.login(deviceID);

      statusText.setText('正在连接游戏服务器...');
      await nakama.connectSocket();

      statusText.setText('✅ 连接成功！');
      this.time.delayedCall(800, () => {
        this.scene.start('LobbyScene');
      });

    } catch (err) {
      statusText.setText(`❌ 连接失败: ${err.message}`);
      statusText.setColor('#ef5350');

      // 重试按钮 (纯文字)
      const retryBtn = this.add.text(
        this.cameras.main.width / 2,
        this.cameras.main.height / 2 + 170,
        '[ 重新连接 ]',
        { fontSize: '20px', fontFamily: 'Arial', color: '#ffd740', padding: { x: 20, y: 10 } }
      ).setOrigin(0.5).setInteractive({ useHandCursor: true });

      retryBtn.on('pointerover', () => retryBtn.setColor('#ffffff'));
      retryBtn.on('pointerout', () => retryBtn.setColor('#ffd740'));
      retryBtn.on('pointerup', () => {
        statusText.setText('正在重新连接...');
        statusText.setColor('#81c784');
        retryBtn.destroy();
        this.autoLogin(statusText);
      });
    }
  }
}
