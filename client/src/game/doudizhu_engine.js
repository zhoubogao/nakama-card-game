/**
 * 纯前端斗地主引擎
 * 使用字符串表示牌："S3","HA","BJ","SJ" 等
 * 所有状态均可 JSON 序列化
 */

// ─── 常量与工具 ───
const SUITS = ['S', 'H', 'D', 'C'];
const RANK_STRINGS = ['3','4','5','6','7','8','9','10','J','Q','K','A','2'];
const RANK_WEIGHT = Object.create(null);
RANK_STRINGS.forEach((r, idx) => { RANK_WEIGHT[r] = idx + 3; }); // 3 起始
RANK_WEIGHT['SJ'] = 16;
RANK_WEIGHT['BJ'] = 17;

const CARD_SORT_ORDER = { 'S':0, 'H':1, 'D':2, 'C':3, 'J':4 };

function getWeight(cardStr) {
  if (cardStr === 'SJ') return 16;
  if (cardStr === 'BJ') return 17;
  // 第一个字符是花色
  const rankPart = cardStr.substring(1);
  return RANK_WEIGHT[rankPart] || 0;
}

function getRankStr(cardStr) {
  if (cardStr === 'SJ') return 'SJ';
  if (cardStr === 'BJ') return 'BJ';
  return cardStr.substring(1);
}

function buildDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const r of RANK_STRINGS) {
      deck.push(suit + r);
    }
  }
  deck.push('SJ', 'BJ');
  return deck;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

/* 按点数升序排列，点数相同时按花色排序 */
function sortCards(cards) {
  cards.sort((a, b) => {
    const wa = getWeight(a);
    const wb = getWeight(b);
    if (wa !== wb) return wa - wb;
    const sa = CARD_SORT_ORDER[a[0]];
    const sb = CARD_SORT_ORDER[b[0]];
    return sa - sb;
  });
}

function getRankCounts(cards) {
  const cnt = {};
  for (const c of cards) {
    const r = getRankStr(c);
    cnt[r] = (cnt[r] || 0) + 1;
  }
  return cnt;
}

function getMaxWeight(cards) {
  let max = 0;
  for (const c of cards) {
    const w = getWeight(c);
    if (w > max) max = w;
  }
  return max;
}

function getMinWeight(cards) {
  let min = Infinity;
  for (const c of cards) {
    const w = getWeight(c);
    if (w < min) min = w;
  }
  return min;
}

function isConsecutiveRanks(rankWeights) {
  const sorted = [...rankWeights].sort((a,b)=>a-b);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] !== sorted[i-1] + 1) return false;
  }
  return true;
}

// 从手牌中移除指定牌
function removeCards(hand, toRemove) {
  const remaining = [...hand];
  for (const c of toRemove) {
    const idx = remaining.indexOf(c);
    if (idx === -1) return null; // 没有这张牌
    remaining.splice(idx, 1);
  }
  return remaining;
}

