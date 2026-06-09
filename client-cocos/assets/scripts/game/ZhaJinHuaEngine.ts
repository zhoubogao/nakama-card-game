// 扎金花引擎 — TypeScript
// 支持 2-6 人，含看牌/跟注/加注/比牌/弃牌

interface Card { suit: number; rank: number; }

enum ZJHPhase {
  WAITING = 'waiting',
  DEALING = 'dealing',
  PLAYING = 'playing',
  COMPARING = 'comparing',
  RESULT = 'result',
}

enum ZJHPlayerStatus {
  ACTIVE = 'active',
  FOLDED = 'folded',
}

interface ZJHPlayer {
  id: string;
  hand: Card[];
  chips: number;
  bet: number;
  status: ZJHPlayerStatus;
  looked: boolean;
}

// ─── 牌型等级 ───
const ZJHRank = {
  HIGH_CARD: 0,    // 散牌
  PAIR: 1,         // 对子
  STRAIGHT: 2,     // 顺子
  FLUSH: 3,        // 同花
  STRAIGHT_FLUSH: 4, // 同花顺
  LEOPARD: 5,      // 豹子 (三条)
};

const ZJHRankNames = ['散牌', '对子', '顺子', '同花', '同花顺', '豹子'];

interface ZJHHandEval {
  category: number;
  highCard: number;
  name: string;
}

// ─── 工具函数 ───
function newCard(s: number, r: number): Card { return { suit: s, rank: r }; }

function cardToString(c: Card): string {
  const suitChar = ['S', 'H', 'D', 'C'][c.suit] || 'J';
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
  for (let s = 0; s < 4; s++)
    for (let r = 2; r <= 14; r++)
      d.push(newCard(s, r));
  return d;
}

function shuffle<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function evaluateZJH(hand: Card[]): ZJHHandEval {
  if (hand.length !== 3) return { category: -1, highCard: 0, name: '无效' };

  const ranks = hand.map(c => c.rank).sort((a, b) => b - a);
  const suits = hand.map(c => c.suit);

  const isFlush = suits[0] === suits[1] && suits[1] === suits[2];
  const isLeopard = ranks[0] === ranks[1] && ranks[1] === ranks[2];

  // A-2-3 顺子
  const isA23 = ranks[0] === 14 && ranks[1] === 3 && ranks[2] === 2;
  const isStraight = (ranks[0] - ranks[1] === 1 && ranks[1] - ranks[2] === 1) || isA23;
  const straightHigh = isA23 ? 3 : ranks[0];

  const rankCount = new Map<number, number>();
  for (const r of ranks) rankCount.set(r, (rankCount.get(r) || 0) + 1);
  const counts = Array.from(rankCount.values()).sort((a, b) => b - a);

  if (isLeopard) return { category: ZJHRank.LEOPARD, highCard: ranks[0], name: '豹子' };
  if (isFlush && isStraight) return { category: ZJHRank.STRAIGHT_FLUSH, highCard: straightHigh, name: '同花顺' };
  if (isFlush) return { category: ZJHRank.FLUSH, highCard: ranks[0], name: '同花' };
  if (isStraight) return { category: ZJHRank.STRAIGHT, highCard: straightHigh, name: '顺子' };
  if (counts[0] === 2) {
    const pairRank = Array.from(rankCount.entries()).find(([, c]) => c === 2)![0];
    return { category: ZJHRank.PAIR, highCard: pairRank, name: '对子' };
  }
  // 散牌: A23 特殊处理 (A23 最大散牌)
  const highCard = isA23 ? 3 : ranks[0];
  return { category: ZJHRank.HIGH_CARD, highCard: highCard, name: '散牌' };
}

function compareZJH(a: ZJHHandEval, b: ZJHHandEval): number {
  if (a.category !== b.category) return a.category - b.category;
  return a.highCard - b.highCard;
}

// ─── 引擎类 ───

export class ZhaJinHuaEngine {
  readonly gameType = 'zhaijinhua';
  readonly minPlayers = 2;
  readonly maxPlayers = 6;

  players: ZJHPlayer[] = [];
  deck: Card[] = [];
  pot: number = 0;
  currentBet: number = 5;         // 当前单注金额
  phase: ZJHPhase = ZJHPhase.WAITING;
  turnIdx: number = 0;
  blindBet: number = 1;           // 暗注 = currentBet
  seenBet: number = 2;            // 明注 = currentBet * 2
  comparing: boolean = false;     // 正在比牌中
  config: any = {};

