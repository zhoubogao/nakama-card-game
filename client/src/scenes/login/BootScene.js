// 资源加载场景
import Phaser from 'phaser';

export default class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  preload() {
    // 显示加载进度
    const { width, height } = this.cameras.main;
    const bar = this.add.graphics();
    const progressText = this.add.text(width / 2, height / 2 - 30, '加载中...', {
      fontSize: '24px', fill: '#fff', fontFamily: 'Arial',
    }).setOrigin(0.5);

    this.load.on('progress', (value) => {
      bar.clear();
      bar.fillStyle(0x4caf50, 1);
      bar.fillRect(width / 2 - 150, height / 2, 300 * value, 20);
    });

    // 加载资源 (占位: 实际用 Canvas 绘制卡牌)
    this.load.image('card_back', 'assets/card_back.png');
    this.load.image('table_bg', 'assets/table_bg.png');

    // 如果图片不存在，用纯色占位
    this.load.on('loaderror', (file) => {
      console.warn('[Boot] Failed to load:', file.key, '(will use canvas fallback)');
    });
  }

  create() {
    // 如果没有图片资源，生成占位纹理
    this.createPlaceholderTextures();
    this.scene.start('LoginScene');
  }

  createPlaceholderTextures() {
    const { width, height } = this.cameras.main;

    // 桌子背景
    if (!this.textures.exists('table_bg')) {
      const gfx = this.make.graphics({ x: 0, y: 0, add: false });
      gfx.fillStyle(0x0d5e2e, 1);
      gfx.fillRect(0, 0, width, height);
      gfx.fillStyle(0x0a4a22, 1);
      gfx.fillEllipse(width / 2, height / 2 + 50, 700, 400);
      gfx.generateTexture('table_bg', width, height);
      gfx.destroy();
    }

    // 卡牌背面
    if (!this.textures.exists('card_back')) {
      const gfx = this.make.graphics({ x: 0, y: 0, add: false });
      gfx.fillStyle(0x1565c0, 1);
      gfx.fillRoundedRect(0, 0, 80, 112, 8);
      gfx.fillStyle(0x0d47a1, 1);
      gfx.fillRoundedRect(4, 4, 72, 104, 6);
      gfx.lineStyle(2, 0x42a5f5, 1);
      gfx.strokeRoundedRect(4, 4, 72, 104, 6);
      gfx.generateTexture('card_back', 80, 112);
      gfx.destroy();
    }
  }
}
