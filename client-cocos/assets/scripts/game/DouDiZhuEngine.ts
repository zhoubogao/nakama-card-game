// 斗地主引擎 TypeScript 实现，完全翻译自 server/game/doudizhu/engine.go
// 卡牌使用字符串表示，如 "S3" "HA" "SJ" "BJ"

export type Phase = 'waiting' | 'dealing' | 'bidding' | 'playing' | 'result';

export enum HandType {
    Invalid = 0,
    Single,
    Pair,
    Triple,
    TriplePlusOne,
    TriplePlusTwo,
    Straight,
    ConsecutivePairs,
    Airplane,
    AirplaneWithWings,
    Bomb,
    Rocket,
}

const HAND_TYPE_NAMES = [
    'invalid', 'single', 'pair', 'triple',
    'triple+1', 'triple+2', 'straight', 'consecutive_pairs',
    'airplane', 'airplane+wings', 'bomb', 'rocket',
];

export function handTypeString(t: HandType): string {
    return HAND_TYPE_NAMES[t] ?? 'invalid';
}

export interface PlayedCards {
    type: HandType;
    cards: string[];
}

export interface Action {
    type: string;
    playerId: string;
    data?: any;
}

export interface ActionResult {
    valid: boolean;
    message?: string;
    nextTurn?: string;
    gameOver: boolean;
    data?: any;
}

export class DouDiZhuEngine {
    private players: string[] = [];
    private hands: { [playerId: string]: string[] } = {};
    private deck: string[] = [];
    private bottomCards: string[] = [];
    private landlord: string = '';
    private turn: string = '';
    private lastPlay: PlayedCards | null = null;
    private lastPlayer: string = '';
    private passCount: number = 0;
    private phase: Phase = 'waiting';
    private baseScore: number = 0;
    private scores: { [playerId: string]: number } = {};
    private bids: { [playerId: string]: number } = {};
    private currentBid: number = 0;
    private bidWinner: string = '';
    private seenBids: number = 0;
    private config: any = null;

    // ---------- 公共接口 ----------

    init(players: string[], config?: any): void {
        if (players.length < 3) {
            throw new Error(`doudizhu requires 3 players, got ${players.length}`);
        }
        this.players = players.slice(0, 3);
        this.config = config;
        this.baseScore = config?.baseScore ?? 1;
        if (this.baseScore <= 0) this.baseScore = 1;
        for (const p of this.players) {
            this.scores[p] = 0;
            this.bids[p] = 0;
        }
        this.phase = 'dealing';
    }

    deal(): void {
        this.deck = this.buildDeck();
        this.shuffleDeck();
        for (let i = 0; i < 3; i++) {
            const start = i * 17;
            this.hands[this.players[i]] = this.deck.slice(start, start + 17);
        }
        this.bottomCards = this.deck.slice(51, 54);
        for (const p of this.players) {
            this.sortHand(this.hands[p]);
        }
        this.turn = this.players[Math.floor(Math.random() * 3)];
        this.phase = 'bidding';
        this.currentBid = 0;
        this.seenBids = 0;
        this.bidWinner = '';
        this.landlord = '';
    }

    handleAction(action: Action): ActionResult {
        switch (action.type) {
            case 'bid': return this.handleBid(action);
            case 'play_cards': return this.handlePlayCards(action);
            case 'pass': return this.handlePass(action);
            case 'ready': return this.handleReady(action);
            default:
                return { valid: false, message: 'unknown action type', gameOver: false };
        }
    }

    getPublicState(): any {
        const remain: { [id: string]: number } = {};
        for (const p of this.players) {
            remain[p] = this.hands[p].length;
        }
        const state: any = {
            phase: this.phase,
            turn: this.turn,
            remain,
            landlord: this.landlord,
            base_score: this.baseScore,
            bottom_cards: this.bottomCards,
            players: this.players,
        };
        if (this.lastPlay) {
            state.last_play = {
                player: this.lastPlayer,
                type: handTypeString(this.lastPlay.type),
                cards: this.lastPlay.cards,
            };
        } else {
            state.last_play = null;
        }
        return state;
    }

    getSelfState(playerId: string): any {
        return {
            hand: this.hands[playerId] ?? [],
            score: this.scores[playerId] ?? 0,
        };
    }