// ─── 牌型判断 ───
function classify(cards) {
  const n = cards.length;
  if (n === 0) return null;
  
  // 火箭
  if (n === 2 && cards.includes('SJ') && cards.includes('BJ')) return 'rocket';
  
  const cnt = getRankCounts(cards);
  const counts = Object.values(cnt);
  const maxCount = Math.max(...counts);
  const diffRanks = Object.keys(cnt).length;
  
  // 单张
  if (n === 1) return 'single';
  // 对子
  if (n === 2 && diffRanks === 1 && maxCount === 2) return 'pair';
  // 三条
  if (n === 3 && diffRanks === 1 && maxCount === 3) return 'triple';
  // 炸弹（4张）
  if (n === 4 && diffRanks === 1 && maxCount === 4) return 'bomb';
  // 三带一
  if (n === 4 && diffRanks === 2 && maxCount === 3) return 'triple+1';
  // 三带二
  if (n === 5 && diffRanks === 2 && maxCount === 3) {
    const rankValues = Object.entries(cnt).filter(([_,c]) => c === 2);
    if (rankValues.length === 1) return 'triple+2';
  }
  
  // 顺子 >= 5 张
  if (n >= 5 && diffRanks === n && maxCount === 1) {
    const weights = Object.keys(cnt).map(r => RANK_WEIGHT[r]).filter(w => w <= 15);
    if (weights.length === n && isConsecutiveRanks(weights)) {
      // 确保不含 2 和 joker（已在过滤中去除）
      const hasJokerOr2 = cards.some(c => getWeight(c) > 15);
      if (!hasJokerOr2) return 'straight';
    }
  }
  
  // 连对 >= 3 对
  if (n >= 6 && n % 2 === 0 && maxCount === 2) {
    const pairRanks = Object.entries(cnt).filter(([_,c]) => c === 2).map(([r]) => r);
    if (pairRanks.length * 2 === n) {
      const weights = pairRanks.map(r => RANK_WEIGHT[r]).filter(w => w <= 15);
      if (weights.length >= 3 && isConsecutiveRanks(weights)) {
        return 'consecutive_pairs';
      }
    }
  }
  
  // 飞机（连续三张，不带翅膀）
  if (n >= 6 && n % 3 === 0 && maxCount === 3) {
    const triples = Object.entries(cnt).filter(([_,c]) => c === 3).map(([r]) => r);
    if (triples.length * 3 === n) {
      const weights = triples.map(r => RANK_WEIGHT[r]).filter(w => w <= 15);
      if (weights.length >= 2 && isConsecutiveRanks(weights)) {
        return 'airplane';
      }
    }
  }
  
  // 暂不支持飞机带翅膀，归类无效
  return null;
}

// ─── 能否压过上一手牌 ───
function canBeat(playedType, playedCards, lastType, lastCards) {
  if (playedType === 'rocket') return true;
  if (lastType === 'rocket') return false;
  if (playedType === 'bomb' && lastType !== 'bomb') return true;
  if (playedType === 'bomb' && lastType === 'bomb') {
    return getMaxWeight(playedCards) > getMaxWeight(lastCards);
  }
  if (playedType !== lastType) return false;
  // 连对、顺子、飞机等需要长度相同；三带一/二已经通过类型相同保证
  if (playedCards.length !== lastCards.length) return false;
  // 同类型比较最大点数
  return getMaxWeight(playedCards) > getMaxWeight(lastCards);
}

// ─── 辅助查找 ───
function findCardsOfRank(hand, rankStr, count) {
  const result = [];
  for (const c of hand) {
    if (getRankStr(c) === rankStr && result.length < count) {
      result.push(c);
    }
  }
  return result.length === count ? result : null;
}

function findBomb(hand) {
  const cnt = getRankCounts(hand);
  // 排除王
  for (const [r, c] of Object.entries(cnt)) {
    if (c >= 4 && r !== 'SJ' && r !== 'BJ') {
      return findCardsOfRank(hand, r, 4);
    }
  }
  return null;
}

function findJokers(hand) {
  const sj = hand.includes('SJ');
  const bj = hand.includes('BJ');
  if (sj && bj) return ['SJ', 'BJ'];
  return null;
}

// ─── AI 出牌逻辑 ───
function findLeadPlay(hand) {
  const n = hand.length;
  if (n === 1) return [hand[0]];
  // 火箭
  if (n >= 2 && hand.includes('SJ') && hand.includes('BJ')) {
    return ['SJ', 'BJ'];
  }
  const cnt = getRankCounts(hand);
  // 优先出对子（如果有）
  for (const [r, c] of Object.entries(cnt)) {
    if (c >= 2 && n > 2) {
      return findCardsOfRank(hand, r, 2);
    }
  }
  // 再出三条
  for (const [r, c] of Object.entries(cnt)) {
    if (c >= 3) {
      return findCardsOfRank(hand, r, 3);
    }
  }
  // 否则出最小单张
  sortCards(hand);
  return [hand[0]];
}

