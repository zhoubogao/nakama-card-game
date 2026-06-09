// 德州扑克引擎 — TypeScript
// 支持 2-9 人，含翻牌/转牌/河牌/摊牌完整流程

// ─── 类型定义 ───
interface Card { suit: number; rank: number; }

enum TexasPhase {
  WAITING = 'waiting',
  PREFLOP = 'preflop',
  FLOP = 'flop',
  TURN = 'turn',
  RIVER = 'river',
  SHOWDOWN = 'showdown',
  RESULT = 'result',
}

enum PlayerStatus {
  ACTIVE = 'active',
  FOLDED = 'folded',
  ALL_IN = 'all_in',
}

interface TexasPlayer {
  id: string;
  hand: Card[];
  chips: number;
  bet: number;
  status: PlayerStatus;
}

interface TexasActionData {
  action?: string;       // 'fold' | 'call' | 'raise' | 'all_in' | 'check'
  amount?: number;
}

interface ActionResult {
  valid: boolean;
  message?: string;
  nextTurn?: string;
  gameOver?: boolean;
  data?: any;
}

interface PotInfo {
  amount: number;
  eligible: Set<string>;  // 有权赢取此底池的玩家
}

const SUIT = { SPADE: 0, HEART: 1, DIAMOND: 2, CLUB: 3 };
const RANK = { TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8,
  NINE: 9, TEN: 10, JACK: 11, QUEEN: 12, KING: 13, ACE: 14 };

// ─── 牌型等级 ───
const HandRank = {
  HIGH_CARD: 0, ONE_PAIR: 1, TWO_PAIR: 2, THREE_OF_A_KIND: 3,
  STRAIGHT: 4, FLUSH: 5, FULL_HOUSE: 6, FOUR_OF_A_KIND: 7,
  STRAIGHT_FLUSH: 8, ROYAL_FLUSH: 9,
} as const;

const HandRankNames = [
  '高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺', '皇家同花顺',
];

// ─── 工具函数 ───
function newCard(s: number, r: number): Card { return { suit: s, rank: r }; }

function cardToString(c: Card): string {
  const suitChar = ['S', 'H', 'D', 'C'][c.suit];
  let rs: string;
  const r = c.rank;
  if (r <= 10) rs = String(r);
  else if (r === 11) rs = 'J';
  else if (r === 12) rs = 'Q';
  else if (r === 13) rs = 'K';
  else if (r === 14) rs = 'A';
  else rs = '?';
  return suitChar + rs;
}

function buildDeck(): Card[] {
  const d: Card[] = [];
  for (let s = SUIT.SPADE; s <= SUIT.CLUB; s++)
    for (let r = RANK.TWO; r <= RANK.ACE; r++)
      d.push(newCard(s, r));
  return d;
}

function shuffle<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

// ─── 手牌评估 ───

interface HandEval {
  category: number;
  highCard: number;
  kickers: number[];
  name: string;
}

function rankHistogram(cards: Card[]): Map<number, number> {
  const h = new Map<number, number>();
  for (const c of cards) h.set(c.rank, (h.get(c.rank) || 0) + 1);
  return h;
}

