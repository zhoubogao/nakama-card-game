// 斗地主引擎 — TypeScript
// 从 Go engine.go 翻译而来，适配 Cocos Creator 4.0

// ─── 类型定义 ───
interface Card { suit: number; rank: number; }
interface Action { type: string; player_id: string; data: any; }
interface ActionResult { valid: boolean; message?: string; nextTurn?: string; gameOver?: boolean; data?: any; }
interface GameState {
  phase: string; turn: string; players: string[]; landlord: string;
  remain: Record<string,number>; base_score: number; bottom_cards: string[];
  last_play: { player: string; type: string; cards: string[] } | null;
}
interface PlayedCards { type: number; cards: Card[]; }

// ─── 常量 ───
const SUIT = { SPADE:0, HEART:1, DIAMOND:2, CLUB:3, JOKER:4 };
const RANK = { RANK3:3,RANK4:4,RANK5:5,RANK6:6,RANK7:7,RANK8:8,RANK9:9,RANK10:10,
  RANKJ:11,RANKQ:12,RANKK:13,RANKA:14,RANK2:15,SMALL_JOKER:16,BIG_JOKER:17 };
const HandType = { INVALID:0,SINGLE:1,PAIR:2,TRIPLE:3,TRIPLE_PLUS_ONE:4,TRIPLE_PLUS_TWO:5,
  STRAIGHT:6,CONSECUTIVE_PAIRS:7,AIRPLANE:8,BOMB:10,ROCKET:11 };
const Phase = { WAITING:'waiting',DEALING:'dealing',BIDDING:'bidding',PLAYING:'playing',RESULT:'result' };

// ─── 工具函数 ───
function newCard(s:number,r:number):Card { return {suit:s,rank:r}; }
function cardString(c:Card):string {
  if(c.rank===RANK.SMALL_JOKER)return'SJ'; if(c.rank===RANK.BIG_JOKER)return'BJ';
  const suitChar=['S','H','D','C'][c.suit]||'J';
  let rs:string; const r=c.rank;
  if(r>=3&&r<=9)rs=String(r); else if(r===10)rs='10'; else if(r===11)rs='J';
  else if(r===12)rs='Q'; else if(r===13)rs='K'; else if(r===14)rs='A'; else if(r===15)rs='2'; else rs='?';
  return suitChar+rs;
}
function buildDeck():Card[]{
  const d:Card[]=[];
  for(let s=SUIT.SPADE;s<=SUIT.CLUB;s++) for(let r=RANK.RANK3;r<=RANK.RANK2;r++) d.push(newCard(s,r));
  d.push(newCard(SUIT.JOKER,RANK.SMALL_JOKER)); d.push(newCard(SUIT.JOKER,RANK.BIG_JOKER));
  return d;
}
function shuffle<T>(arr:T[]):void{for(let i=arr.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];}}
function rankHistogram(cards:Card[]):Map<number,number>{
  const h=new Map<number,number>(); for(const c of cards) h.set(c.rank,(h.get(c.rank)||0)+1); return h;
}
function getMaxRank(cards:Card[]):number{let m=0;for(const c of cards)if(c.rank>m)m=c.rank;return m;}

