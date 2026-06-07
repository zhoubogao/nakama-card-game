// ─── 将 Go 斗地主引擎翻译为纯 JavaScript (ES module) ───

// 常量定义
const SUIT = {
  SPADE: 0,
  HEART: 1,
  DIAMOND: 2,
  CLUB: 3,
  JOKER: 4,
};

const RANK = {
  RANK3: 3,
  RANK4: 4,
  RANK5: 5,
  RANK6: 6,
  RANK7: 7,
  RANK8: 8,
  RANK9: 9,
  RANK10: 10,
  RANKJ: 11,
  RANKQ: 12,
  RANKK: 13,
  RANKA: 14,
  RANK2: 15,
  SMALL_JOKER: 16,
  BIG_JOKER: 17,
};

const HandType = {
  INVALID: 0,
  SINGLE: 1,
  PAIR: 2,
  TRIPLE: 3,
  TRIPLE_PLUS_ONE: 4,
  TRIPLE_PLUS_TWO: 5,
  STRAIGHT: 6,           // 顺子 (≥5)
  CONSECUTIVE_PAIRS: 7, // 连对 (≥3对)
  AIRPLANE: 8,           // 飞机不带
  AIRPLANE_WITH_WINGS: 9, // 飞机带翅膀（本次不支持）
  BOMB: 10,             // 炸弹 (4张同点)
  ROCKET: 11,           // 火箭 (双王)
};

const Phase = {
  WAITING: 'waiting',
  DEALING: 'dealing',
  BIDDING: 'bidding',
  PLAYING: 'playing',
  RESULT: 'result',
};

// ─── 卡牌工具函数 ───

function newCard(suit, rank) {
  return { suit, rank };
}

function cardString(card) {
  if (card.rank === RANK.SMALL_JOKER) return 'SJ';
  if (card.rank === RANK.BIG_JOKER) return 'BJ';
  const suitChar = ['S', 'H', 'D', 'C'][card.suit] || 'J';
  let rankStr;
  const r = card.rank;
  if (r >= 3 && r <= 9) rankStr = String(r);
  else if (r === 10) rankStr = '10';
  else if (r === 11) rankStr = 'J';
  else if (r === 12) rankStr = 'Q';
  else if (r === 13) rankStr = 'K';
  else if (r === 14) rankStr = 'A';
  else if (r === 15) rankStr = '2';
  else rankStr = '?';
  return suitChar + rankStr;
}

function cardsToStrings(cards) {
  return cards.map(cardString);
}

function parseOneCard(str) {
  if (str === 'SJ') return newCard(SUIT.JOKER, RANK.SMALL_JOKER);
  if (str === 'BJ') return newCard(SUIT.JOKER, RANK.BIG_JOKER);
  if (str.length < 2) throw new Error(`bad card: ${str}`);
  const suitChar = str[0].toUpperCase();
  const rankStr = str.substring(1);
  let suit;
  switch (suitChar) {
    case 'S': suit = SUIT.SPADE; break;
    case 'H': suit = SUIT.HEART; break;
    case 'D': suit = SUIT.DIAMOND; break;
    case 'C': suit = SUIT.CLUB; break;
    default: throw new Error(`bad suit: ${suitChar}`);
  }
  let rank;
  switch (rankStr) {
    case '3': rank = RANK.RANK3; break;
    case '4': rank = RANK.RANK4; break;
    case '5': rank = RANK.RANK5; break;
    case '6': rank = RANK.RANK6; break;
    case '7': rank = RANK.RANK7; break;
    case '8': rank = RANK.RANK8; break;
    case '9': rank = RANK.RANK9; break;
    case '10': rank = RANK.RANK10; break;
    case 'J': rank = RANK.RANKJ; break;
    case 'Q': rank = RANK.RANKQ; break;
    case 'K': rank = RANK.RANKK; break;
    case 'A': rank = RANK.RANKA; break;
    case '2': rank = RANK.RANK2; break;
    default: throw new Error(`bad rank: ${rankStr}`);
  }
  return newCard(suit, rank);
}