  init(players: string[], config?: any): void {
    this.players = players.map(id => ({
      id,
      hand: [],
      chips: config?.initialChips || 200,
      bet: 0,
      status: ZJHPlayerStatus.ACTIVE,
      looked: false,
    }));
    this.config = config || {};
    this.currentBet = config?.baseBet || 5;
    this.blindBet = 1;
    this.seenBet = 2;
    this.turnIdx = 0;
    this.phase = ZJHPhase.WAITING;
  }

  deal(): void {
    this.deck = buildDeck();
    shuffle(this.deck);
    this.pot = 0;
    this.comparing = false;

    for (const p of this.players) {
      p.hand = [this.deck.pop()!, this.deck.pop()!, this.deck.pop()!];
      p.status = ZJHPlayerStatus.ACTIVE;
      p.looked = false;
      p.bet = 0;
    }

    // 每人自动下底注
    for (const p of this.players) {
      const ante = Math.min(this.currentBet, p.chips);
      p.chips -= ante;
      p.bet += ante;
      this.pot += ante;
    }

    this.turnIdx = 0;
    this.phase = ZJHPhase.PLAYING;
  }

  handleAction(action: any): any {
    const player = this.players.find(p => p.id === action.player_id);
    if (!player) return { valid: false, message: 'player not found' };
    if (player.id !== this.players[this.turnIdx].id)
      return { valid: false, message: 'not your turn' };
    if (player.status === ZJHPlayerStatus.FOLDED)
      return { valid: false, message: 'folded' };
    if (this.comparing) return { valid: false, message: 'comparing in progress' };

    const actionType = action.data?.action || action.data;
    switch (actionType) {
      case 'look': return this._handleLook(action.player_id);
      case 'call': return this._handleCall(action.player_id);
      case 'raise': return this._handleRaise(action.player_id);
      case 'fold': return this._handleFold(action.player_id);
      case 'compare': return this._handleCompare(action.player_id, action.data?.target);
      default: return { valid: false, message: 'unknown action' };
    }
  }

  getState(): any {
    return {
      game: this.gameType,
      phase: this.phase,
      turn: this.players[this.turnIdx]?.id || '',
      players: this.players.map(p => ({
        id: p.id,
        chips: p.chips,
        status: p.status,
        looked: p.looked,
        bet: p.bet,
      })),
      pot: this.pot,
      currentBet: this.currentBet,
    };
  }

  getSelfState(playerId: string): any {
    const p = this.players.find(p => p.id === playerId);
    return {
      hand: (p?.hand || []).map(cardToString),
      chips: p?.chips || 0,
      looked: p?.looked || false,
      status: p?.status || '',
      handEval: p && p.status === ZJHPlayerStatus.ACTIVE ? evaluateZJH(p.hand) : null,
    };
  }

  isGameOver(): boolean { return this.phase === ZJHPhase.RESULT; }

  getResult(): any {
    const active = this.players.filter(p => p.status === ZJHPlayerStatus.ACTIVE);
    if (active.length === 0) return { winners: [], scores: {} };

    // 评估所有活跃玩家
    const evals = active.map(p => ({ player: p, eval: evaluateZJH(p.hand) }));
    evals.sort((a, b) => compareZJH(b.eval, a.eval));  // 降序

    const winner = evals[0].player;
    winner.chips += this.pot;

    const evalsObj: any = {};
    for (const { player, eval: ev } of evals) {
      evalsObj[player.id] = { category: ev.category, name: ev.name, highCard: ev.highCard };
    }

    const scores: Record<string, number> = {};
    for (const p of this.players) scores[p.id] = p.chips - 200;

    return {
      winners: [winner.id],
      scores,
      details: {
        pot: this.pot,
        handEvals: evalsObj,
        winningHand: evals[0].eval.name,
      },
    };
  }

  // ─── AI ───
  aiDecide(playerId: string): any {
    const player = this.players.find(p => p.id === playerId);
    if (!player || player.status === ZJHPlayerStatus.FOLDED)
      return { type: 'fold', player_id: playerId, data: { action: 'fold' } };

    const ev = evaluateZJH(player.hand);

    // 根据牌力决策
    if (ev.category >= ZJHRank.STRAIGHT_FLUSH) {
      // 同花顺/豹子: 激进加注
      if (Math.random() < 0.4)
        return { type: 'raise', player_id: playerId, data: { action: 'raise' } };
      return { type: 'call', player_id: playerId, data: { action: 'call' } };
    } else if (ev.category >= ZJHRank.FLUSH) {
      // 同花: 大概率跟注
      if (Math.random() < 0.7)
        return { type: 'call', player_id: playerId, data: { action: 'call' } };
      return { type: 'fold', player_id: playerId, data: { action: 'fold' } };
    } else if (ev.category >= ZJHRank.STRAIGHT) {
      // 顺子: 半跟半弃
      if (Math.random() < 0.5)
        return { type: 'call', player_id: playerId, data: { action: 'call' } };
      return { type: 'fold', player_id: playerId, data: { action: 'fold' } };
    } else if (ev.category >= ZJHRank.PAIR) {
      // 对子: 小概率跟
      if (this.currentBet <= 10 && Math.random() < 0.4)
        return { type: 'call', player_id: playerId, data: { action: 'call' } };
      return { type: 'fold', player_id: playerId, data: { action: 'fold' } };
    } else {
      // 散牌: 极少跟
      if (Math.random() < 0.15 && this.currentBet <= 5)
        return { type: 'call', player_id: playerId, data: { action: 'call' } };
      return { type: 'fold', player_id: playerId, data: { action: 'fold' } };
    }
  }

