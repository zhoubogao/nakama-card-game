// 游戏大厅场景
import Phaser from 'phaser';
import nakama, { OP } from '../../net/nakama.js';

export default class LobbyScene extends Phaser.Scene {
  constructor() {
    super('LobbyScene');
  }

  create() {
    const { width, height } = this.cameras.main;
    this.cameras.main.setBackgroundColor('#1a3a2a');

    // 标题栏
    this.add.text(width / 2, 40, '🎴 棋牌大厅', {
      fontSize: '36px', fontFamily: 'Arial', color: '#ffd700', fontStyle: 'bold',
    }).setOrigin(0.5);

    // 游戏选择卡片
    const games = [
      { id: 'doudizhu', name: '斗地主', icon: '🃏', players: '3人', desc: '经典斗地主' },
      { id: 'texas', name: '德州扑克', icon: '♠️', players: '2-9人', desc: 'Texas Hold\'em' },
      { id: 'zhaijinhua', name: '扎金花', icon: '🎭', players: '2-6人', desc: '拼胆量比手气' },
      { id: 'niuniu', name: '牛牛', icon: '🐂', players: '2-6人', desc: '五张牌斗牛' },
      { id: 'paodekuai', name: '跑得快', icon: '🏃', players: '3-4人', desc: '谁跑得快谁赢' },
      { id: 'guandan', name: '掼蛋', icon: '🥚', players: '4人', desc: '苏皖经典' },
    ];

    const cardW = 180;
    const cardH = 120;
    const gapX = 20;
    const gapY = 16;
    const cols = 3;
    const startX = (width - (cols * cardW + (cols - 1) * gapX)) / 2 + cardW / 2;
    const startY = 160;

    games.forEach((game, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = startX + col * (cardW + gapX);
      const y = startY + row * (cardH + gapY);

      // 卡片背景
      const bg = this.add.graphics();
      bg.fillStyle(0x1b5e20, 1);
      bg.fillRoundedRect(x - cardW / 2, y - cardH / 2, cardW, cardH, 12);
      bg.lineStyle(2, 0x4caf50, 1);
      bg.strokeRoundedRect(x - cardW / 2, y - cardH / 2, cardW, cardH, 12);

      // 图标和文字
      this.add.text(x, y - 20, game.icon, { fontSize: '32px' }).setOrigin(0.5);
      this.add.text(x, y + 15, game.name, {
        fontSize: '18px', fontFamily: 'Arial', color: '#ffffff', fontStyle: 'bold',
      }).setOrigin(0.5);
      this.add.text(x, y + 37, `${game.players} | ${game.desc}`, {
        fontSize: '11px', fontFamily: 'Arial', color: '#a5d6a7',
      }).setOrigin(0.5);

      // 点击区域
      const hitZone = this.add.zone(x, y, cardW, cardH).setInteractive({ useHandCursor: true });
      hitZone.on('pointerover', () => {
        bg.clear();
        bg.fillStyle(0x2e7d32, 1);
        bg.fillRoundedRect(x - cardW / 2, y - cardH / 2, cardW, cardH, 12);
        bg.lineStyle(2, 0x81c784, 1);
        bg.strokeRoundedRect(x - cardW / 2, y - cardH / 2, cardW, cardH, 12);
      });
      hitZone.on('pointerout', () => {
        bg.clear();
        bg.fillStyle(0x1b5e20, 1);
        bg.fillRoundedRect(x - cardW / 2, y - cardH / 2, cardW, cardH, 12);
        bg.lineStyle(2, 0x4caf50, 1);
        bg.strokeRoundedRect(x - cardW / 2, y - cardH / 2, cardW, cardH, 12);
      });
      hitZone.on('pointerup', () => {
        this.startGame(game.id);
      });
    });

    // 底部状态栏
    const infoY = height - 30;
    this.add.text(20, infoY, `Player: ${nakama.userID?.substring(0, 8)}...`, {
      fontSize: '12px', fontFamily: 'Arial', color: '#666',
    }).setOrigin(0, 0.5);

    // 快速匹配按钮
    const quickBtn = this.add.text(width - 20, infoY, '⚡ 快速匹配', {
      fontSize: '14px', fontFamily: 'Arial', color: '#ffd740', padding: { x: 12, y: 6 },
    }).setOrigin(1, 0.5).setInteractive({ useHandCursor: true });

    quickBtn.on('pointerover', () => quickBtn.setColor('#ffffff'));
    quickBtn.on('pointerout', () => quickBtn.setColor('#ffd740'));
    quickBtn.on('pointerup', () => this.startGame('doudizhu'));
  }

  async startGame(gameType) {
    try {
      // 显示加载
      const { width, height } = this.cameras.main;
      const loadingText = this.add.text(width / 2, height / 2, `正在匹配 ${gameType}...`, {
        fontSize: '20px', fontFamily: 'Arial', color: '#ffd740',
      }).setOrigin(0.5).setDepth(100);

      await nakama.findOrCreateMatch(gameType);

      loadingText.destroy();

      // 进入对应游戏场景
      switch (gameType) {
        case 'doudizhu':
          this.scene.start('MatchScene', { gameType: 'doudizhu' });
          break;
        case 'texas':
          this.scene.start('MatchScene', { gameType: 'texas' });
          break;
        default:
          this.scene.start('MatchScene', { gameType });
      }
    } catch (err) {
      console.error('[Lobby] Matchmaking failed:', err);
    }
  }
}
