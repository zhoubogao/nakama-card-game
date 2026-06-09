// MatchScene — 赌场牌桌

import { _decorator, Component, Node, Label, Camera, director } from 'cc';
import nakamaClient, { OP_CODES } from '../net/NakamaClient';
import { C, S, mkPanel, mkLabel, mkBtn } from '../core/Theme';
const { ccclass } = _decorator;

const GNAME: Record<string,string>={doudizhu:'🃏 斗地主',texas:'♠️ 德州扑克',zhaijinhua:'🎭 扎金花',niuniu:'🐮 牛牛',paodekuai:'🏃 跑得快',guandan:'🎴 掼蛋'};
const CHAT = ['👍','😄','🔥','💣','🎉','😭','🤔','👏','💪','🎯'];

@ccclass('MatchScene')
export class MatchScene extends Component {
  private L=0; private myId=''; private gameType='doudizhu';
  private myHand:string[]=[]; private sel:number[]=[]; private myTurn=false;
  private canvas:Node|null=null;
  private hdr:Node|null=null; private pArea:Node|null=null;
  private ctr:Node|null=null; private hArea:Node|null=null;
  private act:Node|null=null; private phaseLbl:Label|null=null;

  async start(): Promise<void> {
    const cam=this.node.getComponentInChildren(Camera);
    if(cam)cam.backgroundColor=C.BG;
    this.canvas=this.node.getChildByName('Canvas'); if(!this.canvas)return;
    this.L=this.canvas.layer; this.myId=nakamaClient.getSession()?.user_id||'me';
    this.gameType=localStorage.getItem('current_game_type')||'doudizhu';
    this.buildTable();
    nakamaClient.onMatchData((d:any)=>this.onMsg(d));
    await this.joinMatch();
  }

  // ═══ 桌面布局 ═══
  private buildTable(): void {
    const c=this.canvas!; const L=this.L;
    // 桌面毛毡背景
    mkPanel(c,'Felt',0,-10,910,520,C.PANEL,L);
    // 顶栏
    this.hdr=mkPanel(c,'Hdr',0,290,920,40,C.PANEL,L);
    mkLabel(this.hdr,GNAME[this.gameType]||'',16,-380,0,200,32,C.GOLD,L);
    this.phaseLbl=mkLabel(this.hdr,'匹配中...',13,0,0,120,26,C.GRAY,L);
    mkBtn(this.hdr,'← 离开',380,0,70,30,C.RED,C.WHITE,()=>director.loadScene('LobbyScene'),L);
    // 对家区域（上方）
    this.pArea=mkPanel(c,'Players',0,200,880,60,C.TRANSPARENT,L);
    c.addChild(this.pArea);
    // 中心牌区
    this.ctr=mkPanel(c,'Center',0,0,880,190,C.TRANSPARENT,L);
    c.addChild(this.ctr);
    // 手牌区（底部）
    this.hArea=mkPanel(c,'Hand',0,-210,920,96,C.TRANSPARENT,L);
    c.addChild(this.hArea);
    // 操作区
    this.act=mkPanel(c,'Actions',0,-290,920,50,C.TRANSPARENT,L);
    c.addChild(this.act);
    // 聊天条
    const chat=mkPanel(c,'ChatBar',0,-260,900,32,C.TRANSPARENT,L);
    chat.active=false;
    CHAT.forEach((e,i)=>mkBtn(chat,e,-200+i*44,0,38,28,C.TRANSPARENT,C.WHITE,()=>nakamaClient.sendMatchState(OP_CODES.CHAT,{msg:e}),L));
    mkBtn(this.hdr,'💬',280,0,40,28,C.TRANSPARENT,C.WHITE,()=>chat.active=!chat.active,L);
  }

  // ═══ 联网 ═══
  private async joinMatch(): Promise<void> {
    const mid=localStorage.getItem('pending_match_id');
    if(mid){localStorage.removeItem('pending_match_id');try{await nakamaClient.joinMatch(mid);}catch{}}
    else try{await nakamaClient.createMatchViaRpc(this.gameType);}catch{}
  }