// ─── 牌型判断 ───
function classify(cards:Card[]):number{
  const n=cards.length; if(n===2&&cards[0].rank===RANK.SMALL_JOKER&&cards[1].rank===RANK.BIG_JOKER)return HandType.ROCKET;
  const h=rankHistogram(cards); let maxCnt=0,diffRanks=0;
  for(const c of h.values()){if(c>0)diffRanks++; if(c>maxCnt)maxCnt=c;}
  if(n===1)return HandType.SINGLE; if(n===2&&diffRanks===1&&maxCnt===2)return HandType.PAIR;
  if(n===3&&diffRanks===1&&maxCnt===3)return HandType.TRIPLE;
  if(n===4&&diffRanks===1&&maxCnt===4)return HandType.BOMB;
  if(n===4&&diffRanks===2&&maxCnt===3)return HandType.TRIPLE_PLUS_ONE;
  if(n===5&&diffRanks===2&&maxCnt===3)return HandType.TRIPLE_PLUS_TWO;
  if(n>=5&&isStraight(cards))return HandType.STRAIGHT;
  if(n>=6&&n%2===0&&isConsecutivePairs(cards))return HandType.CONSECUTIVE_PAIRS;
  if(n>=6&&n%3===0&&isAirplane(cards))return HandType.AIRPLANE;
  return HandType.INVALID;
}
function isStraight(cards:Card[]):boolean{
  const n=cards.length; if(n<5)return false;
  const h=rankHistogram(cards); for(const c of h.values()) if(c!==1)return false;
  const ranks=cards.map(c=>c.rank).sort((a,b)=>a-b);
  for(const r of ranks) if(r>=RANK.RANK2)return false;
  for(let i=1;i<n;i++) if(ranks[i]!==ranks[i-1]+1)return false;
  return true;
}
function isConsecutivePairs(cards:Card[]):boolean{
  const n=cards.length; if(n%2!==0||n<6)return false;
  const h=rankHistogram(cards); for(const c of h.values()) if(c!==2)return false;
  const ranks:number[]=[]; for(const[r,c]of h){if(r>=RANK.RANK2)return false; ranks.push(r);}
  ranks.sort((a,b)=>a-b);
  for(let i=1;i<ranks.length;i++) if(ranks[i]!==ranks[i-1]+1)return false;
  return ranks.length>=3;
}
function isAirplane(cards:Card[]):boolean{
  const n=cards.length; if(n%3!==0||n<6)return false;
  const h=rankHistogram(cards); const ranks:number[]=[];
  for(const[r,c]of h){ if(c===3)ranks.push(r); else if(c>0)return false; }
  if(ranks.length<2)return false; ranks.sort((a,b)=>a-b);
  for(const r of ranks) if(r>=RANK.RANK2)return false;
  for(let i=1;i<ranks.length;i++) if(ranks[i]!==ranks[i-1]+1)return false;
  return true;
}

// ─── 比较 ───
function canBeat(newCards:Card[],newType:number,oldCards:Card[],oldType:number):boolean{
  if(newType===HandType.ROCKET)return true; if(oldType===HandType.ROCKET)return false;
  if(newType===HandType.BOMB&&oldType!==HandType.BOMB)return true;
  if(newType===HandType.BOMB&&oldType===HandType.BOMB)return getMaxRank(newCards)>getMaxRank(oldCards);
  if(newType!==oldType||newCards.length!==oldCards.length)return false;
  return getMaxRank(newCards)>getMaxRank(oldCards);
}
function findRankCards(hand:Card[],rank:number,count:number):Card[]{
  const r:Card[]=[]; for(const c of hand) if(c.rank===rank&&r.length<count) r.push(c); return r;
}

// ─── AI ───
function aiBidScore(hand:Card[]):number{
  let s=0; const h=rankHistogram(hand);
  for(const c of h.values()) if(c===4) s+=3;
  if((h.get(RANK.SMALL_JOKER)||0)>0&&(h.get(RANK.BIG_JOKER)||0)>0)s+=4;
  if((h.get(RANK.RANK2)||0)>=2)s+=1; if((h.get(RANK.RANKA)||0)>=2)s+=1;
  return s>=4?3:s>=2?2:s>=1?1:0;
}
function findLeadPlay(hand:Card[]):Card[]{
  const n=hand.length,h=rankHistogram(hand); if(n===1)return[hand[0]];
  if(n===2&&(h.get(RANK.SMALL_JOKER)||0)>0&&(h.get(RANK.BIG_JOKER)||0)>0)return hand.slice();
  for(const[r,c]of h) if(c>=2&&n>2) return findRankCards(hand,r,2);
  for(const[r,c]of h) if(c>=3) return findRankCards(hand,r,3);
  return [hand[0]];
}
function findBomb(h:Map<number,number>):Card[]{for(const[r,c]of h)if(c===4&&r!==RANK.SMALL_JOKER&&r!==RANK.BIG_JOKER)return findRankCards([],r,4);return [];}