function evaluateHand(hand: Card[], community: Card[]): HandEval {
  const all = [...hand, ...community];
  if (all.length < 5) return { category: -1, highCard: 0, kickers: [], name: '未完成' };

  // 生成所有5张组合并评估最佳
  let best: HandEval = { category: 0, highCard: 0, kickers: [], name: '高牌' };

  function evalFive(cards: Card[]): HandEval {
    const h = rankHistogram(cards);
    const counts = Array.from(h.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const ranks = cards.map(c => c.rank).sort((a, b) => b - a);

    // 同花检测
    const suits = new Set(cards.map(c => c.suit));
    const isFlush = suits.size === 1;

    // 顺子检测 (含 A-2-3-4-5 特殊情况)
    let isStraight = false;
    let straightHigh = 0;
    if (ranks[0] - ranks[4] === 4 && new Set(ranks).size === 5) {
      isStraight = true;
      straightHigh = ranks[0];
    }
    // A-2-3-4-5
    if (ranks[0] === 14 && ranks[1] === 5 && ranks[2] === 4 && ranks[3] === 3 && ranks[4] === 2) {
      isStraight = true;
      straightHigh = 5;
    }

    // 皇家同花顺
    if (isFlush && isStraight && straightHigh === 14)
      return { category: HandRank.ROYAL_FLUSH, highCard: 14, kickers: [], name: '皇家同花顺' };
    // 同花顺
    if (isFlush && isStraight)
      return { category: HandRank.STRAIGHT_FLUSH, highCard: straightHigh, kickers: [], name: '同花顺' };
    // 四条
    if (counts[0][1] === 4)
      return { category: HandRank.FOUR_OF_A_KIND, highCard: counts[0][0], kickers: [counts[1][0]], name: '四条' };
    // 葫芦
    if (counts[0][1] === 3 && counts[1][1] === 2)
      return { category: HandRank.FULL_HOUSE, highCard: counts[0][0], kickers: [counts[1][0]], name: '葫芦' };
    // 同花
    if (isFlush)
      return { category: HandRank.FLUSH, highCard: ranks[0], kickers: ranks.slice(1), name: '同花' };
    // 顺子
    if (isStraight)
      return { category: HandRank.STRAIGHT, highCard: straightHigh, kickers: [], name: '顺子' };
    // 三条
    if (counts[0][1] === 3)
      return { category: HandRank.THREE_OF_A_KIND, highCard: counts[0][0],
        kickers: counts.slice(1).map(c => c[0]).sort((a, b) => b - a), name: '三条' };
    // 两对
    if (counts[0][1] === 2 && counts[1][1] === 2) {
      const pairs = [counts[0][0], counts[1][0]].sort((a, b) => b - a);
      return { category: HandRank.TWO_PAIR, highCard: pairs[0], kickers: [pairs[1], counts[2][0]], name: '两对' };
    }
    // 一对
    if (counts[0][1] === 2)
      return { category: HandRank.ONE_PAIR, highCard: counts[0][0],
        kickers: counts.slice(1).map(c => c[0]).sort((a, b) => b - a), name: '一对' };
    // 高牌
    return { category: HandRank.HIGH_CARD, highCard: ranks[0], kickers: ranks.slice(1), name: '高牌' };
  }

  // 遍历所有5张组合
  const n = all.length;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      for (let c = b + 1; c < n; c++) {
        for (let d = c + 1; d < n; d++) {
          for (let e = d + 1; e < n; e++) {
            const comb = [all[a], all[b], all[c], all[d], all[e]];
            const ev = evalFive(comb);
            if (ev.category > best.category) best = ev;
            else if (ev.category === best.category) {
              if (ev.highCard > best.highCard) best = ev;
              else if (ev.highCard === best.highCard) {
                for (let i = 0; i < Math.min(ev.kickers.length, best.kickers.length); i++) {
                  if (ev.kickers[i] > best.kickers[i]) { best = ev; break; }
                  if (ev.kickers[i] < best.kickers[i]) break;
                }
              }
            }
          }
        }
      }
    }
  }
  return best;
}

function compareEvaluations(a: HandEval, b: HandEval): number {
  if (a.category !== b.category) return a.category - b.category;
  if (a.highCard !== b.highCard) return a.highCard - b.highCard;
  for (let i = 0; i < Math.min(a.kickers.length, b.kickers.length); i++) {
    if (a.kickers[i] !== b.kickers[i]) return a.kickers[i] - b.kickers[i];
  }
  return 0;
}

// ─── 引擎类 ───

export class TexasEngine {
  readonly gameType = 'texas';
  readonly minPlayers = 2;
  readonly maxPlayers = 9;

  players: TexasPlayer[] = [];
  community: Card[] = [];
  deck: Card[] = [];
  pot: number = 0;
  phase: TexasPhase = TexasPhase.WAITING;
  turn: string = '';
  currentBet: number = 0;          // 当前回合需要跟注的金额
  smallBlind: number = 5;
  bigBlind: number = 10;
  dealerIdx: number = 0;
  currentPlayerIdx: number = 0;
  sidePots: PotInfo[] = [];
  config: any = {};