function findBestPlay(hand, lastPlay) {
  const cnt = getRankCounts(hand);
  const lastType = lastPlay.type;
  const lastCards = lastPlay.cards;
  
  const tryHigherSingle = () => {
    const lastWeight = getMaxWeight(lastCards);
    const sorted = [...hand];
    sortCards(sorted);
    for (const c of sorted) {
      if (getWeight(c) > lastWeight) return [c];
    }
    return null;
  };
  
  const tryHigherPair = () => {
    const lastWeight = getMaxWeight(lastCards);
    for (const [r, c] of Object.entries(cnt)) {
      if (c >= 2 && RANK_WEIGHT[r] > lastWeight) {
        return findCardsOfRank(hand, r, 2);
      }
    }
    return null;
  };
  
  const tryHigherTriple = () => {
    const lastWeight = getMaxWeight(lastCards); // 对于三带一/二，主三条的权重
    for (const [r, c] of Object.entries(cnt)) {
      if (c >= 3 && RANK_WEIGHT[r] > lastWeight) {
        return findCardsOfRank(hand, r, 3);
      }
    }
    return null;
  };
  
  let ret = null;
  
  switch (lastType) {
    case 'single':
      ret = tryHigherSingle();
      break;
    case 'pair':
      ret = tryHigherPair();
      break;
    case 'triple':
    case 'triple+1':
    case 'triple+2':
      ret = tryHigherTriple();
      break;
    case 'straight':
    case 'consecutive_pairs':
    case 'airplane':
      // AI 不拆顺子，用炸弹压制
      ret = findBomb(hand);
      if (!ret) ret = findJokers(hand);
      break;
    case 'bomb':
      for (const [r, c] of Object.entries(cnt)) {
        if (c === 4 && r !== 'SJ' && r !== 'BJ' && RANK_WEIGHT[r] > getMaxWeight(lastCards)) {
          ret = findCardsOfRank(hand, r, 4);
          if (ret) break;
        }
      }
      if (!ret) ret = findJokers(hand);
      break;
    case 'rocket':
      ret = null; // 没人压得住
      break;
    default:
      ret = null;
  }
  
  // 如果找不到，尝试炸弹/火箭
  if (!ret) {
    ret = findBomb(hand);
    if (!ret) ret = findJokers(hand);
  }
  
  return ret;
}

export default class DoudizhuEngine {
  constructor() {
    this.players = [];
    this.hands = {};
    this.bottomCards = [];
    this.landlord = '';
    this.turn = '';
    this.lastPlay = null;
    this.lastPlayer = '';
    this.passCount = 0;
    this.phase = 'waiting';
    this.baseScore = 0;
    this.scores = {};
    this.bids = {};
    this.currentBid = 0;
    this.bidWinner = '';
    this.seenBids = 0;
  }
  
  // ─── 初始化 ───
  init(players, config = {}) {
    if (!Array.isArray(players) || players.length !== 3) {
      throw new Error('斗地主需要 3 名玩家');
    }
    this.players = players.slice(0, 3);
    this.baseScore = config.baseScore || 1;
    for (const p of this.players) {
      this.scores[p] = 0;
      this.bids[p] = 0;
    }
    this.phase = 'dealing';
  }
  
  // ─── 发牌 ───
  dealCards() {
    const deck = buildDeck();
    shuffle(deck);
    this.hands[this.players[0]] = deck.slice(0, 17);
    this.hands[this.players[1]] = deck.slice(17, 34);
    this.hands[this.players[2]] = deck.slice(34, 51);
    this.bottomCards = deck.slice(51, 54);
    
    for (const p of this.players) {
      sortCards(this.hands[p]);
    }
    
    // 随机选择起始叫牌玩家
    this.turn = this.players[Math.floor(Math.random() * 3)];
    this.phase = 'bidding';
    this.currentBid = 0;
    this.seenBids = 0;
    this.bidWinner = '';
    for (const p of this.players) this.bids[p] = 0;
    this.lastPlay = null;
    this.lastPlayer = '';
    this.passCount = 0;
  }
  
  // ─── 动作处理 ───
  handleAction(action) {
    const { type, playerId, data } = action;
    if (!this.players.includes(playerId)) {
      return { valid: false, message: 'unknown player' };
    }
    
    switch (type) {
      case 'bid':
        return this._handleBid(playerId, data);
      case 'play_cards':
        return this._handlePlayCards(playerId, data);
      case 'pass':
        return this._handlePass(playerId);
      case 'ready':
        return this._handleReady(playerId);
      default:
        return { valid: false, message: 'unknown action type' };
    }
  }
  