    aiDecide(playerId: string): Action {
        const hand = this.hands[playerId];
        if (this.phase === 'bidding') {
            const score = this.aiBidScore(hand);
            return { type: 'bid', playerId, data: { score } };
        }
        if (this.phase !== 'playing') {
            return { type: 'pass', playerId };
        }
        if (!this.lastPlay || this.lastPlayer === playerId) {
            // 新一轮，主动出牌
            const best = this.findLeadPlay(hand);
            return { type: 'play_cards', playerId, data: { cards: best } };
        }
        // 尝试压牌
        const best = this.findBestPlay(hand, this.lastPlay);
        if (best) {
            return { type: 'play_cards', playerId, data: { cards: best } };
        }
        return { type: 'pass', playerId };
    }

    // ---------- 内部动作处理 ----------

    private handleBid(action: Action): ActionResult {
        if (this.phase !== 'bidding') return { valid: false, message: 'not in bidding phase', gameOver: false };
        if (action.playerId !== this.turn) return { valid: false, message: 'not your turn to bid', gameOver: false };

        let bid = action?.data?.score ?? 0;
        if (typeof bid !== 'number' || bid < 0 || bid > 3) return { valid: false, message: 'bid must be 0-3', gameOver: false };

        this.bids[action.playerId] = bid;
        this.seenBids++;

        if (bid > this.currentBid) {
            this.currentBid = bid;
            this.bidWinner = action.playerId;
        }

        // 最后一个叫牌且没人叫，强制叫1分
        if (this.seenBids >= 3 && this.currentBid === 0) {
            this.currentBid = 1;
            this.bidWinner = action.playerId;
            this.bids[action.playerId] = 1;
        }

        if (this.seenBids >= 3) {
            return this.finishBidding();
        }

        const idx = this.playerIndex(action.playerId);
        this.turn = this.players[(idx + 1) % 3];

        return {
            valid: true,
            nextTurn: this.turn,
            gameOver: false,
            data: { bid, current_bid: this.currentBid },
        };
    }

    private handlePlayCards(action: Action): ActionResult {
        if (this.phase !== 'playing') return { valid: false, message: 'not in playing phase', gameOver: false };
        if (action.playerId !== this.turn) return { valid: false, message: 'not your turn', gameOver: false };

        const req = action?.data ?? {};
        const cards: string[] = req.cards ?? [];
        if (!Array.isArray(cards) || cards.length === 0) return { valid: false, message: 'invalid cards format', gameOver: false };

        const hand = this.hands[action.playerId];
        const { remaining, ok } = this.removeCards(hand, cards);
        if (!ok) return { valid: false, message: 'cards not in hand', gameOver: false };

        const type = this.classify(cards);
        if (type === HandType.Invalid) return { valid: false, message: 'invalid card combination', gameOver: false };

        // 必须能压过上家（如果不是新一轮）
        if (this.lastPlay && this.lastPlayer !== action.playerId) {
            if (!this.canBeat(cards, type, this.lastPlay.cards, this.lastPlay.type)) {
                return { valid: false, message: 'cannot beat the last play', gameOver: false };
            }
        }

        this.hands[action.playerId] = remaining;
        this.lastPlay = { type, cards };
        this.lastPlayer = action.playerId;
        this.passCount = 0;

        if (remaining.length === 0) {
            return this.finishGame(action.playerId);
        }

        const idx = this.playerIndex(action.playerId);
        this.turn = this.players[(idx + 1) % 3];

        return {
            valid: true,
            nextTurn: this.turn,
            gameOver: false,
            data: { played: cards, type: handTypeString(type), remain: remaining.length },
        };
    }

    private handlePass(action: Action): ActionResult {
        if (this.phase !== 'playing') return { valid: false, message: 'not in playing phase', gameOver: false };
        if (action.playerId !== this.turn) return { valid: false, message: 'not your turn', gameOver: false };
        // 新一轮必须出牌
        if (!this.lastPlay || this.lastPlayer === action.playerId) {
            return { valid: false, message: 'must play, this is a new round', gameOver: false };
        }

        this.passCount++;
        const idx = this.playerIndex(action.playerId);
        this.turn = this.players[(idx + 1) % 3];

        if (this.passCount >= 2) {
            this.lastPlay = null;
            this.lastPlayer = '';
            this.passCount = 0;
        }

        return { valid: true, nextTurn: this.turn, gameOver: false, data: { action: 'pass' } };
    }