function parseCards(strs) {
  return strs.map(parseOneCard);
}

function removeCards(hand, toRemove) {
  const counts = {};
  for (const card of hand) {
    const key = cardString(card);
    counts[key] = (counts[key] || 0) + 1;
  }
  for (const card of toRemove) {
    const key = cardString(card);
    if (!counts[key]) return [null, false];
    counts[key]--;
  }
  const result = [];
  for (const card of hand) {
    const key = cardString(card);
    if (counts[key] > 0) {
      result.push(card);
      counts[key]--;
    }
  }
  return [result, true];
}

function rankHistogram(cards) {
  const h = {};
  for (const card of cards) {
    h[card.rank] = (h[card.rank] || 0) + 1;
  }
  return h;
}

function getMaxRank(cards) {
  let max = 0;
  for (const card of cards) {
    if (card.rank > max) max = card.rank;
  }
  return max;
}

function compareRank(c1, c2) {
  if (c1.rank > c2.rank) return 1;
  if (c1.rank < c2.rank) return -1;
  return 0;
}

// ─── 牌型判断 ───

function isStraight(cards, n) {
  if (n < 5) return false;
  const h = rankHistogram(cards);
  for (const count of Object.values(h)) {
    if (count !== 1) return false;
  }
  const ranks = cards.map(c => c.rank).sort((a, b) => a - b);
  // 不能含 2 或王
  for (const r of ranks) {
    if (r >= RANK.RANK2) return false;
  }
  for (let i = 1; i < ranks.length; i++) {
    if (ranks[i] !== ranks[i - 1] + 1) return false;
  }
  return true;
}

function isConsecutivePairs(cards, n) {
  if (n % 2 !== 0 || n < 6) return false;
  const h = rankHistogram(cards);
  for (const count of Object.values(h)) {
    if (count !== 2) return false;
  }
  const ranks = Object.keys(h).map(Number).sort((a, b) => a - b);
  for (const r of ranks) {
    if (r >= RANK.RANK2) return false;
  }
  for (let i = 1; i < ranks.length; i++) {
    if (ranks[i] !== ranks[i - 1] + 1) return false;
  }
  return ranks.length >= 3;
}

function isAirplane(cards, n) {
  if (n % 3 !== 0 || n < 6) return false;
  const h = rankHistogram(cards);
  const triples = [];
  for (const [rankStr, count] of Object.entries(h)) {
    const r = Number(rankStr);
    if (count >= 3) {
      triples.push(r);
    } else if (count > 0) {
      return false; // 暂不支持带翅膀
    }
  }
  if (triples.length < 2) return false;
  triples.sort((a, b) => a - b);
  for (let i = 1; i < triples.length; i++) {
    if (triples[i] !== triples[i - 1] + 1) return false;
  }
  for (const r of triples) {
    if (r >= RANK.RANK2) return false;
  }
  return true;
}