  // ─── 叫地主 ───
  _handleBid(playerId, data) {
    if (this.phase !== 'bidding') {
      return { valid: false, message: '不在叫牌阶段' };
    }
    if (playerId !== this.turn) {
      return { valid: false, message: '还没轮到你叫牌' };
    }
    let score = (data && data.score) ? Number(data.score) : 0;
    if (isNaN(score)) score = 0;
    if (score < 0 || score > 3) {
      return { valid: false, message: '叫分必须是 0-3' };
    }
    
    this.bids[playerId] = score;
    this.seenBids++;
    if (score > this.currentBid) {
      this.currentBid = score;
      this.bidWinner = playerId;
    }
    
    // 最后一个叫牌的且无人叫分 => 强制叫1分
    if (this.seenBids >= 3 && this.currentBid === 0) {
      this.currentBid = 1;
      this.bidWinner = playerId;
      this.bids[playerId] = 1;
    }
    
    if (this.seenBids >= 3) {
      return this._finishBidding();
    }
    
    // 轮到下一位
    const idx = this.players.indexOf(playerId);
    this.turn = this.players[(idx + 1) % 3];
    return {
      valid: true,
      nextTurn: this.turn,
      data: { bid: score, current_bid: this.currentBid }
    };
  }
  
  _finishBidding() {
    if (this.currentBid === 0) {
      // 无人叫，重新发牌
      this.dealCards();
      return {
        valid: true,
        message: '无人叫分，重新发牌',
        redeal: true,
        nextTurn: this.turn
      };
    }
    
    this.landlord = this.bidWinner;
    this.baseScore = this.currentBid;
    // 地主拿底牌
    this.hands[this.landlord].push(...this.bottomCards);
    sortCards(this.hands[this.landlord]);
    this.phase = 'playing';
    this.turn = this.landlord;
    this.passCount = 0;
    this.lastPlay = null;
    this.lastPlayer = '';
    
    return {
      valid: true,
      nextTurn: this.turn,
      data: {
        landlord: this.landlord,
        bottom_cards: this.bottomCards,
        base_score: this.baseScore,
        phase: 'playing'
      }
    };
  }
  
  // ─── 出牌 ───
  _handlePlayCards(playerId, data) {
    if (this.phase !== 'playing') {
      return { valid: false, message: '不在出牌阶段' };
    }
    if (playerId !== this.turn) {
      return { valid: false, message: '还没轮到你出牌' };
    }
    if (!data || !Array.isArray(data.cards)) {
      return { valid: false, message: '请提供出牌列表' };
    }
    const played = data.cards;
    const hand = this.hands[playerId];
    const remaining = removeCards(hand, played);
    if (!remaining) {
      return { valid: false, message: '手牌中没有这些牌' };
    }
    
    const handType = classify(played);
    if (!handType) {
      return { valid: false, message: '无效牌型' };
    }
    
    // 检查是否能压过上家
    if (this.lastPlay && this.lastPlayer !== playerId) {
      if (!canBeat(handType, played, this.lastPlay.type, this.lastPlay.cards)) {
        return { valid: false, message: '无法压过上家' };
      }
    }
    
    // 合法出牌
    this.hands[playerId] = remaining;
    this.lastPlay = { type: handType, cards: played };
    this.lastPlayer = playerId;
    this.passCount = 0;
    
    // 牌出完了 => 获胜
    if (remaining.length === 0) {
      return this._finishGame(playerId);
    }
    
    const idx = this.players.indexOf(playerId);
    this.turn = this.players[(idx + 1) % 3];
    return {
      valid: true,
      nextTurn: this.turn,
      data: {
        played,
        type: handType,
        remain: remaining.length
      }
    };
  }
  