  init(players: string[], config?: any): void {
    this.players = players.map(id => ({
      id,
      hand: [],
      chips: config?.initialChips || 1000,
      bet: 0,
      status: PlayerStatus.ACTIVE,
    }));
    this.config = config || {};
    this.smallBlind = config?.smallBlind || 5;
    this.bigBlind = config?.bigBlind || 10;
    this.dealerIdx = 0;
    this.phase = TexasPhase.WAITING;
  }

  deal(): void {
    this.deck = buildDeck();
    shuffle(this.deck);
    this.community = [];
    this.pot = 0;
    this.currentBet = this.bigBlind;
    this.phase = TexasPhase.PREFLOP;

    // 每人发2张
    for (const p of this.players) {
      p.hand = [this.deck.pop()!, this.deck.pop()!];
      p.bet = 0;
      p.status = PlayerStatus.ACTIVE;
    }

    // 小盲/大盲
    const sbIdx = (this.dealerIdx + 1) % this.players.length;
    const bbIdx = (this.dealerIdx + 2) % this.players.length;

    if (this.players.length > 2) {
      this._placeBlind(this.players[sbIdx], this.smallBlind);
      this._placeBlind(this.players[bbIdx], this.bigBlind);
      this.currentPlayerIdx = (this.dealerIdx + 3) % this.players.length;
    } else {
      // 二人制: dealer = SB
      this._placeBlind(this.players[this.dealerIdx], this.smallBlind);
      this._placeBlind(this.players[(this.dealerIdx + 1) % 2], this.bigBlind);
      this.currentPlayerIdx = this.dealerIdx;
    }

    this.turn = this.players[this.currentPlayerIdx].id;
  }

  handleAction(action: any): ActionResult {
    const player = this.players.find(p => p.id === action.player_id);
    if (!player) return { valid: false, message: 'player not found' };
    if (action.player_id !== this.turn) return { valid: false, message: 'not your turn' };
    if (player.status === PlayerStatus.FOLDED || player.status === PlayerStatus.ALL_IN)
      return { valid: false, message: 'cannot act' };

    const actionType = action.data?.action || action.data;
    switch (actionType) {
      case 'fold': return this._handleFold(action.player_id);
      case 'check': return this._handleCheck(action.player_id);
      case 'call': return this._handleCall(action.player_id);
      case 'raise': return this._handleRaise(action.player_id, action.data?.amount);
      case 'all_in': return this._handleAllIn(action.player_id);
      default: return { valid: false, message: 'unknown action' };
    }
  }

  // ─── 状态查询 ───
  getState(): any {
    return {
      game: this.gameType,
      phase: this.phase,
      turn: this.turn,
      players: this.players.map(p => ({
        id: p.id,
        chips: p.chips,
        bet: p.bet,
        status: p.status,
        handSize: p.hand.length,
      })),
      community: this.community.map(cardToString),
      communitySize: this.community.length,
      pot: this.pot,
      currentBet: this.currentBet,
      dealerIdx: this.dealerIdx,
    };
  }

  getSelfState(playerId: string): any {
    const p = this.players.find(p => p.id === playerId);
    return {
      hand: (p?.hand || []).map(cardToString),
      chips: p?.chips || 0,
      bet: p?.bet || 0,
      status: p?.status || '',
    };
  }

  isGameOver(): boolean { return this.phase === TexasPhase.RESULT; }

  getResult(): any {
    const active = this.players.filter(p => p.status !== PlayerStatus.FOLDED);
    if (active.length === 1) {
      return {
        winners: [active[0].id],
        scores: this._buildScores(active[0].id),
        details: { community: this.community.map(cardToString), handEvals: {} },
      };
    }

    // Showdown: 对比所有活跃玩家
    const evals = new Map<string, HandEval>();
    for (const p of active) {
      evals.set(p.id, evaluateHand(p.hand, this.community));
    }

    let winner = active[0];
    let bestEval = evals.get(winner.id)!;
    for (let i = 1; i < active.length; i++) {
      const ev = evals.get(active[i].id)!;
      if (compareEvaluations(ev, bestEval) > 0) {
        winner = active[i];
        bestEval = ev;
      }
    }

    const evalsObj: any = {};
    for (const [id, ev] of evals) {
      evalsObj[id] = { category: ev.category, name: ev.name, highCard: ev.highCard };
    }

    return {
      winners: [winner.id],
      scores: this._buildScores(winner.id),
      details: {
        community: this.community.map(cardToString),
        handEvals: evalsObj,
        winningHand: bestEval.name,
      },
    };
  }