function classify(cards) {
  const n = cards.length;

  // 火箭
  if (n === 2) {
    const hasSJ = cards.some(c => c.rank === RANK.SMALL_JOKER);
    const hasBJ = cards.some(c => c.rank === RANK.BIG_JOKER);
    if (hasSJ && hasBJ) return HandType.ROCKET;
  }

  const rankCounts = rankHistogram(cards);
  let maxCount = 0;
  let diffRanks = 0;
  for (const count of Object.values(rankCounts)) {
    if (count > 0) {
      diffRanks++;
      if (count > maxCount) maxCount = count;
    }
  }

  switch (n) {
    case 1: return HandType.SINGLE;
    case 2:
      if (diffRanks === 1 && maxCount === 2) return HandType.PAIR;
      break;
    case 3:
      if (diffRanks === 1 && maxCount === 3) return HandType.TRIPLE;
      break;
    case 4:
      if (diffRanks === 1 && maxCount === 4) return HandType.BOMB;
      if (diffRanks === 2 && maxCount === 3) return HandType.TRIPLE_PLUS_ONE;
      break;
    case 5:
      if (diffRanks === 2 && maxCount === 3) return HandType.TRIPLE_PLUS_TWO;
      if (isStraight(cards, n)) return HandType.STRAIGHT;
      break;
    case 6:
      if (diffRanks === 2 && maxCount === 4) {
        // 四带二暂不支持，按无效处理
        return HandType.INVALID;
      }
      if (isConsecutivePairs(cards, n)) return HandType.CONSECUTIVE_PAIRS;
      if (isStraight(cards, n)) return HandType.STRAIGHT;
      break;
    default:
      if (isStraight(cards, n)) return HandType.STRAIGHT;
      if (isConsecutivePairs(cards, n)) return HandType.CONSECUTIVE_PAIRS;
      if (isAirplane(cards, n)) return HandType.AIRPLANE;
      break;
  }
  return HandType.INVALID;
}

// ─── 大小比较 ───

function canBeat(newCards, newType, oldCards, oldType) {
  if (newType === HandType.ROCKET) return true;
  if (oldType === HandType.ROCKET) return false;
  if (newType === HandType.BOMB && oldType !== HandType.BOMB) return true;
  if (newType === HandType.BOMB && oldType === HandType.BOMB) {
    return getMaxRank(newCards) > getMaxRank(oldCards);
  }
  if (newType !== oldType) return false;
  if (newCards.length !== oldCards.length) return false;
  return getMaxRank(newCards) > getMaxRank(oldCards);
}

// ─── AI 逻辑 ───

function findRankCards(hand, rank, count) {
  const result = [];
  for (const card of hand) {
    if (card.rank === rank && result.length < count) {
      result.push(card);
    }
  }
  return result;
}

function findJokers(hand) {
  const result = [];
  for (const card of hand) {
    if (card.rank === RANK.SMALL_JOKER || card.rank === RANK.BIG_JOKER) {
      result.push(card);
    }
  }
  if (result.length === 2) return result;
  return [];
}

function findBomb(hand) {
  const h = rankHistogram(hand);
  for (const [rankStr, count] of Object.entries(h)) {
    const r = Number(rankStr);
    if (count === 4 && r !== RANK.SMALL_JOKER && r !== RANK.BIG_JOKER) {
      return findRankCards(hand, r, 4);
    }
  }
  return [];
}

function findLeadPlay(hand) {
  const n = hand.length;
  if (n === 1) return [hand[0]];
  const h = rankHistogram(hand);
  // 火箭
  if (n === 2 && h[RANK.SMALL_JOKER] > 0 && h[RANK.BIG_JOKER] > 0) {
    return hand.slice();
  }
  // 优先出对子
  for (const [rankStr, count] of Object.entries(h)) {
    const r = Number(rankStr);
    if (count >= 2 && n > 2) {
      return findRankCards(hand, r, 2);
    }
  }
  // 出三张
  for (const [rankStr, count] of Object.entries(h)) {
    const r = Number(rankStr);
    if (count >= 3) {
      return findRankCards(hand, r, 3);
    }
  }
  // 出最小的单张
  return [hand[0]];
}

function aiBidScore(hand) {
  let score = 0;
  const h = rankHistogram(hand);
  for (const count of Object.values(h)) {
    if (count === 4) score += 3;
  }
  if (h[RANK.SMALL_JOKER] > 0 && h[RANK.BIG_JOKER] > 0) score += 4;
  if ((h[RANK.RANK2] || 0) >= 2) score += 1;
  if ((h[RANK.RANKA] || 0) >= 2) score += 1;
  if (score >= 4) return 3;
  if (score >= 2) return 2;
  if (score >= 1) return 1;
  return 0;
}