  // ─── 过牌 ───
  _handlePass(playerId) {
    if (this.phase !== 'playing') {
      return { valid: false, message: '不在出牌阶段' };
    }
    if (playerId !== this.turn) {
      return { valid: false, message: '还没轮到你操作' };
    }
    if (!this.lastPlay || this.lastPlayer === playerId) {
      return { valid: false, message: '新的一轮必须出牌，不能过' };
    }
    
    this.passCount++;
    const idx = this.players.indexOf(playerId);
    this.turn = this.players[(idx + 1) % 3];
    
    // 两人 pass 则开始新轮
    if (this.passCount >= 2) {
      this.lastPlay = null;
      this.lastPlayer = '';
      this.passCount = 0;
    }
    
    return {
      valid: true,
      nextTurn: this.turn,
      data: { action: 'pass' }
    };
  }
  
  // ─── Ready ───
  _handleReady(playerId) {
    return {
      valid: true,
      gameOver: false,
      data: { action: 'ready', player: playerId }
    };
  }
  
  // ─── 游戏结束 ───
  _finishGame(winner) {
    this.phase = 'result';
    const isLandlordWin = winner === this.landlord;
    
    for (const p of this.players) {
      if (isLandlordWin) {
        this.scores[p] = (p === this.landlord) ? 2 * this.baseScore : -this.baseScore;
      } else {
        this.scores[p] = (p === this.landlord) ? -2 * this.baseScore : this.baseScore;
      }
    }
    
    const winners = isLandlordWin ? [this.landlord] : this.players.filter(p => p !== this.landlord);
    return {
      valid: true,
      gameOver: true,
      data: {
        is_landlord_win: isLandlordWin,
        landlord: this.landlord,
        scores: { ...this.scores },
        winners
      }
    };
  }
  
  // ─── 状态查询 ───
  getPublicState() {
    const remain = {};
    for (const p of this.players) {
      remain[p] = this.hands[p] ? this.hands[p].length : 0;
    }
    const state = {
      phase: this.phase,
      turn: this.turn,
      remain,
      landlord: this.landlord,
      base_score: this.baseScore,
      bottom_cards: [...this.bottomCards],
      last_play: null,
      players: [...this.players],
    };
    if (this.lastPlay) {
      state.last_play = {
        player: this.lastPlayer,
        type: this.lastPlay.type,
        cards: [...this.lastPlay.cards],
      };
    }
    return state;
  }
  
  getSelfState(playerId) {
    const hand = this.hands[playerId] ? [...this.hands[playerId]] : [];
    return {
      hand,
      score: this.scores[playerId] || 0,
    };
  }
  
  isGameOver() {
    return this.phase === 'result';
  }
  
  getResult() {
    if (!this.isGameOver()) return null;
    const isLandlordWin = this.scores[this.landlord] > 0; // 简单判断
    const winners = isLandlordWin ? [this.landlord] : this.players.filter(p => p !== this.landlord);
    const losers = isLandlordWin ? this.players.filter(p => p !== this.landlord) : [this.landlord];
    return {
      winners,
      losers,
      scores: { ...this.scores },
    };
  }
  
  // ─── AI ───
  AIDecide(playerId) {
    const hand = this.hands[playerId];
    if (!hand) return { type: 'pass', playerId };
    
    if (this.phase === 'bidding') {
      const score = this._aiBidScore(hand);
      return { type: 'bid', playerId, data: { score } };
    }
    
    // playing 阶段
    if (!this.lastPlay || this.lastPlayer === playerId) {
      // 新一轮自由出牌
      const play = findLeadPlay(hand);
      return { type: 'play_cards', playerId, data: { cards: play } };
    }
    
    const best = findBestPlay(hand, this.lastPlay);
    if (best) {
      return { type: 'play_cards', playerId, data: { cards: best } };
    }
    return { type: 'pass', playerId };
  }
  
  _aiBidScore(hand) {
    let score = 0;
    const cnt = getRankCounts(hand);
    // 炸弹
    for (const [r, c] of Object.entries(cnt)) {
      if (c === 4 && r !== 'SJ' && r !== 'BJ') score += 3;
    }
    // 双王
    if (cnt['SJ'] && cnt['BJ']) score += 4;
    // 2 的数量
    if (cnt['2'] >= 2) score += 1;
    // A 的数量
    if (cnt['A'] >= 2) score += 1;
    
    if (score >= 4) return 3;
    if (score >= 2) return 2;
    if (score >= 1) return 1;
    return 0;
  }
}