    private handleReady(action: Action): ActionResult {
        return { valid: true, gameOver: false, data: { action: 'ready', player: action.playerId } };
    }

    // ---------- 叫牌阶段结束 ----------

    private finishBidding(): ActionResult {
        if (this.currentBid === 0) {
            return {
                valid: true,
                message: 'no one bid, redeal',
                gameOver: false,
                data: { action: 'redeal' },
            };
        }

        this.landlord = this.bidWinner;
        this.baseScore = this.currentBid;
        this.hands[this.landlord].push(...this.bottomCards);
        this.sortHand(this.hands[this.landlord]);
        this.phase = 'playing';
        this.turn = this.landlord;
        this.passCount = 0;

        return {
            valid: true,
            nextTurn: this.turn,
            gameOver: false,
            data: {
                landlord: this.landlord,
                bottom_cards: this.bottomCards,
                base_score: this.baseScore,
                phase: 'playing',
            },
        };
    }

    // ---------- 游戏结束 ----------

    private finishGame(winner: string): ActionResult {
        this.phase = 'result';
        const isLandlord = winner === this.landlord;

        for (const p of this.players) {
            if (isLandlord && p === this.landlord) {
                this.scores[p] = 2 * this.baseScore;
            } else if (isLandlord && p !== this.landlord) {
                this.scores[p] = -1 * this.baseScore;
            } else if (!isLandlord && p === this.landlord) {
                this.scores[p] = -2 * this.baseScore;
            } else {
                this.scores[p] = 1 * this.baseScore;
            }
        }

        let winners: string[];
        if (isLandlord) {
            winners = [winner];
        } else {
            winners = this.players.filter(p => p !== this.landlord);
        }

        return {
            valid: true,
            gameOver: true,
            data: {
                is_landlord_win: isLandlord,
                landlord: this.landlord,
                scores: this.scores,
                winners,
            },
        };
    }

    // --------------------------------------------------------------------
    //  卡牌工具
    // --------------------------------------------------------------------

    /** 返回卡牌的点数（3..17），3最小，2是15，SJ=16，BJ=17 */
    private cardRank(card: string): number {
        if (card === 'SJ') return 16;
        if (card === 'BJ') return 17;
        const rankStr = card.slice(1);
        const map: Record<string, number> = {
            '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
            '8': 8, '9': 9, '10': 10,
            'J': 11, 'Q': 12, 'K': 13, 'A': 14, '2': 15,
        };
        return map[rankStr] ?? -1;
    }

    private buildDeck(): string[] {
        const suits = ['S', 'H', 'D', 'C'];
        const ranks = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
        const d: string[] = [];
        for (const s of suits) {
            for (const r of ranks) {
                d.push(s + r);
            }
        }
        d.push('SJ', 'BJ');
        return d;
    }