  // ─── AI ───
  aiDecide(playerId: string): any {
    const player = this.players.find(p => p.id === playerId);
    if (!player || player.status === PlayerStatus.FOLDED || player.status === PlayerStatus.ALL_IN)
      return { type: 'fold', player_id: playerId, data: { action: 'fold' } };

    // 评估手牌强度
    const ev = evaluateHand(player.hand, this.community);

    // 保守 AI: category >= 2 (两对以上) 加注, >= 1 (一对) 跟注, 否则弃牌
    const callAmount = this.currentBet - player.bet;

    if (ev.category >= 5) {
      // 同花以上: 加注
      const raiseTo = this.currentBet + this.bigBlind * 2;
      if (raiseTo >= player.chips) return { type: 'all_in', player_id: playerId, data: { action: 'all_in' } };
      return { type: 'raise', player_id: playerId, data: { action: 'raise', amount: raiseTo } };
    } else if (ev.category >= 2) {
      // 两对/三条/葫芦/四条: 跟注或小加注
      if (Math.random() < 0.3) {
        const raiseTo = this.currentBet + this.bigBlind;
        if (raiseTo >= player.chips) return { type: 'all_in', player_id: playerId, data: { action: 'all_in' } };
        return { type: 'raise', player_id: playerId, data: { action: 'raise', amount: raiseTo } };
      }
      if (callAmount === 0) return { type: 'check', player_id: playerId, data: { action: 'check' } };
      return { type: 'call', player_id: playerId, data: { action: 'call' } };
    } else if (ev.category === 1) {
      // 一对: 小注跟注
      if (callAmount > this.bigBlind * 4) {
        if (Math.random() < 0.5)
          return { type: 'fold', player_id: playerId, data: { action: 'fold' } };
      }
      if (callAmount === 0) return { type: 'check', player_id: playerId, data: { action: 'check' } };
      return { type: 'call', player_id: playerId, data: { action: 'call' } };
    } else {
      // 高牌: 小注可能跟, 大注弃
      if (callAmount === 0 && Math.random() < 0.6)
        return { type: 'check', player_id: playerId, data: { action: 'check' } };
      if (callAmount <= this.bigBlind * 2 && Math.random() < 0.3)
        return { type: 'call', player_id: playerId, data: { action: 'call' } };
      return { type: 'fold', player_id: playerId, data: { action: 'fold' } };
    }
  }

  // ─── 内部方法 ───

  private _placeBlind(p: TexasPlayer, amount: number): void {
    const actual = Math.min(amount, p.chips);
    p.chips -= actual;
    p.bet += actual;
    this.pot += actual;
    if (p.chips === 0) p.status = PlayerStatus.ALL_IN;
  }

  private _handleFold(playerId: string): ActionResult {
    const p = this.players.find(p => p.id === playerId)!;
    p.status = PlayerStatus.FOLDED;
    return this._nextPlayer();
  }

  private _handleCheck(playerId: string): ActionResult {
    const p = this.players.find(p => p.id === playerId)!;
    if (p.bet < this.currentBet) return { valid: false, message: 'cannot check, must call or raise' };
    return this._nextPlayer();
  }

  private _handleCall(playerId: string): ActionResult {
    const p = this.players.find(p => p.id === playerId)!;
    const callAmount = this.currentBet - p.bet;
    const actual = Math.min(callAmount, p.chips);
    p.chips -= actual;
    p.bet += actual;
    this.pot += actual;
    if (p.chips === 0) p.status = PlayerStatus.ALL_IN;
    return this._nextPlayer();
  }

  private _handleRaise(playerId: string, amount?: number): ActionResult {
    const p = this.players.find(p => p.id === playerId)!;
    const minRaise = this.currentBet + this.bigBlind;
    const raiseTo = amount || minRaise;
    if (raiseTo < minRaise) return { valid: false, message: `min raise is ${minRaise}` };
    const callAmount = raiseTo - p.bet;
    const actual = Math.min(callAmount, p.chips);
    p.chips -= actual;
    p.bet += actual;
    this.pot += actual;
    this.currentBet = p.bet;
    if (p.chips === 0) p.status = PlayerStatus.ALL_IN;
    // Raise resets the last-to-act counter
    return this._nextPlayer(true);
  }

