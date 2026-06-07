// 斗地主牌桌主场景
import Phaser from 'phaser';
import nakama, { OP } from '../../net/nakama.js';
import { drawCard, getCardSize } from '../../ui/common/Card.js';

export default class MatchScene extends Phaser.Scene {
  constructor() {
    super('MatchScene');
  }

  init(data) {
    this.gameType = data.gameType || 'doudizhu';
  }

  create() {
    const { width, height } = this.cameras.main;

    // 桌子背景
    if (this.textures.exists('table_bg')) {
      this.add.image(width / 2, height / 2, 'table_bg');
    } else {
      this.cameras.main.setBackgroundColor('#0d5e2e');
    }

    // ─── 游戏状态 ───
    this.players = [];         // [{id, nickname, seat}]
    this.playerIndex = {};     // id -> index
    this.seatPositions = [];   // 每个座位的位置
    this.cards = {};           // {card_key -> sprite}
    this.myHand = [];          // 自己的手牌 (card strings)
    this.selectedCards = [];   // 选中的牌
    this.isMyTurn = false;
    this.lastPlay = null;      // 最近出牌信息
    this.mode = 'waiting';     // 'waiting' | 'bidding' | 'playing' | 'result'

    // ─── 座位布局 (3人斗地主) ───
    this.setupSeats();

    // ─── UI 层 ───
    this.setupUI();

    // ─── 消息监听 ───
    nakama.onMatchData((data) => {
      this.handleMatchData(data);
    });

    console.log('[MatchScene] Ready for:', this.gameType);
  }

  // ─── 座位布局 ───
  setupSeats() {
    const { width, height } = this.cameras.main;
    this.seatPositions = [
      { x: width / 2, y: height - 160, label: '我' },         // 下方: 自己
      { x: 120, y: 200, label: '玩家 2' },                     // 左方: 对家1
      { x: width - 120, y: 200, label: '玩家 3' },            // 右方: 对家2
    ];
  }

  // ─── UI 搭建 ───
  setupUI() {
    const { width, height } = this.cameras.main;

    // 玩家信息
    this.playerTexts = this.seatPositions.map((pos, i) => {
      return this.add.text(pos.x, pos.y, `${pos.label}\n等待中...`, {
        fontSize: '14px', fontFamily: 'Arial', color: '#c8e6c9', align: 'center',
      }).setOrigin(0.5);
    });

    // 底牌区 (中央)
    this.bottomCardsArea = this.add.text(width / 2, height / 2 - 60, '底牌: ???', {
      fontSize: '16px', fontFamily: 'Arial', color: '#ffd740',
    }).setOrigin(0.5).setAlpha(0);

    // 最近出牌区
    this.lastPlayText = this.add.text(width / 2, height / 2 + 40, '', {
      fontSize: '14px', fontFamily: 'Arial', color: '#ffcc80',
    }).setOrigin(0.5);

    // 操作按钮区
    this.setupActionButtons();
  }

