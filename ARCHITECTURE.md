# 棋牌大厅 — Nakama Go + Cocos Creator 4.0

## 前置要求

运行服务端测试需要安装 Go：
- **macOS**：`brew install go`
- **Linux**：下载官方安装包 https://go.dev/dl/ 或使用包管理器
- **Windows**：下载安装包或通过 WSL 配置环境

确认安装：`go version` 应正常输出版本号。

## 技术栈

| 层 | 技术 | 语言 |
|---|------|------|
| 服务端 | Nakama v3 + Go Runtime | Go |
| 客户端 | Cocos Creator 4.0 LTS (唯一前端，输出 H5) | TypeScript |
| 通信 | Nakama WebSocket (realtime match) | JSON |
| 数据库 | CockroachDB (Nakama 内置) | — |
| AI | deepseek-v4-pro (Aider) | — |

## 目录结构

```
nakama-card-game/
├── server/                         # Nakama Go Runtime
│   ├── main.go                     # InitModule 入口
│   ├── go.mod
│   ├── game/
│   │   ├── common.go               # Card, Action, GameState, Game 接口
│   │   ├── doudizhu/               # 斗地主引擎
│   │   │   ├── engine.go
│   │   │   └── engine_test.go
│   │   ├── texas/                  # 德州扑克引擎
│   │   │   ├── engine.go
│   │   │   └── engine_test.go
│   │   ├── zhaijinhua/             # 扎金花引擎
│   │   │   ├── engine.go
│   │   │   └── engine_test.go
│   │   ├── niuniu/                 # 牛牛引擎
│   │   │   ├── engine.go
│   │   │   └── engine_test.go
│   │   ├── paodekuai/              # 跑得快引擎
│   │   │   ├── engine.go
│   │   │   └── engine_test.go
│   │   └── guandan/                # 掼蛋引擎
│   │       ├── engine.go
│   │       └── engine_test.go
│   └── platform/
│       └── match.go                # MatchHandler + RPC
├── client-cocos/                   # Cocos Creator 4.0 项目 (唯一客户端)
│   ├── assets/
│   │   ├── scenes/
│   │   │   ├── LoginScene.scene
│   │   │   ├── LobbyScene.scene
│   │   │   └── MatchScene.scene
│   │   ├── scripts/
│   │   │   ├── net/
│   │   │   │   └── NakamaClient.ts      # Nakama SDK 封装
│   │   │   ├── game/
│   │   │   │   ├── DouDiZhuEngine.ts    # 斗地主引擎
│   │   │   │   ├── TexasEngine.ts       # 德州扑克引擎
│   │   │   │   ├── ZhaJinHuaEngine.ts   # 扎金花引擎
│   │   │   │   ├── NiuNiuEngine.ts      # 牛牛引擎
│   │   │   │   ├── PaoDeKuaiEngine.ts   # 跑得快引擎
│   │   │   │   └── GuanDanEngine.ts     # 掼蛋引擎
│   │   │   ├── core/
│   │   │   │   └── Card.ts              # 卡牌组件
│   │   │   └── scenes/
│   │   │       ├── LoginScene.ts
│   │   │       ├── LobbyScene.ts
│   │   │       └── MatchScene.ts        # 通用牌桌（支持全部游戏）
│   │   └── resources/
│   ├── settings/
│   └── package.json
├── docker-compose.yml
└── nakama-data/
```

## 游戏引擎架构

### 统一 Game 接口 (TypeScript)

每个游戏引擎实现统一接口：

```typescript
interface IGameEngine {
  readonly gameType: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  
  init(players: string[], config?: GameConfig): void;
  deal(): void;
  handleAction(action: Action): ActionResult;
  getState(playerId?: string): GameState;
  getSelfState(playerId: string): any;
  isGameOver(): boolean;
  getResult(): GameResult;
  aiDecide(playerId: string): Action;
}
```

### 场景流
```
LoginScene ──→ LobbyScene ──→ MatchScene
  (登录)        (大厅/选游戏)    (通用牌桌)
```

### 组件树 (MatchScene.ts)
```
Canvas
├── Background (Sprite)
├── PlayerInfo ×N              // N个座位信息（根据游戏类型动态调整）
├── CommunityArea (Node)       // 公共牌区（德州/扎金花等）
├── BottomCards (Node)         // 底牌区（斗地主）
├── LastPlayArea (Node)        // 出牌区
├── HandCards (Layout)         // 手牌区
│   └── Card (Prefab) ×N      // 卡牌预制体
└── ActionButtons (Node)       // 按钮区
    ├── PlayBtn (Button)
    ├── PassBtn (Button)
    ├── BidBtns (Button) ×4    // 叫分 0/1/2/3
    ├── BetBtns (Button)       // 下注
    ├── FoldBtn (Button)       // 弃牌
    └── CompareBtn (Button)    // 比牌
```

### NakamaClient — 基于 @heroiclabs/nakama-js
```typescript
import { Client, Session, Socket } from '@heroiclabs/nakama-js';

class NakamaClient {
  // API: authenticateDevice, connectSocket,
  //      createMatch, joinMatch, sendMatchState,
  //      onmatchdata 回调
}
```

## 通信协议

### OpCode
```
BID=2  PLAY=3  PASS=4  BET=5  FOLD=6  COMPARE=7  AUTO=8  CHAT=9
```

### Match State JSON (按游戏类型定制)
```json
{
  "game": "doudizhu",
  "phase": "bidding|playing|result",
  "turn": "user_id",
  "players": ["u1","u2","u3"],
  "landlord": "u1",
  "remain": {"u1":17,"u2":14,"u3":20},
  "bottom_cards": ["S3","HA","BJ"],
  "last_play": {"player":"u2","type":"pair","cards":["H3","D3"]},
  "base_score": 3,
  "scores": {"u1":6,"u2":-3,"u3":-3}
}
```

## 三件套工作流

```
🧠 Claude Code  → 架构设计 + 深度审查
✋ Aider         → 批量编码 (deepseek-v4-pro)
🔍 fabric        → 快速代码审查
```
