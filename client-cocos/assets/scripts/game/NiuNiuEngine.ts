// 牛牛引擎 — TypeScript
// 庄闲对战，每人5张牌，计算牛数

interface Card { suit: number; rank: number; value: number; }

enum NiuNiuPhase {
  WAITING = 'waiting',
  BETTING = 'betting',
  DEALING = 'dealing',
  REVEAL = 'reveal',
  RESULT = 'result',
}

// ─── 牛牛牌型等级 ───
const NiuRank = {
  NO_NIU: 0,        // 无牛
  NIU_1: 1, NIU_2: 2, NIU_3: 3, NIU_4: 4, NIU_5: 5,
  NIU_6: 6, NIU_7: 7, NIU_8: 8, NIU_9: 9,
  NIU_NIU: 10,      // 牛牛 (三张凑10倍，剩下两张也是10倍)
  BOMB: 11,         // 炸弹牛 (4张同点)
  FIVE_FLOWER: 12,  // 五花牛 (5张都是J/Q/K)
};

const NiuRankNames = [
  '无牛', '牛1', '牛2', '牛3', '牛4', '牛5', '牛6', '牛7', '牛8', '牛9', '牛牛', '炸弹牛', '五花牛',
];

interface NiuHandEval {
  category: number;
  highCard: number;    // 用于同等级的平局打破
  name: string;
}

// ─── 工具函数 ───
function newCard(s: number, r: number): Card {
  return { suit: s, rank: r, value: r >= 10 ? 10 : r };
}

function cardToString(c: Card): string {
  const suitChar = ['S', 'H', 'D', 'C'][c.suit];
  let rs: string;
  const r = c.rank;
  if (r <= 10) rs = String(r);
  else if (r === 11) rs = 'J';
  else if (r === 12) rs = 'Q';
  else if (r === 13) rs = 'K';
  else if (r === 1) rs = 'A';
  else rs = '?';
  return suitChar + rs;
}

function buildDeck(): Card[] {
  const d: Card[] = [];
  for (let s = 0; s < 4; s++)
    for (let r = 1; r <= 13; r++)
      d.push(newCard(s, r));
  return d;
}

function shuffle<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

// ─── 牌型评估 ───

function evaluateNiuNiu(hand: Card[]): NiuHandEval {
  if (hand.length !== 5) return { category: -1, highCard: 0, name: '无效' };

  const values = hand.map(c => c.value);
  const ranks = hand.map(c => c.rank);

  // 五花牛: 5张全是 J/Q/K
  if (hand.every(c => c.rank >= 11))
    return { category: NiuRank.FIVE_FLOWER, highCard: Math.max(...ranks), name: '五花牛' };

  // 炸弹牛: 4张同点
  const rankCount = new Map<number, number>();
  for (const r of ranks) rankCount.set(r, (rankCount.get(r) || 0) + 1);
  for (const [, cnt] of rankCount) {
    if (cnt === 4) {
      const bombRank = Array.from(rankCount.entries()).find(([, c]) => c === 4)![0];
      return { category: NiuRank.BOMB, highCard: bombRank, name: '炸弹牛' };
    }
  }

  // 遍历所有三张组合
  let bestCategory = NiuRank.NO_NIU;
  let bestHigh = Math.max(...ranks);

  for (let a = 0; a < 5; a++) {
    for (let b = a + 1; b < 5; b++) {
      for (let c = b + 1; c < 5; c++) {
        const sum3 = values[a] + values[b] + values[c];
        if (sum3 % 10 === 0) {
          // 找到三张凑整
          const restSum = values.reduce((s, v, i) => (i === a || i === b || i === c) ? s : s + v, 0);
          const niu = restSum % 10;
          const category = niu === 0 ? NiuRank.NIU_NIU : niu;  // NIU_1 ~ NIU_9

          if (category > bestCategory) {
            bestCategory = category;
            bestHigh = Math.max(...ranks);
          } else if (category === bestCategory) {
            bestHigh = Math.max(bestHigh, ...ranks);
          }
        }
      }
    }
  }

  if (bestCategory === NiuRank.NO_NIU)
    return { category: NiuRank.NO_NIU, highCard: bestHigh, name: '无牛' };
  if (bestCategory === NiuRank.NIU_NIU)
    return { category: NiuRank.NIU_NIU, highCard: bestHigh, name: '牛牛' };

  return { category: bestCategory, highCard: bestHigh, name: `牛${bestCategory}` };
}

function compareNiuNiu(a: NiuHandEval, b: NiuHandEval): number {
  if (a.category !== b.category) return a.category - b.category;
  return a.highCard - b.highCard;
}

// ─── 引擎类 ───