  // ═══ 消息 ═══
  private onMsg(d:any):void{
    let m=d.data; if(m instanceof Uint8Array)m=JSON.parse(new TextDecoder().decode(m)); else if(typeof m==='string')m=JSON.parse(m);
    if(m.chat){this.showChat(m.player,m.msg);return;}
    if(m.phase==='waiting'){if(this.phaseLbl)this.phaseLbl.string=m.message||'等待...';return;}
    if(m.self?.hand&&(!m.player||m.player===this.myId)){this.myHand=m.self.hand;this.renderHand();}
    const s=m.state; if(!s)return;
    this.myTurn=s.turn===this.myId; this.gameType=s.game||m.game||this.gameType;
    if(this.phaseLbl)this.phaseLbl.string=s.phase||'';
    this.renderOpponents(s); this.renderCenter(s); this.renderActions(s);
    if(m.result)this.showResult(m.result);
  }

  // ═══ 对家渲染 ═══
  private renderOpponents(s:any):void{
    this.pArea?.removeAllChildren();
    if(!s?.players)return;
    s.players.filter((p:string)=>p!==this.myId).forEach((pid:string,i:number,arr:string[])=>{
      const r=s.remain?.[pid]??'?'; const turn=pid===s.turn;
      const ld=s.landlord===pid?'👑':''; const nm=(pid.startsWith('bot_')?pid.slice(4,10):pid.slice(0,6));
      const color=turn?C.GOLD:C.WHITE;
      const x=-300+(600/(arr.length+1))*(i+1);
      mkLabel(this.pArea!,`${nm}${ld}`,14,x,15,120,22,color,this.L);
      mkLabel(this.pArea!,`🃏×${r}`,12,x,-12,60,20,turn?C.GOLD:C.GRAY,this.L);
    });
  }

  // ═══ 手牌渲染 ═══
  private renderHand():void{
    this.hArea?.removeAllChildren();
    if(!this.myHand.length)return;
    const gw=48,tw=this.myHand.length*gw*0.38;
    this.myHand.forEach((c,i)=>{
      const card=mkPanel(this.hArea!,'',-tw/2+i*gw*0.38,this.sel.includes(i)?16:0,44,64,C.CARD_WHITE,this.L);
      const isRed=c[0]==='H'||c[0]==='D'; const isJoker=c==='SJ'||c==='BJ';
      const d=isJoker?(c==='SJ'?'🃏':'👑'):`${c.slice(1)}${({'S':'♠','H':'♥','D':'♦','C':'♣'})[c[0]]||c[0]}`;
      mkLabel(card,d,14,0,0,40,60,isJoker?C.ORANGE:isRed?C.CARD_RED:C.CARD_BLACK,this.L);
      card.on(Node.EventType.TOUCH_END,()=>{
        const idx=this.sel.indexOf(i);
        if(idx>=0)this.sel.splice(idx,1);else this.sel.push(i);
        this.renderHand();
      });
    });
  }

  // ═══ 中心区 ═══
  private renderCenter(s:any):void{
    this.ctr?.removeAllChildren();
    const L=this.L;
    if(s.bottom_cards?.length) mkLabel(this.ctr!,`底牌: ${s.bottom_cards.join(' ')}`,15,0,70,500,24,C.GOLD,L);
    if(s.lastPlay){
      const lp=s.lastPlay;
      mkLabel(this.ctr!,`${(lp.player||'').slice(0,6)} 出了`,13,0,45,200,20,C.GRAY,L);
      lp.cards?.forEach((c:string,i:number)=>{
        const isRed=c[0]==='H'||c[0]==='D';
        mkLabel(this.ctr!,c,14,-80+i*36,20,34,48,isRed?C.CARD_RED:C.CARD_BLACK,L);
      });
      mkLabel(this.ctr!,`[${lp.type}]`,12,0,-10,200,18,C.DIM,L);
    }
    if(s.community?.length){
      mkLabel(this.ctr!,'公共牌:',13,-200,10,60,20,C.GRAY,L);
      s.community.forEach((c:string,i:number)=>mkLabel(this.ctr!,c,16,-120+i*48,10,44,58,C.CARD_BLACK,L));
    }
    if(s.pot!==undefined) mkLabel(this.ctr!,`💰 底池 ${s.pot}`,18,0,-40,200,28,C.GOLD,L);
    if(s.phase) mkLabel(this.ctr!,`阶段: ${s.phase}`,13,0,-70,200,20,C.DIM,L);
  }