function findBestPlay(hand, lastPlay) {
  const h = rankHistogram(hand);
  const lastType = lastPlay.type;
  const lastCards = lastPlay.cards;

  const tryBomb = () => findBomb(hand); // 仅普通炸弹，不包含火箭

  switch (lastType) {
    case HandType.SINGLE:
      for (const card of hand) {
        if (card.rank > lastCards[0].rank) return [card];
      }
      return tryBomb();

    case HandType.PAIR:
      for (const [rankStr, count] of Object.entries(h)) {
        const r = Number(rankStr);
        if (count >= 2 && r > lastCards[0].rank) {
          return findRankCards(hand, r, 2);
        }
      }
      return tryBomb();

    case HandType.TRIPLE:
    case HandType.TRIPLE_PLUS_ONE:
    case HandType.TRIPLE_PLUS_TWO:
      for (const [rankStr, count] of Object.entries(h)) {
        const r = Number(rankStr);
        if (count >= 3 && r > lastCards[0].rank) {
          return findRankCards(hand, r, 3);
        }
      }
      return tryBomb();

    case HandType.STRAIGHT:
    case HandType.CONSECUTIVE_PAIRS:
    case HandType.AIRPLANE:
      return tryBomb();

    case HandType.BOMB:
      for (const [rankStr, count] of Object.entries(h)) {
        const r = Number(rankStr);
        if (count === 4 && r > lastCards[0].rank) {
          return findRankCards(hand, r, 4);
        }
      }
      if (h[RANK.SMALL_JOKER] > 0 && h[RANK.BIG_JOKER] > 0) {
        return findJokers(hand);
      }
      return null;

    case HandType.ROCKET:
      return null; // 无人能压

    default:
      return null;
  }
}

// ─── 引擎类 ───

export default class DouDiZhuEngine {
  constructor() {
    this.players = [];
    this.hands = {};
    this.deck = [];
    this.bottomCards = [];
    this.landlord = null;
    this.turn = null;
    this.lastPlay = null;
    this.lastPlayer = null;
    this.passCount = 0;
    this.phase = Phase.WAITING;
    this.baseScore = 1;
    this.scores = {};
    this.bids = {};
    this.currentBid = 0;
    this.bidWinner = null;
    this.seenBids = 0;
    this.config = {};
  }

  init(players, config = {}) {
    if (!Array.isArray(players) || players.length < 3) {
      throw new Error(`斗地主需要 3 名玩家，当前 ${players ? players.length : 0} 人`);
    }
    this.players = players.slice(0, 3);
    this.config = config;
    this.baseScore = config.baseScore || 1;
    this.scores = {};
    this.bids = {};
    for (const p of this.players) {
      this.scores[p] = 0;
      this.bids[p] = 0;
    }
    this.phase = Phase.DEALING;
  }