function findBestPlay(hand:Card[],lastPlay:PlayedCards):Card[]{
  const h=rankHistogram(hand);
  switch(lastPlay.type){
    case HandType.SINGLE: for(const c of hand) if(c.rank>lastPlay.cards[0].rank) return[c]; return findBomb(h);
    case HandType.PAIR: for(const[r,c]of h) if(c>=2&&r>lastPlay.cards[0].rank) return findRankCards(hand,r,2); return findBomb(h);
    case HandType.TRIPLE: case HandType.TRIPLE_PLUS_ONE: case HandType.TRIPLE_PLUS_TWO:
      for(const[r,c]of h) if(c>=3&&r>lastPlay.cards[0].rank) return findRankCards(hand,r,3); return findBomb(h);
    case HandType.BOMB: for(const[r,c]of h) if(c===4&&r>lastPlay.cards[0].rank) return findRankCards(hand,r,4);
      if((h.get(RANK.SMALL_JOKER)||0)>0&&(h.get(RANK.BIG_JOKER)||0)>0) return hand.filter(c=>c.rank===RANK.SMALL_JOKER||c.rank===RANK.BIG_JOKER); return [];
    case HandType.ROCKET: return [];
    default: return findBomb(h);
  }
}
function handTypeString(t:number):string{
  const n=['invalid','single','pair','triple','triple+1','triple+2','straight','consecutive_pairs','airplane','airplane+wings','bomb','rocket'];
  return n[t]||'unknown';
}

// ─── 引擎类 ───
export class DouDiZhuEngine {
  players: string[] = [];
  hands: Record<string,Card[]> = {};
  deck: Card[] = [];
  bottomCards: Card[] = [];
  landlord: string = '';
  turn: string = '';
  lastPlay: PlayedCards|null = null;
  lastPlayer: string = '';
  passCount: number = 0;
  phase: string = Phase.WAITING;
  baseScore: number = 1;
  scores: Record<string,number> = {};
  bids: Record<string,number> = {};
  currentBid: number = 0;
  bidWinner: string = '';
  seenBids: number = 0;

  init(players: string[], config: any = {}): void {
    this.players = players.slice(0,3);
    this.baseScore = config.baseScore || 1;
    this.phase = Phase.DEALING;
    this.scores = {}; this.bids = {};
    for(const p of this.players) { this.scores[p]=0; this.bids[p]=0; }
  }

  deal(): void {
    this.deck = buildDeck(); shuffle(this.deck);
    this.hands = {};
    for(const p of this.players) this.hands[p] = [];
    for(let i=0;i<17;i++){
      this.hands[this.players[0]].push(this.deck[i]);
      this.hands[this.players[1]].push(this.deck[17+i]);
      this.hands[this.players[2]].push(this.deck[34+i]);
    }
    this.bottomCards = this.deck.slice(51,54);
    for(const p of this.players) this.hands[p].sort((a,b)=>a.rank!==b.rank?a.rank-b.rank:a.suit-b.suit);
    this.turn = this.players[Math.floor(Math.random()*3)];
    this.phase = Phase.BIDDING; this.currentBid = 0; this.seenBids = 0;
    this.bidWinner = ''; this.lastPlay = null; this.lastPlayer = ''; this.passCount = 0;
    this.scores = {}; this.bids = {};
    for(const p of this.players) { this.scores[p]=0; this.bids[p]=0; }
  }

  handleAction(action: Action): ActionResult {
    switch(action.type){
      case 'bid': return this._handleBid(action);
      case 'play_cards': return this._handlePlayCards(action);
      case 'pass': return this._handlePass(action);
      case 'ready': return {valid:true};
      default: return {valid:false,message:'unknown action'};
    }
  }

  getState(): any {
    const remain: Record<string,number> = {};
    for(const p of this.players) remain[p] = (this.hands[p]||[]).length;
    const s: any = { phase:this.phase, turn:this.turn, remain, landlord:this.landlord, base_score:this.baseScore,
      bottom_cards: this.bottomCards.map(cardString), last_play: null, players: this.players.slice() };
    if(this.lastPlay) s.last_play = { player:this.lastPlayer, type:handTypeString(this.lastPlay.type), cards:this.lastPlay.cards.map(cardString) };
    return s;
  }

  getSelfState(pid: string): any {
    const hand = this.hands[pid] || [];
    return { hand: hand.map(cardString), score: this.scores[pid] || 0 };
  }

  aiDecide(pid: string): Action {
    const hand = this.hands[pid] || [];
    if(this.phase === Phase.BIDDING){
      const score = aiBidScore(hand);
      return {type:'bid', player_id:pid, data:{score}};
    }
    if(!this.lastPlay || this.lastPlayer === pid){
      const best = findLeadPlay(hand);
      return {type:'play_cards', player_id:pid, data:{cards:best.map(cardString)}};
    }
    const best = findBestPlay(hand, this.lastPlay);
    if(best.length>0) return {type:'play_cards', player_id:pid, data:{cards:best.map(cardString)}};
    return {type:'pass', player_id:pid};
  }