  // ═══ 操作按钮 ═══
  private renderActions(s:any):void{
    this.act?.removeAllChildren();
    if(!this.myTurn||!s)return;
    const p=s.phase; const L=this.L;
    const B=(t:string,x:number,bg:Color,fg:Color,cb:()=>void)=>mkBtn(this.act!,t,x,0,74,40,bg,fg,cb,L);

    switch(this.gameType){
      case 'doudizhu':
        if(p==='bidding'){[0,1,2,3].forEach((sc,i)=>B(sc===0?'不叫':`${sc}分`,-120+i*80,C.PANEL_LIT,C.WHITE,()=>this.send('bid',{score:sc})))}
        else if(p==='playing'){B('出牌',-50,C.GOLD_DIM,C.WHITE,()=>this.onPlay());if(s.lastPlay&&s.lastPlay.player!==this.myId)B('不出',50,C.GRAY,C.WHITE,()=>this.send('pass',{}));}
        break;
      case 'texas':
        B('弃牌',-140,C.RED,C.WHITE,()=>this.send('fold',{}));B('跟注',-50,C.PANEL_LIT,C.WHITE,()=>this.send('call',{}));
        B('加注',40,C.GREEN,C.WHITE,()=>this.send('raise',{}));B('全下',130,C.ORANGE,C.WHITE,()=>this.send('all_in',{}));
        break;
      case 'zhaijinhua':
        B('看牌',-160,C.PANEL_LIT,C.WHITE,()=>this.send('look',{}));B('跟注',-70,C.PANEL_LIT,C.WHITE,()=>this.send('call',{}));
        B('加注',20,C.GREEN,C.WHITE,()=>this.send('raise',{}));B('弃牌',110,C.RED,C.WHITE,()=>this.send('fold',{}));
        B('比牌',200,C.GOLD_DIM,C.WHITE,()=>this.send('compare',{}));
        break;
      case 'niuniu':
        if(p==='betting'){[1,2,3].forEach(m=>B(`${m}倍`,(m-2)*90,C.PANEL_LIT,C.WHITE,()=>this.send('bet',{multiplier:m})))}
        break;
      default:
        B('出牌',-50,C.GOLD_DIM,C.WHITE,()=>this.onPlay());if(s.lastPlay&&s.lastPlay.player!==this.myId)B('不出',50,C.GRAY,C.WHITE,()=>this.send('pass',{}));
    }
  }

  // ═══ 操作 ═══
  private onPlay():void{if(!this.myTurn||!this.sel.length)return;this.send('play_cards',{cards:this.sel.sort((a,b)=>a-b).map(i=>this.myHand[i])});this.sel=[];}
  private send(a:string,d:any):void{
    const m:Record<string,number>={bid:OP_CODES.BID,play_cards:OP_CODES.PLAY,pass:OP_CODES.PASS,fold:OP_CODES.FOLD,call:OP_CODES.BET,raise:OP_CODES.BET,all_in:OP_CODES.BET,compare:OP_CODES.COMPARE,look:OP_CODES.BET,bet:OP_CODES.BET};
    nakamaClient.sendMatchState(m[a]||OP_CODES.PLAY,d);
  }
  private showChat(p:string,m:string):void{
    const nm=p===this.myId?'你':p.slice(0,6);
    const b=mkPanel(this.ctr!,'',0,this.ctr!.children.length*22-40,160,20,C.TRANSPARENT,this.L);
    mkLabel(b,`${nm}: ${m}`,13,0,0,150,18,C.GOLD,this.L);
    this.scheduleOnce(()=>{if(b.isValid)b.removeFromParent();},3);
  }
  private showResult(r:any):void{
    const win=r.winners?.includes(this.myId); const sc=r.scores?.[this.myId]||0;
    const ov=mkPanel(this.canvas!,'',0,0,360,170,C.PANEL,this.L);
    mkLabel(ov,win?'🎉 你赢了!':'😞 你输了',32,0,45,300,44,win?C.GOLD:C.GRAY,this.L);
    mkLabel(ov,`得分: ${sc>0?'+':''}${sc}`,18,0,-5,200,28,C.WHITE,this.L);
    if(r.details?.winningHand)mkLabel(ov,`牌型: ${r.details.winningHand}`,14,0,-35,200,22,C.GOLD,this.L);
    mkBtn(ov,'返回大厅',0,-80,120,40,C.GOLD_DIM,C.WHITE,()=>director.loadScene('LobbyScene'),this.L);
    this.canvas!.addChild(ov);
  }
}