    private shuffleDeck(): void {
        for (let i = this.deck.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]];
        }
    }

    private sortHand(hand: string[]): void {
        const suitOrder = (c: string) => {
            switch (c.charAt(0)) {
                case 'S': return 0;
                case 'H': return 1;
                case 'D': return 2;
                case 'C': return 3;
                default: return 4;
            }
        };
        hand.sort((a, b) => {
            const ra = this.cardRank(a);
            const rb = this.cardRank(b);
            if (ra !== rb) return ra - rb;
            return suitOrder(a) - suitOrder(b);
        });
    }

    private playerIndex(id: string): number {
        return this.players.indexOf(id);
    }

    private removeCards(hand: string[], toRemove: string[]): { remaining: string[]; ok: boolean } {
        const count = new Map<string, number>();
        for (const c of hand) count.set(c, (count.get(c) ?? 0) + 1);
        for (const c of toRemove) {
            const v = count.get(c) ?? 0;
            if (v === 0) return { remaining: [], ok: false };
            count.set(c, v - 1);
        }
        const remaining: string[] = [];
        for (const c of hand) {
            const v = count.get(c) ?? 0;
            if (v > 0) {
                remaining.push(c);
                count.set(c, v - 1);
            }
        }
        return { remaining, ok: true };
    }

    // --------------------------------------------------------------------
    //  牌型判断
    // --------------------------------------------------------------------

    private rankHistogram(cards: string[]): Record<number, number> {
        const h: Record<number, number> = {};
        for (const c of cards) {
            const r = this.cardRank(c);
            h[r] = (h[r] ?? 0) + 1;
        }
        return h;
    }

    private classify(cards: string[]): HandType {
        const n = cards.length;

        // 火箭
        if (n === 2) {
            const r0 = this.cardRank(cards[0]);
            const r1 = this.cardRank(cards[1]);
            if ((r0 === 16 && r1 === 17) || (r0 === 17 && r1 === 16)) return HandType.Rocket;
        }

        const h = this.rankHistogram(cards);
        const distinct = Object.keys(h).length;
        const counts = Object.values(h);
        const maxCount = Math.max(...counts);

        switch (n) {
            case 1:
                return HandType.Single;
            case 2:
                if (distinct === 1 && maxCount === 2) return HandType.Pair;
                break;
            case 3:
                if (distinct === 1 && maxCount === 3) return HandType.Triple;
                break;
            case 4:
                if (distinct === 1 && maxCount === 4) return HandType.Bomb;
                if (distinct === 2 && maxCount === 3) return HandType.TriplePlusOne;
                break;
            case 5:
                if (distinct === 2 && maxCount === 3) return HandType.TriplePlusTwo;
                if (this.isStraight(cards, 5, 5)) return HandType.Straight;
                break;
            case 6:
                if (this.isConsecutivePairs(cards, 6)) return HandType.ConsecutivePairs;
                if (this.isStraight(cards, 6, 5)) return HandType.Straight;
                break;
            default:
                if (this.isStraight(cards, n, 5)) return HandType.Straight;
                if (this.isConsecutivePairs(cards, n)) return HandType.ConsecutivePairs;
                if (this.isAirplane(cards, n)) return HandType.Airplane;
                break;
        }
        return HandType.Invalid;
    }

    private isStraight(cards: string[], n: number, minLen: number): boolean {
        if (n < minLen) return false;
        const h = this.rankHistogram(cards);
        for (const v of Object.values(h)) { if (v !== 1) return false; }
        const ranks = cards.map(c => this.cardRank(c)).sort((a, b) => a - b);
        for (let i = 1; i < ranks.length; i++) {
            if (ranks[i] !== ranks[i - 1] + 1) return false;
            // 不能含 2 或王 (>=15)
            if (ranks[i - 1] >= 15 || ranks[i] >= 15) return false;
        }
        return true;
    }

    private isConsecutivePairs(cards: string[], n: number): boolean {
        // n 至少 6 张（3 对）
        if (n % 2 !== 0 || n < 6) return false;
        const h = this.rankHistogram(cards);
        const rankVals: number[] = [];
        for (const [r, cnt] of Object.entries(h)) {
            const v = Number(r);
            if (cnt !== 2) return false;
            if (v >= 15) return false; // 不能含2或王
            rankVals.push(v);
        }
        if (rankVals.length < 3) return false;
        rankVals.sort((a, b) => a - b);
        for (let i = 1; i < rankVals.length; i++) {
            if (rankVals[i] !== rankVals[i - 1] + 1) return false;
        }
        return true;
    }

    private isAirplane(cards: string[], n: number): boolean {
        if (n % 3 !== 0 || n < 6) return false;
        const h = this.rankHistogram(cards);
        const triples: number[] = [];
        for (const [r, cnt] of Object.entries(h)) {
            const v = Number(r);
            if (cnt < 3) return false; // 不支持带翅膀
            triples.push(v);
        }
        if (triples.length < 2) return false;
        triples.sort((a, b) => a - b);
        for (let i = 1; i < triples.length; i++) {
            if (triples[i] !== triples[i - 1] + 1) return false;
            if (triples[i - 1] >= 15 || triples[i] >= 15) return false;
        }
        return true;
    }

    // --------------------------------------------------------------------
    //  比牌
    // --------------------------------------------------------------------

    private canBeat(newCards: string[], newType: HandType,
        oldCards: string[], oldType: HandType): boolean {
        if (newType === HandType.Rocket) return true;
        if (oldType === HandType.Rocket) return false;
        if (newType === HandType.Bomb && oldType !== HandType.Bomb) return true;
        if (newType === HandType.Bomb && oldType === HandType.Bomb) {
            return this.getMaxRank(newCards) > this.getMaxRank(oldCards);
        }
        if (newType !== oldType) return false;
        if (newCards.length !== oldCards.length) return false;
        return this.getMaxRank(newCards) > this.getMaxRank(oldCards);
    }

    private getMaxRank(cards: string[]): number {
        let max = 0;
        for (const c of cards) {
            const r = this.cardRank(c);
            if (r > max) max = r;
        }
        return max;
    }

    // --------------------------------------------------------------------
    //  AI 辅助
    // --------------------------------------------------------------------

    private aiBidScore(hand: string[]): number {
        let score = 0;
        const h = this.rankHistogram(hand);
        for (const [r, cnt] of Object.entries(h)) {
            const v = Number(r);
            if (cnt === 4) score += 3;
        }
        if ((h[16] ?? 0) > 0 && (h[17] ?? 0) > 0) score += 4;
        if ((h[15] ?? 0) >= 2) score += 1;
        if ((h[14] ?? 0) >= 2) score += 1;

        if (score >= 4) return 3;
        if (score >= 2) return 2;
        if (score >= 1) return 1;
        return 0;
    }

    private findLeadPlay(hand: string[]): string[] {
        if (hand.length === 1) return [hand[0]];
        // 火箭
        const h = this.rankHistogram(hand);
        if (hand.length === 2 && (h[16] ?? 0) > 0 && (h[17] ?? 0) > 0) return hand;

        // 对子
        const pairRanks = Object.keys(h).map(Number).filter(r => h[r] >= 2).sort((a, b) => a - b);
        if (pairRanks.length > 0 && hand.length > 2) {
            return this.findRankCards(hand, pairRanks[0], 2);
        }
        // 三张
        const tripleRanks = Object.keys(h).map(Number).filter(r => h[r] >= 3).sort((a, b) => a - b);
        if (tripleRanks.length > 0) {
            return this.findRankCards(hand, tripleRanks[0], 3);
        }
        // 最小单张
        const allRanks = Object.keys(h).map(Number).sort((a, b) => a - b);
        return this.findRankCards(hand, allRanks[0], 1);
    }

    private findBestPlay(hand: string[], lastPlay: PlayedCards): string[] | null {
        const h = this.rankHistogram(hand);
        const targetRank = this.cardRank(lastPlay.cards[0]);
        const lastType = lastPlay.type;

        const tryHigher = (needed: number, mustExceed: boolean): string[] | null => {
            const eligible = Object.keys(h).map(Number).filter(r => h[r] >= needed)
                .filter(r => mustExceed ? r > targetRank : r >= targetRank)
                .sort((a, b) => a - b);
            if (eligible.length > 0) {
                return this.findRankCards(hand, eligible[0], needed);
            }
            return null;
        };

        switch (lastType) {
            case HandType.Single: {
                for (const c of hand) {
                    if (this.cardRank(c) > targetRank) return [c];
                }
                return this.findBomb(hand, h);
            }
            case HandType.Pair: {
                const res = tryHigher(2, true);
                if (res) return res;
                return this.findBomb(hand, h);
            }
            case HandType.Triple:
            case HandType.TriplePlusOne:
            case HandType.TriplePlusTwo: {
                const res = tryHigher(3, true);
                if (res) return res;
                return this.findBomb(hand, h);
            }
            case HandType.Straight:
            case HandType.ConsecutivePairs:
            case HandType.Airplane: {
                return this.findBomb(hand, h);
            }
            case HandType.Bomb: {
                const res = tryHigher(4, true);
                if (res) return res;
                // 火箭压炸弹
                if ((h[16] ?? 0) > 0 && (h[17] ?? 0) > 0) return this.findJokers(hand);
                return null;
            }
            case HandType.Rocket:
                return null;
            default:
                return null;
        }
    }

    private findBomb(hand: string[], h: Record<number, number>): string[] | null {
        for (const [r, cnt] of Object.entries(h)) {
            const v = Number(r);
            if (cnt === 4 && v !== 16 && v !== 17) {
                return this.findRankCards(hand, v, 4);
            }
        }
        return null;
    }

    private findRankCards(hand: string[], rankVal: number, count: number): string[] {
        const result: string[] = [];
        for (const c of hand) {
            if (this.cardRank(c) === rankVal && result.length < count) {
                result.push(c);
            }
        }
        return result;
    }

    private findJokers(hand: string[]): string[] | null {
        const jokers: string[] = [];
        for (const c of hand) {
            if (c === 'SJ' || c === 'BJ') {
                jokers.push(c);
            }
        }
        if (jokers.length === 2) return jokers;
        return null;
    }
}