  // ─── 内部 ───
  _handleBid(a: Action): ActionResult {
    if(this.phase!==Phase.BIDDING) return {valid:false,message:'not bidding'};
    if(a.player_id!==this.turn) return {valid:false,message:'not your turn'};
    let score = a.data?.score || 0;
    if(score<0||score>3) return {valid:false,message:'bid 0-3'};
    this.bids[a.player_id]=score; this.seenBids++;
    if(score>this.currentBid){ this.currentBid=score; this.bidWinner=a.player_id; }
    if(this.seenBids>=3&&this.currentBid===0){ this.currentBid=1; this.bidWinner=a.player_id; this.bids[a.player_id]=1; }
    if(this.seenBids>=3) return this._finishBidding();
    const idx=this.players.indexOf(a.player_id); this.turn=this.players[(idx+1)%3];
    return {valid:true,nextTurn:this.turn,data:{bid:score,current_bid:this.currentBid}};
  }

  _finishBidding(): ActionResult {
    if(this.currentBid===0){ this.deal(); return {valid:true,message:'redeal'}; }
    this.landlord=this.bidWinner; this.baseScore=this.currentBid;
    this.hands[this.landlord].push(...this.bottomCards);
    this.hands[this.landlord].sort((a,b)=>a.rank!==b.rank?a.rank-b.rank:a.suit-b.suit);
    this.phase=Phase.PLAYING; this.turn=this.landlord; this.passCount=0;
    return {valid:true,nextTurn:this.turn,data:{landlord:this.landlord,bottom_cards:this.bottomCards.map(cardString),base_score:this.baseScore}};
  }

  _handlePlayCards(a: Action): ActionResult {
    if(this.phase!==Phase.PLAYING) return {valid:false,message:'not playing'};
    if(a.player_id!==this.turn) return {valid:false,message:'not your turn'};
    const cardStrs: string[] = a.data?.cards || [];
    if(!cardStrs.length) return {valid:false,message:'no cards'};
    const hand=this.hands[a.player_id];
    const played: Card[] = [];
    const tmpHand=[...hand];
    for(const s of cardStrs){
      const idx=tmpHand.findIndex(c=>cardString(c)===s);
      if(idx<0) return {valid:false,message:`card not in hand: ${s}`};
      played.push(tmpHand[idx]); tmpHand.splice(idx,1);
    }
    const ht=classify(played);
    if(ht===HandType.INVALID) return {valid:false,message:'invalid combination'};
    if(this.lastPlay&&this.lastPlayer!==a.player_id){
      if(!canBeat(played,ht,this.lastPlay.cards,this.lastPlay.type)) return {valid:false,message:'cannot beat'};
    }
    this.hands[a.player_id]=tmpHand; this.lastPlay={type:ht,cards:played}; this.lastPlayer=a.player_id; this.passCount=0;
    if(tmpHand.length===0) return this._finishGame(a.player_id);
    const idx2=this.players.indexOf(a.player_id); this.turn=this.players[(idx2+1)%3];
    return {valid:true,nextTurn:this.turn,data:{played:played.map(cardString),type:handTypeString(ht),remain:tmpHand.length}};
  }

  _handlePass(a: Action): ActionResult {
    if(this.phase!==Phase.PLAYING) return {valid:false,message:'not playing'};
    if(a.player_id!==this.turn) return {valid:false,message:'not your turn'};
    if(!this.lastPlay||this.lastPlayer===a.player_id) return {valid:false,message:'must play on new round'};
    this.passCount++; const idx=this.players.indexOf(a.player_id); this.turn=this.players[(idx+1)%3];
    if(this.passCount>=2){ this.lastPlay=null; this.lastPlayer=''; this.passCount=0; }
    return {valid:true,nextTurn:this.turn};
  }

  _finishGame(winner: string): ActionResult {
    this.phase=Phase.RESULT;
    const isLandlord=winner===this.landlord;
    for(const p of this.players){
      if(isLandlord) this.scores[p]=p===this.landlord?2*this.baseScore:-this.baseScore;
      else this.scores[p]=p!==this.landlord?this.baseScore:-2*this.baseScore;
    }
    return {valid:true,gameOver:true,data:{winner,landlord:this.landlord,is_landlord_win:isLandlord,scores:this.scores}};
  }
}