  setupActionButtons() {
    const { width, height } = this.cameras.main;
    const btnY = height - 30;

    // 出牌按钮
    this.playBtn = this.add.text(width / 2 - 100, btnY, '[ 出牌 ]', {
      fontSize: '18px', fontFamily: 'Arial', color: '#4caf50', padding: { x: 12, y: 8 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true })
      .on('pointerup', () => this.doPlay())
      .setVisible(false);

    // 不出按钮
    this.passBtn = this.add.text(width / 2 + 100, btnY, '[ 不出 ]', {
      fontSize: '18px', fontFamily: 'Arial', color: '#ef5350', padding: { x: 12, y: 8 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true })
      .on('pointerup', () => this.doPass())
      .setVisible(false);

    // 叫分区域 (0/1/2/3)
    this.bidBtns = [];
    for (let i = 0; i <= 3; i++) {
      const label = i === 0 ? '不叫' : `${i}分`;
      const btnX = width / 2 - 120 + i * 80;
      const btn = this.add.text(btnX, btnY, `[ ${label} ]`, {
        fontSize: '16px', fontFamily: 'Arial', color: '#ffd740', padding: { x: 8, y: 6 },
      }).setOrigin(0.5).setInteractive({ useHandCursor: true })
        .setVisible(false);

      btn.on('pointerup', () => this.doBid(i));
      this.bidBtns.push(btn);
    }

    // 托管按钮
    this.autoBtn = this.add.text(width - 60, 20, '🤖 托管', {
      fontSize: '12px', fontFamily: 'Arial', color: '#888',
    }).setOrigin(0.5).setInteractive({ useHandCursor: true })
      .on('pointerup', () => nakama.send(OP.AUTO));
  }

  // ─── 消息处理 ───
  handleMatchData(data) {
    try {
      const msg = JSON.parse(new TextDecoder().decode(data.data));
      const opCode = data.op_code;

      console.log('[Match] opCode:', opCode, 'msg:', msg);

      // 从 match state 刷新整个 UI
      if (msg.public) {
        const pub = msg.public;
        const pSelf = msg.self;

        this.isMyTurn = pub.turn === nakama.userID;
        this.updatePlayerInfo(pub);
        this.updateTurnIndicator(pub.turn);
        this.updateActionButtons(pub);

        if (pSelf && pSelf.hand) {
          this.myHand = pSelf.hand;
          this.renderMyHand();
        }

        if (pub.bottom_cards) {
          this.showBottomCards(pub.bottom_cards);
        }

        if (pub.last_play) {
          this.showLastPlay(pub.last_play);
        }
      }

      // 游戏结束
      if (msg.public && msg.public.phase === 'result') {
        this.scene.start('ResultScene', { result: msg.public });
      }
    } catch (err) {
      console.error('[Match] Parse error:', err);
    }
  }

  // ─── UI 更新 ───
  updatePlayerInfo(state) {
    const { players, remain, landlord } = state;
    if (!players) return;

    this.players = players;
    const me = players.indexOf(nakama.userID);

    this.seatPositions.forEach((pos, i) => {
      const pid = players[i];
      const info = [];
      const pRemain = remain ? remain[pid] : '?';
      const isLandlord = pid === landlord;
      if (pid === nakama.userID) {
        info.push(`🃏 余牌: ${pRemain}`);
        if (isLandlord) info.push('👑 地主');
      } else {
        info.push(`👤 P${i + 1} 余牌: ${pRemain}`);
        if (isLandlord) info.push('👑 地主');
      }
      this.playerTexts[i].setText(info.join('\n'));
    });
  }

  updateTurnIndicator(turn) {
    this.playerTexts.forEach((t, i) => {
      const pid = this.players[i];
      if (pid === turn) {
        t.setColor('#ffd740');
      } else {
        t.setColor('#c8e6c9');
      }
    });
  }

  updateActionButtons(state) {
    const myTurn = state.turn === nakama.userID;
    const isBidding = state.phase === 'bidding';
    const isPlaying = state.phase === 'playing';

    // 叫地主按钮
    this.bidBtns.forEach(b => b.setVisible(isBidding && myTurn));

    // 出牌/不出按钮
    this.playBtn.setVisible(isPlaying && myTurn);
    this.passBtn.setVisible(isPlaying && myTurn);

    // 如果新一轮出牌，必须出牌
    if (isPlaying && myTurn && (!state.last_play || state.last_play.player === nakama.userID)) {
      this.passBtn.setVisible(false);
    }
  }

  // ─── 手牌渲染 ───
  renderMyHand() {
    // 清除旧
    if (this.handCards) {
      this.handCards.forEach(s => s.destroy());
    }
    this.handCards = [];

    const { width, height } = this.cameras.main;
    const cardW = 60;
    const cardH = 90;
    const n = this.myHand.length;
    const totalW = n * cardW * 0.4 + cardW;
    const startX = (width - totalW) / 2;
    const handY = height - 70;

    this.myHand.forEach((cardStr, i) => {
      const x = startX + i * cardW * 0.4 + cardW / 2;
      const y = handY + (this.selectedCards.includes(i) ? -20 : 0);
      const cardSprite = drawCard(this, x, y, cardStr, true);
      cardSprite.setScale(0.55);
      cardSprite.setInteractive({ useHandCursor: true });

      cardSprite.on('pointerup', () => {
        this.toggleCardSelection(i);
      });

      this.handCards.push(cardSprite);
    });
  }

  toggleCardSelection(index) {
    const idx = this.selectedCards.indexOf(index);
    if (idx >= 0) {
      this.selectedCards.splice(idx, 1);
    } else {
      this.selectedCards.push(index);
    }
    this.renderMyHand();
  }

  showBottomCards(cards) {
    this.bottomCardsArea.setText(`底牌: ${cards.join(' ')}`);
    this.bottomCardsArea.setAlpha(1);
  }

  showLastPlay(lastPlay) {
    if (!lastPlay) {
      this.lastPlayText.setText('');
      return;
    }
    const playerLabel = lastPlay.player === nakama.userID ? '你' : lastPlay.player?.substring(0, 6);
    this.lastPlayText.setText(`${playerLabel}: [${lastPlay.type}] ${lastPlay.cards.join(' ')}`);
  }

  // ─── 操作 ───
  doPlay() {
    if (!this.isMyTurn) return;
    const cards = this.selectedCards.sort((a, b) => a - b).map(i => this.myHand[i]);
    if (cards.length === 0) return;
    nakama.send(OP.PLAY_CARDS, { cards });
    this.selectedCards = [];
    this.renderMyHand();
  }

  doPass() {
    if (!this.isMyTurn) return;
    nakama.send(OP.PASS);
  }

  doBid(score) {
    nakama.send(OP.BID, { score });
    this.bidBtns.forEach(b => b.setVisible(false));
  }
}
