// 结算场景
import Phaser from 'phaser';
import nakama from '../../net/nakama.js';

export default class ResultScene extends Phaser.Scene {
  constructor() {
    super('ResultScene');
  }

  init(data) {
    this.resultData = data.result || {};
  }

  create() {
    const { width, height } = this.cameras.main;
    this.cameras.main.setBackgroundColor('#1a237e');

    const result = this.resultData;

    // 标题
    const isWin = this.didIWin();
    const titleText = isWin ? '🎉 你赢了！' : '😞 你输了';
    const titleColor = isWin ? '#ffd740' : '#90a4ae';

    this.add.text(width / 2, height / 3 - 30, titleText, {
      fontSize: '48px', fontFamily: 'Arial', color: titleColor, fontStyle: 'bold',
    }).setOrigin(0.5);

    // 结算详情
    if (result.scores) {
      let y = height / 2;
      const scores = result.scores;
      Object.entries(scores).forEach(([pid, score], i) => {
        const label = pid.substring(0, 8);
        const sign = score > 0 ? '+' : '';
        const color = score > 0 ? '#66bb6a' : '#ef5350';
        this.add.text(width / 2 - 60, y + i * 35, `${label}...`, {
          fontSize: '16px', fontFamily: 'Arial', color: '#bdbdbd',
        }).setOrigin(0, 0.5);
        this.add.text(width / 2 + 60, y + i * 35, `${sign}${score}`, {
          fontSize: '16px', fontFamily: 'Arial', color, fontStyle: 'bold',
        }).setOrigin(0.5, 0.5);
      });
    }

    if (result.winners) {
      this.add.text(width / 2, height / 2 + 160, `赢家: ${result.winners.map(w => w.substring(0, 8)).join(', ')}`, {
        fontSize: '14px', fontFamily: 'Arial', color: '#66bb6a',
      }).setOrigin(0.5);
    }

    // 按钮
    const returnBtn = this.add.text(width / 2, height - 80, '[ 返回大厅 ]', {
      fontSize: '24px', fontFamily: 'Arial', color: '#ffd740',
      padding: { x: 24, y: 12 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });

    returnBtn.on('pointerover', () => returnBtn.setColor('#ffffff'));
    returnBtn.on('pointerout', () => returnBtn.setColor('#ffd740'));
    returnBtn.on('pointerup', () => {
      this.scene.start('LobbyScene');
    });
  }

  didIWin() {
    const { winners } = this.resultData;
    return winners.includes(nakama.userID);
  }
}
