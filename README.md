# 🃏 棋牌大厅 — Nakama Card Game Hall

基于 [Heroic Labs Nakama](https://heroiclabs.com/nakama/) 的多人棋牌游戏平台。

## 游戏列表

| 游戏 | 人数 | 引擎 | 前端 | 状态 |
|------|------|------|------|------|
| 斗地主 | 3人 | ✅ Go | ✅ Cocos Creator | 完成 |
| 德州扑克 | 2-9人 | ✅ Go | ✅ Cocos Creator | 完成 |
| 扎金花 | 2-6人 | ✅ Go | ✅ Cocos Creator | 完成 |
| 牛牛 | 2-6人 | ✅ Go | ✅ Cocos Creator | 完成 |
| 跑得快 | 3-4人 | ✅ Go | ✅ Cocos Creator | 完成 |
| 掼蛋 | 4人 | ✅ Go | ✅ Cocos Creator | 完成 |

## 技术栈

- **服务端**: Go — Nakama Runtime Module
- **客户端**: Cocos Creator 4.0 LTS (TypeScript) — 唯一客户端，输出 H5
- **通信**: WebSocket (Nakama real-time match)
- **数据库**: CockroachDB (Nakama 内置)
- **AI**: deepseek-v4-pro (通过 Aider)

## 快速开始

### 1. 配置环境

```bash
cp .env.example .env
# 编辑 .env 填入 deepseek-v4-pro API key
```

### 2. 启动 Nakama

```bash
docker-compose up -d
```

### 3. 编译服务端

```bash
cd server
go mod tidy
go build -o ../nakama-data/modules/card_game.so -buildmode=plugin .
```

### 4. 启动客户端

在 Cocos Creator 4.0 中打开 `client-cocos` 项目，点击预览即可在浏览器中运行 H5 版本。

### 5. 构建 H5 发布

在 Cocos Creator 中：`项目 → 构建发布 → H5`，输出到 `build/` 目录。

## 工作流

三件套协作开发：

```
Claude Code → 架构设计 + 深度审查
Aider       → 大规模编码 (deepseek-v4-pro)
fabric      → 快速代码扫描
```

### 使用示例

```bash
# 架构设计
claude
# "设计 XX 新游戏的状态机和协议"

# 编码
source .env
aider --model openai/deepseek-v4-pro

# 快速审查
cat server/game/xx/engine.go | fabric -p review_code

# 深度审查
# 在 Claude Code 中: /code-review
```

## 测试

```bash
cd server
go test ./game/... -v
```

## 项目结构

```
nakama-card-game/
├── server/               # Go 服务端
│   ├── main.go           # Nakama 入口
│   ├── game/             # 游戏引擎
│   │   ├── common.go     # 通用卡牌/接口定义
│   │   ├── doudizhu/     # 斗地主引擎
│   │   ├── texas/        # 德州引擎
│   │   ├── zhaijinhua/   # 扎金花引擎
│   │   ├── niuniu/       # 牛牛引擎
│   │   ├── paodekuai/    # 跑得快引擎
│   │   └── guandan/      # 掼蛋引擎
│   └── platform/         # Nakama 平台层
├── client-cocos/         # Cocos Creator 4.0 客户端 (唯一前端)
│   └── assets/
│       └── scripts/
│           ├── core/     # 核心组件 (Card.ts)
│           ├── game/     # 游戏引擎 (TypeScript)
│           ├── net/      # Nakama 通信
│           └── scenes/   # 场景脚本
├── docker-compose.yml
└── ARCHITECTURE.md
```
