// Phaser 游戏入口
import Phaser from 'phaser';
import BootScene from './scenes/login/BootScene.js';
import LoginScene from './scenes/login/LoginScene.js';
import LobbyScene from './scenes/lobby/LobbyScene.js';
import MatchScene from './scenes/doudizhu/MatchScene.js';
import ResultScene from './scenes/result/ResultScene.js';

const config = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: 1280,
  height: 720,
  backgroundColor: '#1a3a2a',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [BootScene, LoginScene, LobbyScene, MatchScene, ResultScene],
};

const game = new Phaser.Game(config);
export default game;
