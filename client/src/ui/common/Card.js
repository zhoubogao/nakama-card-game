// 通用卡牌绘制
// 支持所有游戏类型 (斗地主、德州、扎金花等)

// 花色颜色
const SUIT_COLORS = {
  S: { bg: '#ffffff', fg: '#212121', label: '♠' },   // 黑桃
  H: { bg: '#ffffff', fg: '#d32f2f', label: '♥' },   // 红心
  D: { bg: '#ffffff', fg: '#d32f2f', label: '♦' },   // 方片
  C: { bg: '#ffffff', fg: '#212121', label: '♣' },   // 梅花
  J: { bg: '#fff9c4', fg: '#212121', label: '🃏' },   // Joker
};

// 牌面字符映射
const RANK_LABELS = {
  '3': '3', '4': '4', '5': '5', '6': '6', '7': '7',
  '8': '8', '9': '9', '10': '10',
  'J': 'J', 'Q': 'Q', 'K': 'K', 'A': 'A', '2': '2',
  'SJ': '🃏', 'BJ': '👑',
};

export function getCardSize() {
  return { width: 80, height: 112 };
}

// 解析牌字符串: "S3" -> {suit:"S", rank:"3"}
export function parseCard(cardStr) {
  if (cardStr === 'SJ') return { suit: 'J', rank: 'SJ' };
  if (cardStr === 'BJ') return { suit: 'J', rank: 'BJ' };

  const suit = cardStr[0];
  const rank = cardStr.substring(1);
  return { suit, rank };
}

// 在 Phaser 场景中绘制一张牌，返回 Graphics 对象
export function drawCard(scene, x, y, cardStr, faceUp = true) {
  const { width, height } = getCardSize();
  const gfx = scene.add.graphics();

  if (!faceUp) {
    // 背面
    gfx.fillStyle(0x1565c0, 1);
    gfx.fillRoundedRect(x - width / 2, y - height / 2, width, height, 8);
    gfx.fillStyle(0x0d47a1, 1);
    gfx.fillRoundedRect(x - width / 2 + 4, y - height / 2 + 4, width - 8, height - 8, 6);
    return gfx;
  }

  // 正面
  const { suit, rank } = parseCard(cardStr);
  const colors = SUIT_COLORS[suit] || SUIT_COLORS.S;
  const rankLabel = RANK_LABELS[rank] || rank;

  // 白色牌面
  gfx.fillStyle(0xffffff, 1);
  gfx.fillRoundedRect(x - width / 2, y - height / 2, width, height, 8);

  // 内边框
  gfx.lineStyle(1, 0xcccccc, 1);
  gfx.strokeRoundedRect(x - width / 2 + 2, y - height / 2 + 2, width - 4, height - 4, 6);

  // 点数 (左上)
  const textColor = colors.fg;
  const fontSize = rank === '10' ? '14px' : '16px';

  const rankText = scene.add.text(
    x - width / 2 + 10,
    y - height / 2 + 8,
    rankLabel,
    { fontSize, fontFamily: 'Arial', color: textColor, fontStyle: 'bold' }
  ).setOrigin(0, 0);
  gfx.rankText = rankText; // 关联以便管理

  // 花色符号
  const suitLabel = SUIT_COLORS[suit]?.label || '';
  const suitText = scene.add.text(
    x - width / 2 + 10,
    y - height / 2 + 28,
    suitLabel,
    { fontSize: '14px', fontFamily: 'Arial', color: textColor }
  ).setOrigin(0, 0);
  gfx.suitText = suitText;

  // 中央大号花色
  const centerText = scene.add.text(
    x, y + 4,
    suitLabel,
    { fontSize: '24px', fontFamily: 'Arial', color: textColor }
  ).setOrigin(0.5);
  gfx.centerText = centerText;

  return gfx;
}

// 绘制多张牌 (手牌区域)
export function drawHand(scene, cards, startX, y, cardWidth = 60, overlap = 0.4) {
  const sprites = [];
  cards.forEach((cardStr, i) => {
    const x = startX + i * cardWidth * overlap + cardWidth / 2;
    const sprite = drawCard(scene, x, y, cardStr, true);
    sprite.setScale(cardWidth / 80);
    sprites.push(sprite);
  });
  return sprites;
}