  // ─── 内部方法 ───

  private _handleLook(playerId: string): any {
    const p = this.players.find(p => p.id === playerId)!;
    p.looked = true;
    return { valid: true, data: { action: 'look', hand: p.hand.map(cardToString) } };
  }

  private _handleCall(playerId: string): any {
    const p = this.players.find(p => p.id === playerId)!;
    const cost = p.looked ? this.currentBet * this.seenBet : this.currentBet * this.blindBet;
    const actual = Math.min(cost, p.chips);
    p.chips -= actual;
    p.bet += actual;
    this.pot += actual;
    if (p.chips === 0) p.status = ZJHPlayerStatus.FOLDED;
    this._nextTurn();
    return { valid: true, nextTurn: this.players[this.turnIdx]?.id };
  }

  private _handleRaise(playerId: string): any {
    const p = this.players.find(p => p.id === playerId)!;
    this.currentBet *= 2;
    const cost = p.looked ? this.currentBet * this.seenBet : this.currentBet * this.blindBet;
    const actual = Math.min(cost, p.chips);
    p.chips -= actual;
    p.bet += actual;
    this.pot += actual;
    if (p.chips === 0) p.status = ZJHPlayerStatus.FOLDED;
    this._nextTurn();
    return { valid: true, nextTurn: this.players[this.turnIdx]?.id, data: { newBet: this.currentBet } };
  }

  private _handleFold(playerId: string): any {
    const p = this.players.find(p => p.id === playerId)!;
    p.status = ZJHPlayerStatus.FOLDED;

    // 只剩一个活跃玩家则结束
    const active = this.players.filter(p => p.status === ZJHPlayerStatus.ACTIVE);
    if (active.length === 1) {
      active[0].chips += this.pot;
      this.phase = ZJHPhase.RESULT;
      return { valid: true, gameOver: true, data: { winner: active[0].id, byFold: true } };
    }

    this._nextTurn();
    return { valid: true, nextTurn: this.players[this.turnIdx]?.id };
  }

  private _handleCompare(playerId: string, targetId?: string): any {
    const p = this.players.find(p => p.id === playerId)!;
    if (!p.looked) return { valid: false, message: 'must look before comparing' };

    // 找目标 (默认下一个活跃玩家)
    let targetIdx = (this.turnIdx + 1) % this.players.length;
    while (this.players[targetIdx].status === ZJHPlayerStatus.FOLDED) {
      targetIdx = (targetIdx + 1) % this.players.length;
    }
    const target = this.players[targetIdx];

    this.comparing = true;
    const myEval = evaluateZJH(p.hand);
    const targetEval = evaluateZJH(target.hand);
    const result = compareZJH(myEval, targetEval);

    // 失败者弃牌
    if (result > 0) {
      target.status = ZJHPlayerStatus.FOLDED;
    } else if (result < 0) {
      p.status = ZJHPlayerStatus.FOLDED;
    } else {
      // 平局: 挑战者输(庄家优势)
      p.status = ZJHPlayerStatus.FOLDED;
    }
    this.comparing = false;

    const active = this.players.filter(p => p.status === ZJHPlayerStatus.ACTIVE);
    if (active.length === 1) {
      active[0].chips += this.pot;
      this.phase = ZJHPhase.RESULT;
      return {
        valid: true,
        gameOver: true,
        data: {
          winner: active[0].id,
          comparer: playerId,
          target: target.id,
          comparerWon: result > 0,
        },
      };
    }

    this._nextTurn();
    return { valid: true, nextTurn: this.players[this.turnIdx]?.id };
  }

  private _nextTurn(): void {
    do {
      this.turnIdx = (this.turnIdx + 1) % this.players.length;
    } while (this.players[this.turnIdx].status === ZJHPlayerStatus.FOLDED);
  }
}
