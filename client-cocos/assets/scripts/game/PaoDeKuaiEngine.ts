// 跑得快引擎 — TypeScript
// 3-4人，每人16张(含大小王)，黑桃3先出，先出完胜

interface Card { suit: number; rank: number; }

const SUIT = { SPADE: 0, HEART: 1, DIAMOND: 2, CLUB: 3, JOKER: 4 };
const RANK = { RANK3: 3, RANK4: 4, RANK5: 5, RANK6: 6, RANK7: 7, RANK8: 8, RANK9: 9,
  RANK10: 10, RANKJ: 11, RANKQ: 12, RANKK: 13, RANKA: 14, RANK2: 15,
  SMALL_JOKER: 16, BIG_JOKER: 17 };

const HandType = {
  INVALID: 0, SINGLE: 1, PAIR: 2, TRIPLE: 3,
  STRAIGHT: 4, BOMB: 5, ROCKET: 6,
};

function handTypeName(t: number): string {
  return ['invalid', 'single', 'pair', 'triple', 'straight', 'bomb', 'rocket'][t] || '?';
}

function newCard(s: number, r: number): Card { return { suit: s, rank: r }; }

function cardToString(c: Card): string {
  if (c.rank === RANK.SMALL_JOKER) return 'SJ';
  if (c.rank === RANK.BIG_JOKER) return 'BJ';
  const suitChar = ['S', 'H', 'D', 'C'][c.suit] || 'J';
  let rs: string;
  const r = c.rank;
  if (r >= 3 && r <= 9) rs = String(r);
  else if (r === 10) rs = '10';
  else if (r === 11) rs = 'J';
  else if (r === 12) rs = 'Q';
  else if (r === 13) rs = 'K';
  else if (r === 14) rs = 'A';
  else if (r === 15) rs = '2';
  else rs = '?';
  return suitChar + rs;
}

function buildDeck(): Card[] {
  const d: Card[] = [];
  for (let s = SUIT.SPADE; s <= SUIT.CLUB; s++)
    for (let r = RANK.RANK3; r <= RANK.RANK2; r++)
      d.push(newCard(s, r));
  d.push(newCard(SUIT.JOKER, RANK.SMALL_JOKER));
  d.push(newCard(SUIT.JOKER, RANK.BIG_JOKER));
  return d;
}

function shuffle<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function rankHistogram(cards: Card[]): Map<number, number> {
  const h = new Map<number, number>();
  for (const c of cards) h.set(c.rank, (h.get(c.rank) || 0) + 1);
  return h;
}

function getMaxRank(cards: Card[]): number {
  let m = 0;
  for (const c of cards) if (c.rank > m) m = c.rank;
  return m;
}

// ─── 牌型判断 ───

function classify(cards: Card[]): number {
  const n = cards.length;
  if (n === 2 && cards[0].rank === RANK.SMALL_JOKER && cards[1].rank === RANK.BIG_JOKER)
    return HandType.ROCKET;

  const h = rankHistogram(cards);
  let maxCnt = 0, diffRanks = 0;
  for (const c of h.values()) { if (c > 0) diffRanks++; if (c > maxCnt) maxCnt = c; }

  if (n === 1) return HandType.SINGLE;
  if (n === 2 && diffRanks === 1 && maxCnt === 2) return HandType.PAIR;
  if (n === 3 && diffRanks === 1 && maxCnt === 3) return HandType.TRIPLE;
  if (n === 4 && diffRanks === 1 && maxCnt === 4) return HandType.BOMB;
  if (n >= 5 && isStraight(cards)) return HandType.STRAIGHT;

  return HandType.INVALID;
}

function isStraight(cards: Card[]): boolean {
  const n = cards.length;
  if (n < 5) return false;
  const h = rankHistogram(cards);
  for (const c of h.values()) if (c !== 1) return false;
  const ranks = cards.map(c => c.rank).sort((a, b) => a - b);
  // 不能含 2 和王
  for (const r of ranks) if (r >= RANK.RANK2) return false;
  for (let i = 1; i < n; i++) if (ranks[i] !== ranks[i - 1] + 1) return false;
  return true;
}

function canBeat(newCards: Card[], newType: number, oldCards: Card[], oldType: number): boolean {
  if (newType === HandType.ROCKET) return true;
  if (oldType === HandType.ROCKET) return false;
  if (newType === HandType.BOMB && oldType !== HandType.BOMB) return true;
  if (newType === HandType.BOMB && oldType === HandType.BOMB)
    return getMaxRank(newCards) > getMaxRank(oldCards);
  if (newType !== oldType || newCards.length !== oldCards.length) return false;
  return getMaxRank(newCards) > getMaxRank(oldCards);
}

