package platform

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"

	"nakama-card-game/server/game"
	"nakama-card-game/server/game/doudizhu"
	"nakama-card-game/server/game/texas"
	"nakama-card-game/server/game/zhaijinhua"
	"nakama-card-game/server/game/niuniu"
	"nakama-card-game/server/game/paodekuai"
	"nakama-card-game/server/game/guandan"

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
	game    game.Game
	players []string       // player IDs in seat order
	aiSet   map[string]bool // AI托管标记
	logger  runtime.Logger
	label   string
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
	m.label = gameType

	logger.Info("Match initialized: %s (max %d players)", gameType, g.MaxPlayers())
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
		m.players = append(m.players, p.GetUserId())
		logger.Info("Player %s joined", p.GetUserId())
	}

	if len(m.players) >= m.game.MinPlayers() {
		config := game.GameConfig{
			GameType:   m.game.GameType(),
			BaseScore:  1,
			MaxPlayers: m.game.MaxPlayers(),
		}
		if err := m.game.Init(m.players, config); err != nil {
			logger.Error("Game init failed: %v", err)
			return state
		}
		if err := m.game.DealCards(); err != nil {
			logger.Error("Deal failed: %v", err)
			return state
		}
		logger.Info("Game started! %s with %d players", m.game.GameType(), len(m.players))
		m.broadcastState(dispatcher)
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

func (m *MatchHandler) broadcastState(dispatcher runtime.MatchDispatcher) {
	raw, _ := json.Marshal(map[string]interface{}{
		"game":  m.game.GameType(),
		"state": m.game.GetPublicState(),
	})
	dispatcher.BroadcastMessage(0, raw, nil, nil, true)
}

func (m *MatchHandler) broadcastResult(dispatcher runtime.MatchDispatcher) {
	result := m.game.GetResult()
	raw, _ := json.Marshal(map[string]interface{}{
		"game":   m.game.GameType(),
		"result": result,
	})
	dispatcher.BroadcastMessage(0, raw, nil, nil, true)
}

func (m *MatchHandler) broadcastChat(dispatcher runtime.MatchDispatcher, playerID, msg string) {
	raw, _ := json.Marshal(map[string]string{
		"player": playerID,
		"msg":    msg,
	})
	dispatcher.BroadcastMessage(OpCodeChat, raw, nil, nil, true)
}

func (m *MatchHandler) runAI(dispatcher runtime.MatchDispatcher, logger runtime.Logger) {
	for uid, isAI := range m.aiSet {
		if !isAI {
			continue
		}
		action, err := m.game.AIDecide(uid)
		if err != nil {
			continue
		}
		result, err := m.game.HandleAction(action)
		if err != nil || !result.Valid {
			continue
		}
		if result.GameOver {
			m.broadcastResult(dispatcher)
		} else {
			m.broadcastState(dispatcher)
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

// ─── RPC: 排行榜 ───

func LeaderboardRPC(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
	var req struct {
		GameType string `json:"game_type"`
		Limit    int    `json:"limit"`
	}
	json.Unmarshal([]byte(payload), &req)
	if req.Limit <= 0 {
		req.Limit = 50
	}

	records, _, _, _, err := nk.LeaderboardRecordsList(ctx, "score_"+req.GameType, nil, req.Limit, "", 0)
	if err != nil {
		return "[]", err
	}

	type rankEntry struct {
		Rank    int    `json:"rank"`
		UserID  string `json:"user_id"`
		Score   int64  `json:"score"`
	}
	var entries []rankEntry
	for i, r := range records {
		entries = append(entries, rankEntry{Rank: i + 1, UserID: r.GetOwnerId(), Score: r.GetScore()})
	}
	b, _ := json.Marshal(entries)
	return string(b), nil
}
