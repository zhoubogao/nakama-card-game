// 掼蛋引擎 — TypeScript
// 4人2v2团战，两副牌(108张含4张癞子)，贡牌机制，逢人配

interface Card { suit: number; rank: number; value: number; joker?: 'small' | 'big'; }

const SUIT = { SPADE: 0, HEART: 1, DIAMOND: 2, CLUB: 3, JOKER: 4 };
const RANK = { RANK1: 1, RANK2: 2, RANK3: 3, RANK4: 4, RANK5: 5, RANK6: 6, RANK7: 7,
  RANK8: 8, RANK9: 9, RANK10: 10, RANKJ: 11, RANKQ: 12, RANKK: 13,
  SMALL_JOKER: 16, BIG_JOKER: 17 };

const HandType = {
  INVALID: 0, SINGLE: 1, PAIR: 2, TRIPLE: 3,
  STRAIGHT: 4, BOMB: 5, ROCKET: 6,
};

function handTypeName(t: number): string {
  return ['invalid', 'single', 'pair', 'triple', 'straight', 'bomb', 'rocket'][t] || '?';
}

function newCard(s: number, r: number): Card {
  return { suit: s, rank: r, value: r >= 10 ? 10 : r };
}

function cardToString(c: Card): string {
  if (c.joker === 'small') return 'SJ';
  if (c.joker === 'big') return 'BJ';
  const suitChar = ['S', 'H', 'D', 'C'][c.suit] || 'J';
  let rs: string;
  const r = c.rank;
  if (r <= 9) rs = String(r);
  else if (r === 10) rs = '10';
  else if (r === 11) rs = 'J';
  else if (r === 12) rs = 'Q';
  else if (r === 13) rs = 'K';
  else rs = '?';
  return suitChar + rs;
}

