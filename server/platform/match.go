package platform

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"time"

	"nakama-card-game/server/data"
	"nakama-card-game/server/game"
	"nakama-card-game/server/game/doudizhu"
	"nakama-card-game/server/game/guandan"
	"nakama-card-game/server/game/niuniu"
	"nakama-card-game/server/game/paodekuai"
	"nakama-card-game/server/game/texas"
	"nakama-card-game/server/game/zhaijinhua"

	"github.com/heroiclabs/nakama-common/runtime"
)

// ─── 游戏工厂 ───

var gameRegistry = map[string]func() game.Game{
	"doudizhu":   func() game.Game { return doudizhu.New() },
	"texas":      func() game.Game { return texas.New() },
	"zhaijinhua": func() game.Game { return zhaijinhua.New() },
	"niuniu":     func() game.Game { return niuniu.New() },
	"paodekuai":  func() game.Game { return paodekuai.New() },
	"guandan":    func() game.Game { return guandan.New() },
}

func GetGameTypes() []string {
	keys := make([]string, 0, len(gameRegistry))
	for k := range gameRegistry {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func CreateGame(gameType string) (game.Game, error) {
	factory, ok := gameRegistry[gameType]
	if !ok {
		return nil, fmt.Errorf("unknown game type: %s", gameType)
	}
	return factory(), nil
}

// ─── OpCodes (Nakama match data) ───

const (
	OpCodeBid       = 2
	OpCodePlayCards = 3
	OpCodePass      = 4
	OpCodeBet       = 5
	OpCodeFold      = 6
	OpCodeCompare   = 7
	OpCodeAuto      = 8
	OpCodeChat      = 9
	OpCodeReady     = 10
)

// ─── MatchHandler (implements runtime.Match) ───

type MatchHandler struct {
	game     game.Game
	players  []string        // 所有玩家 ID（真人 + AI）
	realIDs  map[string]bool // 真人玩家 ID 集合
	aiSet    map[string]bool // AI 托管标记（断线或自动补位）
	logger   runtime.Logger
	label    string

	// 对局统计数据
	bombCount    map[string]int
	specialHands map[string]bool
	gameStarted  time.Time

	// AI 补位相关
	gameActive   bool          // 对局是否已开始（init+deal 完成）
	waitSince    time.Time     // 第一个真人加入的时间
	fillTimer    int           // tick 计数器，用于延迟补位

	// AI 个性
	aiPersonalities map[string]data.AIPersonality // botID → 个性
}

func (m *MatchHandler) MatchInit(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, params map[string]interface{}) (interface{}, int, string) {
	gameType, _ := params["game_type"].(string)
	if gameType == "" {
		gameType = "doudizhu"
	}
	g, err := CreateGame(gameType)
	if err != nil {
		logger.Error("Create game failed: %v", err)
		return nil, 0, ""
	}
	m.game = g
	m.logger = logger
	m.aiSet = make(map[string]bool)
	m.realIDs = make(map[string]bool)
	m.label = gameType
	m.bombCount = make(map[string]int)
	m.specialHands = make(map[string]bool)
	m.aiPersonalities = make(map[string]data.AIPersonality)
	m.gameActive = false
	m.fillTimer = 0

	logger.Info("Match initialized: %s (max %d players, AI auto-fill enabled)", gameType, g.MaxPlayers())
	return m, g.MaxPlayers(), gameType
}

func (m *MatchHandler) MatchJoinAttempt(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, presence runtime.Presence, metadata map[string]string) (interface{}, bool, string) {
	if len(m.players) >= m.game.MaxPlayers() {
		return state, false, "match full"
	}
	return state, true, ""
}

func (m *MatchHandler) MatchJoin(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, presences []runtime.Presence) interface{} {
	for _, p := range presences {
		uid := p.GetUserId()
		m.players = append(m.players, uid)
		m.realIDs[uid] = true
		logger.Info("👤 Real player joined: %s (total: %d/%d)", uid, len(m.players), m.game.MaxPlayers())
	}

	// 记录第一个真人加入时间
	if m.waitSince.IsZero() && len(m.realIDs) > 0 {
		m.waitSince = time.Now()
	}

	// 如果已经满员（全是真人），立即开始
	if len(m.players) >= m.game.MaxPlayers() {
		m.startGame(dispatcher)
	} else if m.gameActive {
		// 游戏已在进行中：新玩家中途加入，重发当前状态
		m.broadcastState(dispatcher)
	} else {
		m.broadcastWaitState(dispatcher)
	}
	return state
}

func (m *MatchHandler) MatchLeave(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, presences []runtime.Presence) interface{} {
	for _, p := range presences {
		uid := p.GetUserId()
		m.aiSet[uid] = true // 断线自动托管
		logger.Info("Player %s left, AI taking over", uid)
	}
	return state
}

func (m *MatchHandler) MatchLoop(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, messages []runtime.MatchData) interface{} {
	// ═══ 阶段 0：等待玩家 + AI 自动补位 ═══
	if !m.gameActive {
		m.fillTimer++

		// 条件：有至少1个真人 + (满了 OR 等了足够久)
		shouldFill := len(m.realIDs) > 0 && (
			len(m.players) >= m.game.MaxPlayers() ||
			m.fillTimer >= 25) // ~5秒 (tickRate=5 → 5 ticks/sec)

		if shouldFill && len(m.players) < m.game.MaxPlayers() {
			// 用 AI 补满空位
			needed := m.game.MaxPlayers() - len(m.players)
			bots := pickAIBots(m.game.GameType(), needed, m.players)
			for _, bot := range bots {
				m.players = append(m.players, bot.ID)
				m.aiSet[bot.ID] = true
				m.aiPersonalities[bot.ID] = data.PersonalityFor(bot.Style)
				logger.Info("🤖 AI filled: %s (%s, %s)", bot.Name, bot.ID[:12], bot.Style)
			}
		}

		if len(m.players) >= m.game.MaxPlayers() {
			m.startGame(dispatcher)
		}
		return state
	}

	// ═══ 阶段 1：游戏中 — 处理玩家消息 ═══
	for _, msg := range messages {
		uid := msg.GetUserId()
		op := msg.GetOpCode()
		data := msg.GetData()

		switch op {
		case OpCodeAuto:
			m.aiSet[uid] = !m.aiSet[uid]
			logger.Info("Player %s auto mode: %v", uid, m.aiSet[uid])
			m.broadcastState(dispatcher)
			continue
		case OpCodeChat:
			m.broadcastChat(dispatcher, uid, string(data))
			continue
		}

		action := decodeAction(op, uid, data)
		result, err := m.game.HandleAction(action)
		if err != nil {
			logger.Error("Action error from %s: %v", uid, err)
			continue
		}
		if !result.Valid {
			logger.Warn("Invalid action from %s: %s", uid, result.Message)
			continue
		}
		if result.GameOver {
			m.broadcastResult(dispatcher)
		} else {
			m.broadcastState(dispatcher)
		}
	}

	// AI 行动
	m.runAI(dispatcher, logger)
	return state
}

func (m *MatchHandler) MatchTerminate(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, graceSeconds int) interface{} {
	logger.Info("Match terminated: %s", m.label)
	return state
}

// MatchSignal: Nakama 真实签名 (interface{}, string) — 没有 error 返回值
func (m *MatchHandler) MatchSignal(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, data string) (interface{}, string) {
	return state, ""
}

// ─── 辅助方法 ───

// startGame 初始化并开始对局
func (m *MatchHandler) startGame(dispatcher runtime.MatchDispatcher) {
	config := game.GameConfig{
		GameType:   m.game.GameType(),
		BaseScore:  1,
		MaxPlayers: m.game.MaxPlayers(),
	}
	if err := m.game.Init(m.players, config); err != nil {
		m.logger.Error("Game init failed: %v", err)
		return
	}
	if err := m.game.DealCards(); err != nil {
		m.logger.Error("Deal failed: %v", err)
		return
	}

	m.gameActive = true
	m.gameStarted = time.Now()

	// 打印玩家名单（区分真人/AI）
	playerList := make([]string, len(m.players))
	for i, pid := range m.players {
		if m.realIDs[pid] {
			playerList[i] = "👤" + pid[:8]
		} else {
			playerList[i] = "🤖" + pid
		}
	}
	m.logger.Info("🎮 Game started! %s | players=%v | real=%d AI=%d",
		m.game.GameType(), playerList, len(m.realIDs), len(m.players)-len(m.realIDs))

	m.broadcastState(dispatcher)
}

// broadcastWaitState 广播等待状态（通知真人玩家等待AI补位）
func (m *MatchHandler) broadcastWaitState(dispatcher runtime.MatchDispatcher) {
	raw, _ := json.Marshal(map[string]interface{}{
		"game":    m.game.GameType(),
		"phase":   "waiting",
		"players": len(m.players),
		"max":     m.game.MaxPlayers(),
		"message": fmt.Sprintf("等待玩家加入... (%d/%d)", len(m.players), m.game.MaxPlayers()),
	})
	dispatcher.BroadcastMessage(0, raw, nil, nil, true)
}

// AIBot 补位结构
type AIBot struct {
	ID    string
	Name  string
	Style string
}

// pickAIBots 从种子数据中选择 AI 玩家补位
func pickAIBots(gameType string, count int, existing []string) []AIBot {
	seeds := data.GenerateAISeeds()
	existingSet := make(map[string]bool)
	for _, id := range existing {
		existingSet[id] = true
	}

	result := make([]AIBot, 0, count)
	for _, seed := range seeds {
		if len(result) >= count {
			break
		}
		botID := data.GenerateBotUUID(seed.Username)
		if !existingSet[botID] {
			// 优先选偏好此游戏的 AI
			if seed.FavoriteGame == gameType || len(result) == 0 {
				result = append(result, AIBot{ID: botID, Name: seed.Username, Style: seed.PlayStyle})
			}
		}
	}

	// 如果偏好匹配不够，随机补足
	for _, seed := range seeds {
		if len(result) >= count {
			break
		}
		botID := data.GenerateBotUUID(seed.Username)
		if !existingSet[botID] {
			already := false
			for _, r := range result {
				if r.ID == botID {
					already = true
					break
				}
			}
			if !already {
				result = append(result, AIBot{ID: botID, Name: seed.Username, Style: seed.PlayStyle})
			}
		}
	}

	return result
}

func (m *MatchHandler) broadcastState(dispatcher runtime.MatchDispatcher) {
	// 广播公共状态给所有人
	publicRaw, _ := json.Marshal(map[string]interface{}{
		"game":  m.game.GameType(),
		"state": m.game.GetPublicState(),
	})
	dispatcher.BroadcastMessage(0, publicRaw, nil, nil, true)

	// 给每个玩家单独发送手牌（嵌入 player_id 让客户端过滤）
	for _, pid := range m.players {
		selfState := m.game.GetSelfState(pid)
		if selfState == nil {
			continue
		}
		selfRaw, _ := json.Marshal(map[string]interface{}{
			"game":    m.game.GameType(),
			"self":    selfState,
			"player":  pid,
		})
		dispatcher.BroadcastMessage(0, selfRaw, nil, nil, true)
	}
}

func (m *MatchHandler) broadcastResult(dispatcher runtime.MatchDispatcher) {
	result := m.game.GetResult()
	raw, _ := json.Marshal(map[string]interface{}{
		"game":   m.game.GameType(),
		"result": result,
	})
	dispatcher.BroadcastMessage(0, raw, nil, nil, true)

	// ─── 记录对局结果到数据库 ───
	// 为所有玩家（包括 AI）记录战绩
	for _, playerID := range m.players {
		won := false
		for _, w := range result.Winners {
			if w == playerID {
				won = true
				break
			}
		}

		scoreChange := result.Scores[playerID]
		isAI := m.aiSet[playerID]
		username := playerID
		if isAI {
			// AI 玩家: 用 bot ID 去查真实名字
			username = playerID
		}

		// 记录战绩
		achChecker := func(p *data.PlayerProfile) []string {
			newAch := data.CheckAchievements(p)

			// 检查本局特殊成就
			if m.bombCount[playerID] >= 3 && !p.Achievements["bomb_king"] {
				p.Achievements["bomb_king"] = true
				newAch = append(newAch, "bomb_king")
			}
			if m.specialHands[playerID] {
				// special hands 由游戏引擎具体判断
			}

			return newAch
		}

		if err := data.RecordGameResult(
			context.Background(), m.logger, nil, // nk 需要从外部传入
			playerID, username, m.game.GameType(), won, scoreChange, achChecker,
		); err != nil {
			m.logger.Debug("Record result for %s: %v", playerID, err)
		}
	}

	// 记录游戏时长
	elapsed := time.Since(m.gameStarted)
	m.logger.Info("🎮 Game %s finished in %v | players=%v scores=%v",
		m.game.GameType(), elapsed.Round(time.Second), m.players, result.Scores)
}

func (m *MatchHandler) broadcastChat(dispatcher runtime.MatchDispatcher, playerID, msg string) {
	raw, _ := json.Marshal(map[string]string{
		"player": playerID,
		"msg":    msg,
	})
	dispatcher.BroadcastMessage(OpCodeChat, raw, nil, nil, true)
}

// aiThinkTimers 每个 AI 玩家的"思考"计时器 (tick 计数)
var aiThinkTimers = make(map[string]int)

func (m *MatchHandler) runAI(dispatcher runtime.MatchDispatcher, logger runtime.Logger) {
	for uid, isAI := range m.aiSet {
		if !isAI {
			continue
		}

		// 用个性决定思考速度
		personality := m.aiPersonalities[uid]
		thinkInterval := data.ThinkTicks(personality)
		aiThinkTimers[uid]++
		if aiThinkTimers[uid] < thinkInterval {
			continue
		}
		aiThinkTimers[uid] = 0

		action, err := m.game.AIDecide(uid)
		if err != nil {
			continue
		}
		result, err := m.game.HandleAction(action)
		if err != nil || !result.Valid {
			continue
		}

		// 跟踪炸弹和特殊牌型
		isBomb := false
		if action.Type == game.ActionPlayCards {
			m.trackSpecialPlay(uid, action)
			// 检测是否是炸弹
			if m.bombCount[uid] > 0 {
				isBomb = true
			}
		}

		// AI 偶尔发送聊天
		if msg := data.RandomChat(personality.Style, isBomb); msg != "" {
			chatRaw, _ := json.Marshal(map[string]string{"player": uid, "msg": msg})
			dispatcher.BroadcastMessage(OpCodeChat, chatRaw, nil, nil, true)
		}

		if result.GameOver {
			m.broadcastResult(dispatcher)
		} else {
			m.broadcastState(dispatcher)
		}
	}
}

// hashString 简单 hash 用于 AI 差异化
func hashString(s string) int {
	h := 0
	for _, c := range s {
		h = h*31 + int(c)
	}
	if h < 0 {
		h = -h
	}
	return h
}

// trackSpecialPlay 追踪特殊出牌（炸弹、皇家同花顺等）
func (m *MatchHandler) trackSpecialPlay(playerID string, action game.Action) {
	// 通过 action.Data 解析牌型信息
	var data map[string]interface{}
	if err := json.Unmarshal(action.Data, &data); err != nil {
		return
	}

	// 检查是否是炸弹/火箭
	if handType, ok := data["type"].(string); ok {
		switch handType {
		case "bomb", "rocket":
			m.bombCount[playerID]++
		case "royal_flush":
			m.specialHands[playerID] = true
		}
	}
}

func decodeAction(op int64, uid string, data []byte) game.Action {
	switch op {
	case OpCodeBid:
		return game.Action{Type: game.ActionBid, PlayerID: uid, Data: json.RawMessage(data)}
	case OpCodePlayCards:
		return game.Action{Type: game.ActionPlayCards, PlayerID: uid, Data: json.RawMessage(data)}
	case OpCodePass:
		return game.Action{Type: game.ActionPass, PlayerID: uid}
	case OpCodeBet:
		return game.Action{Type: game.ActionBet, PlayerID: uid, Data: json.RawMessage(data)}
	case OpCodeFold:
		return game.Action{Type: game.ActionFold, PlayerID: uid}
	case OpCodeCompare:
		return game.Action{Type: game.ActionCompare, PlayerID: uid, Data: json.RawMessage(data)}
	case OpCodeReady:
		return game.Action{Type: game.ActionReady, PlayerID: uid}
	default:
		return game.Action{Type: game.ActionPass, PlayerID: uid}
	}
}

// ─── RPC: 匹配 ───

func MatchmakingRPC(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
	var req struct {
		GameType string `json:"game_type"`
	}
	json.Unmarshal([]byte(payload), &req)
	if req.GameType == "" {
		req.GameType = "doudizhu"
	}
	if _, ok := gameRegistry[req.GameType]; !ok {
		return "", fmt.Errorf("unknown game: %s", req.GameType)
	}

	// 查找等待中的 match
	var matchID string
	limit := 10
	matches, err := nk.MatchList(ctx, limit, true, "", nil, nil, "")
	if err == nil {
		for _, m := range matches {
			if m.GetLabel().GetValue() == req.GameType && m.Size < 9 {
				matchID = m.MatchId
				break
			}
		}
	}

	if matchID == "" {
		matchID, err = nk.MatchCreate(ctx, "card_match", map[string]interface{}{
			"game_type": req.GameType,
		})
		if err != nil {
			return "", fmt.Errorf("match create failed: %w", err)
		}
	}

	b, _ := json.Marshal(map[string]string{
		"match_id":  matchID,
		"game_type": req.GameType,
	})
	return string(b), nil
}

// ─── RPC: 战绩 ───

func GameHistoryRPC(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
	userID := ctx.Value(runtime.RUNTIME_CTX_USER_ID).(string)

	objects, err := nk.StorageRead(ctx, []*runtime.StorageRead{
		{Collection: "game_history", Key: userID, UserID: userID},
	})
	if err != nil || len(objects) == 0 {
		return "[]", nil
	}
	return objects[0].GetValue(), nil
}

// LeaderboardRPC 已移至 profile.go（支持 gold/streak/score 多类型排行榜）