function findRankCards(hand: Card[], rank: number, count: number): Card[] {
  const r: Card[] = [];
  for (const c of hand) if (c.rank === rank && r.length < count) r.push(c);
  return r;
}

// ─── 引擎类 ───

export class PaoDeKuaiEngine {
  readonly gameType = 'paodekuai';
  readonly minPlayers = 3;
  readonly maxPlayers = 4;

  players: string[] = [];
  hands: Record<string, Card[]> = {};
  deck: Card[] = [];
  turn: string = '';
  lastPlay: { type: number; cards: Card[] } | null = null;
  lastPlayer: string = '';
  passCount: number = 0;
  phase: string = 'waiting';
  scores: Record<string, number> = {};
  finalOrder: string[] = [];  // 出完顺序

  init(players: string[], config?: any): void {
    this.players = players.slice(0, this.maxPlayers);
    this.hands = {};
    this.scores = {};
    for (const p of this.players) { this.scores[p] = 0; this.hands[p] = []; }
    this.phase = 'dealing';
  }

  deal(): void {
    this.deck = buildDeck();
    shuffle(this.deck);

    const cardsPerPlayer = Math.floor(this.deck.length / this.players.length);
    for (let i = 0; i < this.players.length; i++) {
      this.hands[this.players[i]] = this.deck.slice(i * cardsPerPlayer, (i + 1) * cardsPerPlayer);
      this.hands[this.players[i]].sort((a, b) => a.rank !== b.rank ? a.rank - b.rank : a.suit - b.suit);
    }

    // 有黑桃3的先出
    const s3 = newCard(SUIT.SPADE, RANK.RANK3);
    for (const p of this.players) {
      if (this.hands[p].some(c => c.suit === s3.suit && c.rank === s3.rank)) {
        this.turn = p;
        break;
      }
    }
    if (!this.turn) this.turn = this.players[0];

    this.lastPlay = null;
    this.lastPlayer = '';
    this.passCount = 0;
    this.finalOrder = [];
    this.phase = 'playing';
  }

  handleAction(action: any): any {
    switch (action.data?.action || action.type) {
      case 'play_cards': return this._handlePlay(action.player_id, action.data?.cards || []);
      case 'pass': return this._handlePass(action.player_id);
      default: return { valid: false, message: 'unknown action' };
    }
  }

  getState(): any {
    const remain: Record<string, number> = {};
    for (const p of this.players) remain[p] = (this.hands[p] || []).length;

    return {
      game: this.gameType,
      phase: this.phase,
      turn: this.turn,
      players: this.players,
      remain,
      lastPlay: this.lastPlay ? {
        player: this.lastPlayer,
        type: handTypeName(this.lastPlay.type),
        cards: this.lastPlay.cards.map(cardToString),
      } : null,
      finalOrder: this.finalOrder,
    };
  }

  getSelfState(playerId: string): any {
    const hand = this.hands[playerId] || [];
    return { hand: hand.map(cardToString), score: this.scores[playerId] || 0 };
  }

  isGameOver(): boolean { return this.phase === 'result'; }

  getResult(): any {
    const winner = this.finalOrder[0];
    const scores: Record<string, number> = {};

    // 计分: 第1名不扣分, 其余按名次扣
    for (let i = 1; i < this.finalOrder.length; i++) {
      const pid = this.finalOrder[i];
      const remain = (this.hands[pid] || []).length;
      scores[pid] = -(remain * (i + 1));
    }
    scores[winner] = Math.abs(Object.values(scores).reduce((s, v) => s + v, 0));

    return {
      winners: [winner],
      scores,
      details: { finalOrder: this.finalOrder },
    };
  }

  // ─── AI ───
  aiDecide(playerId: string): any {
    const hand = this.hands[playerId] || [];
    if (hand.length === 0) return { type: 'pass', player_id: playerId, data: { action: 'pass' } };

    if (!this.lastPlay || this.lastPlayer === playerId) {
      // 新一轮: 出最小单牌
      const lead = this._aiLead(hand);
      return {
        type: 'play_cards',
        player_id: playerId,
        data: { action: 'play_cards', cards: lead.map(cardToString) },
      };
    }

    const beat = this._aiBeat(hand, this.lastPlay);
    if (beat.length > 0) {
      return {
        type: 'play_cards',
        player_id: playerId,
        data: { action: 'play_cards', cards: beat.map(cardToString) },
      };
    }

    return { type: 'pass', player_id: playerId, data: { action: 'pass' } };
  }

  // ─── 内部方法 ───