  private _handleAllIn(playerId: string): ActionResult {
    const p = this.players.find(p => p.id === playerId)!;
    const amount = p.chips;
    p.bet += amount;
    this.pot += amount;
    p.chips = 0;
    p.status = PlayerStatus.ALL_IN;
    if (p.bet > this.currentBet) this.currentBet = p.bet;
    return this._nextPlayer();
  }

  private _nextPlayer(isRaise: boolean = false): ActionResult {
    // 检查是否所有人都已行动且注额一致
    if (this._roundComplete()) {
      return this._advancePhase();
    }

    // 找到下一个可以行动的玩家
    do {
      this.currentPlayerIdx = (this.currentPlayerIdx + 1) % this.players.length;
    } while (
      this.players[this.currentPlayerIdx].status === PlayerStatus.FOLDED ||
      this.players[this.currentPlayerIdx].status === PlayerStatus.ALL_IN
    );

    this.turn = this.players[this.currentPlayerIdx].id;

    return { valid: true, nextTurn: this.turn };
  }

  private _roundComplete(): boolean {
    const active = this.players.filter(p => p.status === PlayerStatus.ACTIVE);
    if (active.length <= 1) return true;

    // 所有活跃玩家注额一致
    return active.every(p => p.bet === this.currentBet || p.status === PlayerStatus.ALL_IN);
  }

  private _advancePhase(): ActionResult {
    // 重置注额
    for (const p of this.players) p.bet = 0;
    this.currentBet = 0;

    switch (this.phase) {
      case TexasPhase.PREFLOP:
        this.community.push(this.deck.pop()!, this.deck.pop()!, this.deck.pop()!);
        this.phase = TexasPhase.FLOP;
        break;
      case TexasPhase.FLOP:
        this.community.push(this.deck.pop()!);
        this.phase = TexasPhase.TURN;
        break;
      case TexasPhase.TURN:
        this.community.push(this.deck.pop()!);
        this.phase = TexasPhase.RIVER;
        break;
      case TexasPhase.RIVER:
        this.phase = TexasPhase.SHOWDOWN;
        return this._resolveShowdown();
      default:
        break;
    }

    // 找第一个活跃玩家作为下一个行动者
    this.currentPlayerIdx = this.dealerIdx;
    do {
      this.currentPlayerIdx = (this.currentPlayerIdx + 1) % this.players.length;
    } while (
      this.players[this.currentPlayerIdx].status === PlayerStatus.FOLDED ||
      this.players[this.currentPlayerIdx].status === PlayerStatus.ALL_IN
    );
    this.turn = this.players[this.currentPlayerIdx].id;

    return {
      valid: true,
      nextTurn: this.turn,
      data: { phase: this.phase, community: this.community.map(cardToString) },
    };
  }

  private _resolveShowdown(): ActionResult {
    const active = this.players.filter(p => p.status !== PlayerStatus.FOLDED);

    if (active.length === 1) {
      // 所有人弃牌
      active[0].chips += this.pot;
      this.phase = TexasPhase.RESULT;
      return {
        valid: true,
        gameOver: true,
        data: { winner: active[0].id, byFold: true, amount: this.pot },
      };
    }

    // 评估手牌
    const evals = new Map<string, HandEval>();
    for (const p of active) {
      evals.set(p.id, evaluateHand(p.hand, this.community));
    }

    let winner = active[0];
    let bestEval = evals.get(winner.id)!;
    for (let i = 1; i < active.length; i++) {
      const ev = evals.get(active[i].id)!;
      if (compareEvaluations(ev, bestEval) > 0) {
        winner = active[i];
        bestEval = ev;
      }
    }

    winner.chips += this.pot;
    this.phase = TexasPhase.RESULT;

    return {
      valid: true,
      gameOver: true,
      data: {
        winner: winner.id,
        handEval: bestEval,
        amount: this.pot,
        byFold: false,
      },
    };
  }

  private _buildScores(winnerId: string): Record<string, number> {
    const scores: Record<string, number> = {};
    for (const p of this.players) {
      scores[p.id] = p.chips - 1000;  // 净收益
    }
    return scores;
  }
}