function buildDeck(): Card[] {
  const d: Card[] = [];
  // 两副牌
  for (let set = 0; set < 2; set++) {
    for (let s = SUIT.SPADE; s <= SUIT.CLUB; s++)
      for (let r = RANK.RANK1; r <= RANK.RANKK; r++)
        d.push(newCard(s, r));
  }
  // 4张癞子(大小王各2张)
  for (let i = 0; i < 2; i++) {
    d.push({ suit: SUIT.JOKER, rank: RANK.SMALL_JOKER, value: 10, joker: 'small' });
    d.push({ suit: SUIT.JOKER, rank: RANK.BIG_JOKER, value: 10, joker: 'big' });
  }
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

function isJoker(c: Card): boolean {
  return c.rank === RANK.SMALL_JOKER || c.rank === RANK.BIG_JOKER;
}

// ─── 牌型判断 ───
// 掼蛋的顺子至少5张

function classify(cards: Card[]): number {
  const n = cards.length;

  // 火箭 (4张王)
  if (n === 4 && cards.every(c => isJoker(c))) return HandType.ROCKET;

  const h = rankHistogram(cards);
  let maxCnt = 0, diffRanks = 0;
  for (const c of h.values()) { if (c > 0) diffRanks++; if (c > maxCnt) maxCnt = c; }

  if (n === 1) return HandType.SINGLE;
  if (n === 2 && diffRanks === 1 && maxCnt === 2) return HandType.PAIR;
  if (n === 3 && diffRanks === 1 && maxCnt === 3) return HandType.TRIPLE;
  if (n >= 4 && diffRanks === 1 && maxCnt === n) return HandType.BOMB; // N张同点都是炸弹
  if (n >= 5 && isStraight(cards)) return HandType.STRAIGHT;

  return HandType.INVALID;
}

function isStraight(cards: Card[]): boolean {
  const n = cards.length;
  if (n < 5) return false;
  // 不能含王
  if (cards.some(c => isJoker(c))) return false;
  const h = rankHistogram(cards);
  for (const c of h.values()) if (c !== 1) return false;
  const ranks = cards.map(c => c.rank).sort((a, b) => a - b);
  // 不能超过K
  for (const r of ranks) if (r > RANK.RANKK) return false;
  for (let i = 1; i < n; i++) if (ranks[i] !== ranks[i - 1] + 1) return false;
  return true;
}

// 炸弹比较: 先比张数(多张炸弹大), 同张数比点数
function canBeat(newCards: Card[], newType: number, oldCards: Card[], oldType: number): boolean {
  if (newType === HandType.ROCKET) return true;
  if (oldType === HandType.ROCKET) return false;

  // 炸弹比较: 多张炸弹 > 少张炸弹
  if (newType === HandType.BOMB && oldType === HandType.BOMB) {
    if (newCards.length !== oldCards.length) return newCards.length > oldCards.length;
    return getMaxRank(newCards) > getMaxRank(oldCards);
  }

  // 炸弹可压普通牌
  if (newType === HandType.BOMB && oldType !== HandType.BOMB) return true;

  // 同类型同张数比较: 比最大牌
  if (newType !== oldType || newCards.length !== oldCards.length) return false;
  return getMaxRank(newCards) > getMaxRank(oldCards);
}

// ─── 引擎类 ───

export class GuanDanEngine {
  readonly gameType = 'guandan';
  readonly minPlayers = 4;
  readonly maxPlayers = 4;

  players: string[] = [];
  teams: [string[], string[]] = [[], []];  // [玩家0,玩家2] vs [玩家1,玩家3]
  hands: Record<string, Card[]> = {};
  deck: Card[] = [];
  turn: string = '';
  lastPlay: { type: number; cards: Card[] } | null = null;
  lastPlayer: string = '';
  passCount: number = 0;
  phase: string = 'waiting';
  scores: Record<string, number> = {};
  tributeDone: boolean = false;
  currentLevel: number = 2;  // 当前打的级牌(默认2)
  finalOrder: string[] = [];

  init(players: string[], config?: any): void {
    this.players = players.slice(0, 4);
    this.teams = [
      [this.players[0], this.players[2]],  // 对家一队
      [this.players[1], this.players[3]],
    ];
    this.hands = {};
    this.scores = {};
    for (const p of this.players) { this.scores[p] = 0; this.hands[p] = []; }
    this.currentLevel = config?.level || 2;
    this.phase = 'dealing';
  }

  deal(): void {
    this.deck = buildDeck();
    shuffle(this.deck);

    const cardsPerPlayer = 27;
    for (let i = 0; i < 4; i++) {
      this.hands[this.players[i]] = this.deck.slice(i * cardsPerPlayer, (i + 1) * cardsPerPlayer);
      this.hands[this.players[i]].sort((a, b) => a.rank !== b.rank ? a.rank - b.rank : a.suit - b.suit);
    }

    // 检查贡牌
    this._doTribute();

    // 第一个出牌 (有红心级牌的先出, 或随机)
    this.turn = this.players[0];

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
      teams: this.teams,
      remain,
      level: this.currentLevel,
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
    return {
      hand: hand.map(cardToString),
      score: this.scores[playerId] || 0,
      team: this._getTeam(playerId),
      hasWildcard: hand.some(c => c.rank === this.currentLevel),
    };
  }

  isGameOver(): boolean { return this.phase === 'result'; }

  getResult(): any {
    // 团队计分: 按出完顺序给团队积分
    const teamOrder: number[] = [];
    for (const pid of this.finalOrder) {
      const team = this._getTeam(pid);
      if (!teamOrder.includes(team)) teamOrder.push(team);
    }

    // 赢的队升级
    const winningTeam = teamOrder[0];
    const scores: Record<string, number> = {};
    for (const p of this.players) {
      scores[p] = this._getTeam(p) === winningTeam ? 30 : -30;
    }

    return {
      winners: this.teams[winningTeam],
      scores,
      details: {
        finalOrder: this.finalOrder,
        winningTeam,
        levelUp: this._getTeam(this.finalOrder[0]) === winningTeam,
      },
    };
  }

  // ─── AI ───
  aiDecide(playerId: string): any {
    const hand = this.hands[playerId] || [];
    if (hand.length === 0) return { type: 'pass', player_id: playerId, data: { action: 'pass' } };

    // 队友即将出完时尽量不打
    const teammateId = this._getTeammate(playerId);
    const teammateRemain = (this.hands[teammateId] || []).length;
    const isTeammateLastPlay = this.lastPlayer === teammateId;

    if (isTeammateLastPlay && this.lastPlay && teammateRemain > 0) {
      // 队友出牌了，不压，帮队友
      if (Math.random() < 0.8)
        return { type: 'pass', player_id: playerId, data: { action: 'pass' } };
    }

    if (!this.lastPlay || this.lastPlayer === playerId) {
      const lead = this._aiLead(hand);
      return { type: 'play_cards', player_id: playerId, data: { action: 'play_cards', cards: lead.map(cardToString) } };
    }

    // 如果上家是队友，大概率不压
    if (isTeammateLastPlay && Math.random() < 0.7) {
      return { type: 'pass', player_id: playerId, data: { action: 'pass' } };
    }

    const beat = this._aiBeat(hand, this.lastPlay);
    if (beat.length > 0) {
      // 手牌少时激进 (≤3张)
      if (hand.length <= 3 && Math.random() < 0.9) {
        return { type: 'play_cards', player_id: playerId, data: { action: 'play_cards', cards: beat.map(cardToString) } };
      }
      // 正常出牌概率
      if (Math.random() < 0.7) {
        return { type: 'play_cards', player_id: playerId, data: { action: 'play_cards', cards: beat.map(cardToString) } };
      }
    }

    return { type: 'pass', player_id: playerId, data: { action: 'pass' } };
  }

  // ─── 内部方法 ───

  private _getTeam(playerId: string): number {
    return this.teams[0].includes(playerId) ? 0 : 1;
  }

  private _getTeammate(playerId: string): string {
    for (const team of this.teams) {
      if (team.includes(playerId)) return team.find(id => id !== playerId)!;
    }
    return playerId;
  }

  private _doTribute(): void {
    // 贡牌: 上一局输的队给赢的队进贡最大的单牌
    // 简化版: 检测是否需要贡牌(有大王数差异)
    this.tributeDone = true;

    const team0Jokers = this.teams[0].reduce((s, pid) =>
      s + (this.hands[pid] || []).filter(c => isJoker(c)).length, 0);
    const team1Jokers = this.teams[1].reduce((s, pid) =>
      s + (this.hands[pid] || []).filter(c => isJoker(c)).length, 0);

    if (team0Jokers === team1Jokers) return;

    const fromTeam = team0Jokers > team1Jokers ? this.teams[0] : this.teams[1];
    const toTeam = team0Jokers > team1Jokers ? this.teams[1] : this.teams[0];

    // 找大王最多的进贡方
    let giverId = fromTeam[0];
    let maxJokers = 0;
    for (const pid of fromTeam) {
      const cnt = (this.hands[pid] || []).filter(c => isJoker(c)).length;
      if (cnt > maxJokers) { maxJokers = cnt; giverId = pid; }
    }

    // 进贡最大的非王牌
    const giverHand = this.hands[giverId] || [];
    const candidates = giverHand
      .filter(c => !isJoker(c))
      .sort((a, b) => b.rank - a.rank);
    if (candidates.length === 0) return;

    const tributeCard = candidates[0];
    this.hands[giverId] = giverHand.filter(c => c !== tributeCard);

    const receiverId = toTeam[Math.floor(Math.random() * toTeam.length)];
    this.hands[receiverId].push(tributeCard);
    this.hands[receiverId].sort((a, b) => a.rank !== b.rank ? a.rank - b.rank : a.suit - b.suit);

    this.tributeDone = true;
  }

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
      if (this.finalOrder.length >= 3) {
        // 3人出完 → 游戏结束
        const last = this.players.find(p => !this.finalOrder.includes(p));
        if (last) this.finalOrder.push(last);
        this.phase = 'result';
        return { valid: true, gameOver: true, data: { finalOrder: this.finalOrder } };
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

    // 3人都pass → 新一轮
    if (this.passCount >= 3) {
      this.lastPlay = null;
      this.lastPlayer = '';
      this.passCount = 0;
    }

    return { valid: true, nextTurn: this.turn };
  }

  private _nextTurn(): void {
    const idx = this.players.indexOf(this.turn);
    for (let i = 1; i <= 4; i++) {
      const next = this.players[(idx + i) % 4];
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
      if (c >= 2 && hand.length > 2) return this._findRankCards(hand, r, 2);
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
        for (const [r, c] of h) if (c >= 2 && r > last.cards[0].rank) return this._findRankCards(hand, r, 2);
        break;
      case HandType.TRIPLE:
        for (const [r, c] of h) if (c >= 3 && r > last.cards[0].rank) return this._findRankCards(hand, r, 3);
        break;
      case HandType.STRAIGHT: {
        const sz = last.cards.length;
        const startRank = last.cards[0].rank;
        for (let start = startRank + 1; start <= 13 - sz + 1; start++) {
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

    // 尝试炸弹(多张优先)
    const bombs: { rank: number; count: number }[] = [];
    for (const [r, c] of h) {
      if (c >= 4 && !isJoker({ suit: 0, rank: r, value: 0 })) {
        bombs.push({ rank: r, count: c });
      }
    }
    bombs.sort((a, b) => a.count !== b.count ? a.count - b.count : a.rank - b.rank);

    if (last.type === HandType.BOMB) {
      // 需要更大/更多张的炸弹
      for (const b of bombs) {
        if (b.count > last.cards.length || (b.count === last.cards.length && b.rank > last.cards[0].rank))
          return this._findRankCards(hand, b.rank, b.count);
      }
    } else if (bombs.length > 0) {
      const b = bombs[0];
      return this._findRankCards(hand, b.rank, b.count);
    }

    // 火箭
    const jokersInHand = hand.filter(c => isJoker(c));
    if (jokersInHand.length >= 2) return jokersInHand.slice(0, 2);

    return [];
  }

  private _findRankCards(hand: Card[], rank: number, count: number): Card[] {
    const r: Card[] = [];
    for (const c of hand) if (c.rank === rank && r.length < count) r.push(c);
    return r;
  }
}
