// LobbyScene — 赌场大厅

import { _decorator, Component, Node, Camera, director } from 'cc';
import nakamaClient from '../net/NakamaClient';
import statsManager from '../systems/StatsManager';
import { C, S, mkPanel, mkLabel, mkBtn } from '../core/Theme';
const { ccclass } = _decorator;

const GAMES = [
  { id:'doudizhu',name:'斗地主',icon:'🃏',p:'3人',desc:'经典三人对战' },
  { id:'texas',name:'德州扑克',icon:'♠️',p:'2-9人',desc:'世界最流行' },
  { id:'zhaijinhua',name:'扎金花',icon:'🎭',p:'2-6人',desc:'比胆量拼运气' },
  { id:'niuniu',name:'牛牛',icon:'🐮',p:'2-6人',desc:'简单刺激' },
  { id:'paodekuai',name:'跑得快',icon:'🏃',p:'3-4人',desc:'谁先出完谁赢' },
  { id:'guandan',name:'掼蛋',icon:'🎴',p:'4人',desc:'两副牌2v2' },
];

@ccclass('LobbyScene')
export class LobbyScene extends Component {
  private L = 0; private canvas: Node | null = null;
  private goldLbl: any = null; private vipLbl: any = null;
  private content: Node | null = null;

  async start(): Promise<void> {
    const cam = this.node.getComponentInChildren(Camera);
    if (cam) cam.backgroundColor = C.BG;
    this.canvas = this.node.getChildByName('Canvas');
    if (!this.canvas) return;
    this.L = this.canvas.layer;

    this.buildHeader();
    this.content = mkPanel(this.canvas, 'Content', 0, -55, 900, 480, C.PANEL, this.L);
    this.showGames();
    try { await statsManager.refreshProfile(); this.updateHeader(); } catch {}
  }

  // ═══ 顶栏 ═══
  private buildHeader(): void {
    const h = mkPanel(this.canvas!, 'Header', 0, 285, 920, 56, C.PANEL, this.L);
    mkLabel(h, '🃏 棋牌大厅', 24, -380, 0, 220, 40, C.GOLD, this.L);

    this.goldLbl = mkLabel(h, '💰 ---', 15, 80, 0, 110, 30, C.GOLD, this.L);
    this.vipLbl = mkLabel(h, '💠 ---', 15, 190, 0, 80, 30, C.GRAY, this.L);
    mkBtn(h, '签到', 330, 0, 64, 34, C.GOLD_DIM, C.WHITE, () => this.claimDaily(), this.L);

    // Tab 栏
    const tabs = mkPanel(this.canvas!, 'Tabs', 0, 250, 920, 32, new (C.PANEL as any)(13,55,34,200), this.L);
    const tabData = ['🎮 游戏大厅','🏆 排行榜','🏅 成就馆'];
    tabData.forEach((t,i)=>mkBtn(tabs,t,-250+i*250,0,200,28,C.TRANSPARENT,i===0?C.GOLD:C.GRAY,()=>{i===0?this.showGames():i===1?this.showLb():this.showAch();},this.L));
  }

  private updateHeader(): void {
    const p = statsManager.getProfile();
    const vip = statsManager.getVIPInfo();
    if (this.goldLbl) this.goldLbl.string = `💰 ${p.gold.toLocaleString()}`;
    if (this.vipLbl) this.vipLbl.string = `💠 ${vip.name}`;
  }

  // ═══ 游戏大厅 ═══
  private showGames(): void {
    this.content?.removeAllChildren();
    mkLabel(this.content!,'选择游戏',22,0,200,300,32,C.GOLD,this.L);
    GAMES.forEach((g,i)=>{
      const col = i%3; const row = Math.floor(i/3);
      const card = mkPanel(this.content!,`g_${g.id}`,-240+col*240,120-row*140,210,120,C.PANEL_LIT,this.L);
      mkLabel(card,g.icon,36,-70,30,50,44,C.GOLD,this.L);
      mkLabel(card,g.name,18,20,25,100,24,C.WHITE,this.L);
      mkLabel(card,`${g.p} | ${g.desc}`,11,20,-15,140,20,C.DIM,this.L);
      mkBtn(card,'进入',0,-56,100,34,C.GOLD_DIM,C.WHITE,()=>this.startGame(g.id),this.L);
    });
  }

  // ═══ 排行榜 ═══
  private async showLb(): Promise<void> {
    this.content?.removeAllChildren();
    mkLabel(this.content!,'💰 财富排行榜',22,0,210,300,32,C.GOLD,this.L);
    try {
      const e=await statsManager.getLeaderboard('gold',15);
      if(!e.length){mkLabel(this.content!,'暂无数据',14,0,0,200,24,C.DIM,this.L);return}
      const medals=['🥇','🥈','🥉'];
      e.forEach((r,i)=>{
        const m=i<3?medals[i]:`${i+1}.`;
        const me=r.user_id===statsManager.getProfile().user_id;
        const c=me?C.GOLD:undefined;
        mkLabel(this.content!,`${m} ${r.username.slice(0,8)}  ${r.score.toLocaleString()}`,15,0,160-i*30,400,26,c,this.L);
      });
    } catch { mkLabel(this.content!,'加载失败',14,0,0,200,24,C.RED,this.L); }
  }

  // ═══ 成就 ═══
  private async showAch(): Promise<void> {
    this.content?.removeAllChildren();
    mkLabel(this.content!,'🏅 成就馆',22,0,210,200,32,C.GOLD,this.L);
    try {
      const list=await statsManager.getAchievements();
      const n=list.filter((a:any)=>a.unlocked).length;
      mkLabel(this.content!,`已解锁 ${n}/${list.length}`,14,0,180,200,22,C.GRAY,this.L);
      let y=145;
      for(const a of list){if(y<-180)break;
        mkLabel(this.content!,`${a.unlocked?a.icon:'🔒'} ${a.name}`,14,0,y,500,26,a.unlocked?C.WHITE:C.DIM,this.L);
        y-=28;
      }
    } catch { mkLabel(this.content!,'加载失败',14,0,0,200,24,C.RED,this.L); }
  }

  // ═══ 操作 ═══
  private async startGame(gt: string): Promise<void> {
    localStorage.setItem('current_game_type',gt);
    const mid=await nakamaClient.createMatchViaRpc(gt);
    if(mid) localStorage.setItem('pending_match_id',mid);
    director.loadScene('MatchScene');
  }

  private async claimDaily(): Promise<void> {
    try {
      const r=await statsManager.claimDaily();
      this.updateHeader();
      const pop=mkPanel(this.canvas!,'pop',0,0,300,140,C.PANEL_LIT,this.L);
      mkLabel(pop,`🎁 +${r.gold_earned} 金币`,24,0,30,260,36,C.GOLD,this.L);
      mkLabel(pop,`连续签到 ${r.daily_streak} 天`,14,0,-10,200,24,C.GRAY,this.L);
      mkBtn(pop,'确定',0,-50,80,34,C.GOLD_DIM,C.WHITE,()=>pop.removeFromParent(),this.L);
    } catch {}
  }
}