  private _handlePlay(playerId: string, cardStrs: string[]): any {
    if (this.phase !== 'playing') return { valid: false, message: 'not playing' };
    if (playerId !== this.turn) return { valid: false, message: 'not your turn' };
    if (!cardStrs.length) return { valid: false, message: 'no cards' };

    const hand = this.hands[playerId];
    const played: Card[] = [];
    const tmpHand = [...hand];

    for (const s of cardStrs) {
      const idx = tmpHand.findIndex(c => cardToString(c) === s);
      if (idx < 0) return { valid: false, message: `card not in hand: ${s}` };
      played.push(tmpHand[idx]);
      tmpHand.splice(idx, 1);
    }

    const ht = classify(played);
    if (ht === HandType.INVALID) return { valid: false, message: 'invalid combination' };

    if (this.lastPlay && this.lastPlayer !== playerId) {
      if (!canBeat(played, ht, this.lastPlay.cards, this.lastPlay.type))
        return { valid: false, message: 'cannot beat' };
    }

    this.hands[playerId] = tmpHand;
    this.lastPlay = { type: ht, cards: played };
    this.lastPlayer = playerId;
    this.passCount = 0;

    if (tmpHand.length === 0) {
      this.finalOrder.push(playerId);
      if (this.finalOrder.length >= this.players.length - 1) {
        // 只剩最后一人
        const last = this.players.find(p => !this.finalOrder.includes(p));
        if (last) this.finalOrder.push(last);
        this.phase = 'result';
        return { valid: true, gameOver: true, data: { winner: this.finalOrder[0] } };
      }
    }

    this._nextTurn();
    return { valid: true, nextTurn: this.turn };
  }

  private _handlePass(playerId: string): any {
    if (this.phase !== 'playing') return { valid: false, message: 'not playing' };
    if (playerId !== this.turn) return { valid: false, message: 'not your turn' };
    if (!this.lastPlay || this.lastPlayer === playerId)
      return { valid: false, message: 'must play on new round' };

    this.passCount++;
    this._nextTurn();

    // 所有人都pass则开启新一轮
    if (this.passCount >= this.players.length - 1) {
      this.lastPlay = null;
      this.lastPlayer = '';
      this.passCount = 0;
    }

    return { valid: true, nextTurn: this.turn };
  }

  private _nextTurn(): void {
    const idx = this.players.indexOf(this.turn);
    for (let i = 1; i <= this.players.length; i++) {
      const next = this.players[(idx + i) % this.players.length];
      if (this.hands[next] && this.hands[next].length > 0) {
        this.turn = next;
        return;
      }
    }
  }

  private _aiLead(hand: Card[]): Card[] {
    const h = rankHistogram(hand);
    // 优先出对子
    for (const [r, c] of h) {
      if (c >= 2 && hand.length > 2) return findRankCards(hand, r, 2);
    }
    // 出最小单牌
    return [hand[0]];
  }

  private _aiBeat(hand: Card[], last: { type: number; cards: Card[] }): Card[] {
    const h = rankHistogram(hand);

    switch (last.type) {
      case HandType.SINGLE:
        for (const c of hand) if (c.rank > last.cards[0].rank) return [c];
        break;
      case HandType.PAIR:
        for (const [r, c] of h) if (c >= 2 && r > last.cards[0].rank) return findRankCards(hand, r, 2);
        break;
      case HandType.TRIPLE:
        for (const [r, c] of h) if (c >= 3 && r > last.cards[0].rank) return findRankCards(hand, r, 3);
        break;
      case HandType.STRAIGHT: {
        const sz = last.cards.length;
        const startRank = last.cards[0].rank;
        for (let start = startRank + 1; start <= RANK.RANKA - sz + 1; start++) {
          const needed: number[] = [];
          for (let i = 0; i < sz; i++) needed.push(start + i);
          if (needed.every(r => (h.get(r) || 0) >= 1)) {
            const result: Card[] = [];
            for (const r of needed) {
              const c = hand.find(c => c.rank === r && !result.some(rc => rc.suit === c.suit && rc.rank === c.rank));
              if (c) result.push(c);
            }
            if (result.length === sz) return result;
          }
        }
        break;
      }
    }

    // 尝试炸弹
    for (const [r, c] of h) if (c === 4 && r !== RANK.SMALL_JOKER && r !== RANK.BIG_JOKER)
      return findRankCards(hand, r, 4);

    // 火箭
    if ((h.get(RANK.SMALL_JOKER) || 0) > 0 && (h.get(RANK.BIG_JOKER) || 0) > 0) {
      return hand.filter(c => c.rank === RANK.SMALL_JOKER || c.rank === RANK.BIG_JOKER);
    }

    return [];
  }
}