  deal() {
    if (this.players.length < 3) throw new Error('尚未初始化足够的玩家');
    this.deck = buildDeck();
    shuffle(this.deck);

    this.hands = {};
    for (const p of this.players) {
      this.hands[p] = [];
    }

    for (let i = 0; i < 17; i++) {
      this.hands[this.players[0]].push(this.deck[i]);
      this.hands[this.players[1]].push(this.deck[17 + i]);
      this.hands[this.players[2]].push(this.deck[34 + i]);
    }
    this.bottomCards = this.deck.slice(51, 54);

    // 手牌排序
    for (const p of this.players) {
      this.hands[p].sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.suit - b.suit;
      });
    }

    // 随机叫地主起始玩家
    const idx = Math.floor(Math.random() * 3);
    this.turn = this.players[idx];
    this.phase = Phase.BIDDING;
    this.currentBid = 0;
    this.seenBids = 0;
    this.bidWinner = null;
    this.lastPlay = null;
    this.lastPlayer = null;
    this.passCount = 0;
    this.scores = {};
    for (const p of this.players) {
      this.scores[p] = 0;
      this.bids[p] = 0;
    }
  }

  handleAction(action) {
    switch (action.type) {
      case 'bid': return this._handleBid(action);
      case 'play_cards': return this._handlePlayCards(action);
      case 'pass': return this._handlePass(action);
      case 'ready': return this._handleReady(action);
      default: return { valid: false, message: 'unknown action type' };
    }
  }

  getState() {
    const remain = {};
    for (const p of this.players) {
      remain[p] = (this.hands[p] || []).length;
    }
    const state = {
      phase: this.phase,
      turn: this.turn,
      remain,
      landlord: this.landlord,
      base_score: this.baseScore,
      bottom_cards: this.bottomCards.map(cardString),
      last_play: null,
      players: this.players.slice(),
    };
    if (this.lastPlay) {
      state.last_play = {
        player: this.lastPlayer,
        type: handTypeString(this.lastPlay.type),
        cards: this.lastPlay.cards.map(cardString),
      };
    }
    return state;
  }

  getSelfState(playerId) {
    const hand = this.hands[playerId] || [];
    return {
      hand: hand.map(cardString),
      score: this.scores[playerId] || 0,
    };
  }

  aiDecide(playerId) {
    const hand = this.hands[playerId] || [];
    if (this.phase === Phase.BIDDING) {
      const score = aiBidScore(hand);
      return { type: 'bid', player_id: playerId, data: { score } };
    }
    // 出牌阶段
    if (!this.lastPlay || this.lastPlayer === playerId) {
      const best = findLeadPlay(hand);
      return { type: 'play_cards', player_id: playerId, data: { cards: best.map(cardString) } };
    }
    const best = findBestPlay(hand, this.lastPlay);
    if (best && best.length > 0) {
      return { type: 'play_cards', player_id: playerId, data: { cards: best.map(cardString) } };
    }
    return { type: 'pass', player_id: playerId };
  }

  // ─── 内部方法 ───

  _handleBid(action) {
    if (this.phase !== Phase.BIDDING) return { valid: false, message: 'not in bidding phase' };
    if (action.player_id !== this.turn) return { valid: false, message: 'not your turn to bid' };

    let score = 0;
    if (action.data && typeof action.data.score === 'number') {
      score = action.data.score;
    }
    if (score < 0 || score > 3) return { valid: false, message: 'bid must be 0-3' };

    this.bids[action.player_id] = score;
    this.seenBids++;

    if (score > this.currentBid) {
      this.currentBid = score;
      this.bidWinner = action.player_id;
    }

    // 最后一个叫牌且无人叫分，强制叫1分
    if (this.seenBids >= 3 && this.currentBid === 0) {
      this.currentBid = 1;
      this.bidWinner = action.player_id;
      this.bids[action.player_id] = 1;
    }

    if (this.seenBids >= 3) {
      return this._finishBidding();
    }

    const idx = this.players.indexOf(action.player_id);
    this.turn = this.players[(idx + 1) % 3];

    return {
      valid: true,
      nextTurn: this.turn,
      data: { bid: score, current_bid: this.currentBid },
    };
  }

  _finishBidding() {
    if (this.currentBid === 0) {
      return {
        valid: true,
        message: 'no one bid, redeal',
        data: { action: 'redeal' },
      };
    }

    this.landlord = this.bidWinner;
    this.baseScore = this.currentBid;
    // 地主拿底牌
    this.hands[this.landlord] = this.hands[this.landlord].concat(this.bottomCards);
    this.hands[this.landlord].sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.suit - b.suit;
    });
    this.phase = Phase.PLAYING;
    this.turn = this.landlord;
    this.passCount = 0;
    this.lastPlay = null;
    this.lastPlayer = null;

    return {
      valid: true,
      nextTurn: this.turn,
      data: {
        landlord: this.landlord,
        bottom_cards: this.bottomCards.map(cardString),
        base_score: this.baseScore,
        phase: 'playing',
      },
    };
  }

  _handlePlayCards(action) {
    if (this.phase !== Phase.PLAYING) return { valid: false, message: 'not in playing phase' };
    if (action.player_id !== this.turn) return { valid: false, message: 'not your turn' };

    let cards;
    try {
      cards = parseCards(action.data.cards);
    } catch (e) {
      return { valid: false, message: `invalid cards format: ${e.message}` };
    }

    const hand = this.hands[action.player_id] || [];
    const [remaining, ok] = removeCards(hand, cards);
    if (!ok) return { valid: false, message: 'cards not in hand' };

    const handType = classify(cards);
    if (handType === HandType.INVALID) return { valid: false, message: 'invalid card combination' };

    if (this.lastPlay && this.lastPlayer !== action.player_id) {
      if (!canBeat(cards, handType, this.lastPlay.cards, this.lastPlay.type)) {
        return { valid: false, message: 'cannot beat the last play' };
      }
    }

    this.hands[action.player_id] = remaining;
    this.lastPlay = { type: handType, cards };
    this.lastPlayer = action.player_id;
    this.passCount = 0;

    if (remaining.length === 0) {
      return this._finishGame(action.player_id);
    }

    const idx = this.players.indexOf(action.player_id);
    this.turn = this.players[(idx + 1) % 3];

    return {
      valid: true,
      nextTurn: this.turn,
      data: {
        played: cards.map(cardString),
        type: handTypeString(handType),
        remain: remaining.length,
      },
    };
  }

  _handlePass(action) {
    if (this.phase !== Phase.PLAYING) return { valid: false, message: 'not in playing phase' };
    if (action.player_id !== this.turn) return { valid: false, message: 'not your turn' };
    if (!this.lastPlay || this.lastPlayer === action.player_id) {
      return { valid: false, message: 'must play, this is a new round' };
    }

    this.passCount++;
    const idx = this.players.indexOf(action.player_id);
    this.turn = this.players[(idx + 1) % 3];

    if (this.passCount >= 2) {
      this.lastPlay = null;
      this.lastPlayer = null;
      this.passCount = 0;
    }

    return {
      valid: true,
      nextTurn: this.turn,
      data: { action: 'pass' },
    };
  }

  _handleReady(action) {
    return {
      valid: true,
      gameOver: false,
      data: { action: 'ready', player: action.player_id },
    };
  }

  _finishGame(winner) {
    this.phase = Phase.RESULT;
    const isLandlord = winner === this.landlord;

    for (const p of this.players) {
      if (isLandlord) {
        if (p === this.landlord) this.scores[p] = 2 * this.baseScore;
        else this.scores[p] = -1 * this.baseScore;
      } else {
        if (p === this.landlord) this.scores[p] = -2 * this.baseScore;
        else this.scores[p] = 1 * this.baseScore;
      }
    }

    const winners = [];
    if (isLandlord) {
      winners.push(this.landlord);
    } else {
      for (const p of this.players) {
        if (p !== this.landlord) winners.push(p);
      }
    }

    return {
      valid: true,
      gameOver: true,
      data: {
        is_landlord_win: isLandlord,
        landlord: this.landlord,
        scores: { ...this.scores },
        winners,
      },
    };
  }
}

// ─── 工具函数 ───

function buildDeck() {
  const deck = [];
  for (let suit = SUIT.SPADE; suit <= SUIT.CLUB; suit++) {
    for (let rank = RANK.RANK3; rank <= RANK.RANK2; rank++) {
      deck.push(newCard(suit, rank));
    }
  }
  deck.push(newCard(SUIT.JOKER, RANK.SMALL_JOKER));
  deck.push(newCard(SUIT.JOKER, RANK.BIG_JOKER));
  return deck;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function handTypeString(type) {
  const names = [
    'invalid', 'single', 'pair', 'triple', 'triple+1', 'triple+2',
    'straight', 'consecutive_pairs', 'airplane', 'airplane+wings', 'bomb', 'rocket',
  ];
  return names[type] || 'unknown';
}