export class NiuNiuEngine {
  readonly gameType = 'niuniu';
  readonly minPlayers = 2;
  readonly maxPlayers = 6;

  players: { id: string; hand: Card[]; stake: number; role: 'banker' | 'player' }[] = [];
  deck: Card[] = [];
  phase: NiuNiuPhase = NiuNiuPhase.WAITING;
  bankerIdx: number = 0;
  config: any = {};
  stakes: Record<string, number> = {}; // player_id -> stake multiplier

  init(players: string[], config?: any): void {
    this.players = players.map((id, i) => ({
      id,
      hand: [],
      stake: 1,
      role: i === 0 ? 'banker' as const : 'player' as const,
    }));
    this.config = config || {};
    this.bankerIdx = 0;
    this.stakes = {};
    this.phase = NiuNiuPhase.BETTING;
  }

  deal(): void {
    this.deck = buildDeck();
    shuffle(this.deck);

    for (const p of this.players) {
      p.hand = [];
      for (let i = 0; i < 5; i++) p.hand.push(this.deck.pop()!);
    }

    this.phase = NiuNiuPhase.REVEAL;
  }

  handleAction(action: any): any {
    const actionType = action.data?.action || action.data;
    switch (actionType) {
      case 'bet': return this._handleBet(action.player_id, action.data?.multiplier || 1);
      case 'reveal': return this._handleReveal(action.player_id);
      default: return { valid: false, message: 'unknown action' };
    }
  }

  getState(): any {
    return {
      game: this.gameType,
      phase: this.phase,
      players: this.players.map(p => ({
        id: p.id,
        role: p.role,
        stake: this.stakes[p.id] || 1,
      })),
      bankerIdx: this.bankerIdx,
    };
  }

  getSelfState(playerId: string): any {
    const p = this.players.find(p => p.id === playerId);
    return {
      hand: (p?.hand || []).map(cardToString),
      role: p?.role || 'player',
      stake: this.stakes[playerId] || 1,
      handEval: p?.hand.length === 5 ? evaluateNiuNiu(p.hand) : null,
    };
  }

  isGameOver(): boolean { return this.phase === NiuNiuPhase.RESULT; }

  getResult(): any {
    const banker = this.players[this.bankerIdx];
    const bankerEval = evaluateNiuNiu(banker.hand);

    const scores: Record<string, number> = {};
    const winners: string[] = [];

    for (const p of this.players) {
      if (p.id === banker.id) continue;
      const playerEval = evaluateNiuNiu(p.hand);
      const multiplier = this.stakes[p.id] || 1;
      const cmp = compareNiuNiu(playerEval, bankerEval);

      if (cmp > 0) {
        // 闲家赢
        scores[p.id] = (scores[p.id] || 0) + 10 * multiplier;
        scores[banker.id] = (scores[banker.id] || 0) - 10 * multiplier;
        winners.push(p.id);
      } else if (cmp < 0) {
        // 庄家赢
        scores[p.id] = (scores[p.id] || 0) - 10 * multiplier;
        scores[banker.id] = (scores[banker.id] || 0) + 10 * multiplier;
      }
      // 平局无输赢
    }

    // 庄家永远在赢家列表里如果没人赢他
    if (winners.length === 0) winners.push(banker.id);

    const evalsObj: any = {};
    for (const p of this.players) {
      const ev = evaluateNiuNiu(p.hand);
      evalsObj[p.id] = { category: ev.category, name: ev.name, highCard: ev.highCard };
    }

    return {
      winners,
      scores,
      details: { handEvals: evalsObj },
    };
  }

  // ─── AI ───
  aiDecide(playerId: string): any {
    const p = this.players.find(p => p.id === playerId);
    if (!p) return { type: 'bet', player_id: playerId, data: { action: 'bet', multiplier: 1 } };

    // 下注阶段: 随机1-3倍
    if (this.phase === NiuNiuPhase.BETTING) {
      const mult = Math.random() < 0.3 ? 3 : (Math.random() < 0.5 ? 2 : 1);
      return { type: 'bet', player_id: playerId, data: { action: 'bet', multiplier: mult } };
    }

    return { type: 'reveal', player_id: playerId, data: { action: 'reveal' } };
  }

  // ─── 内部方法 ───

  private _handleBet(playerId: string, multiplier: number): any {
    this.stakes[playerId] = Math.max(1, Math.min(3, multiplier));
    return { valid: true, data: { stake: this.stakes[playerId] } };
  }

  private _handleReveal(playerId: string): any {
    // Check if all players have revealed
    const allReady = this.players.every(p => {
      const p2 = this.players.find(pp => pp.id === p.id);
      return p2 && p2.hand.length === 5;
    });

    this.phase = NiuNiuPhase.RESULT;
    return { valid: true, gameOver: true };
  }
}
