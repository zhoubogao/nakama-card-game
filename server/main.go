package main

import (
	"context"
	"database/sql"
	"fmt"

	"nakama-card-game/server/platform"

	"github.com/heroiclabs/nakama-common/runtime"
)

// NoopMatch 是一个最小化的 runtime.Match 实现，用作初始注册占位。
// 真正的 Match 实例由 Nakama 通过 MatchHandler.MatchInit 管理。
type NoopMatch struct{}

func (n *NoopMatch) MatchInit(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, params map[string]interface{}) (interface{}, int, string) {
	return nil, 9, ""
}
func (n *NoopMatch) MatchJoinAttempt(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, presence runtime.Presence, metadata map[string]string) (interface{}, bool, string) {
	return state, true, ""
}
func (n *NoopMatch) MatchJoin(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, presences []runtime.Presence) interface{} {
	return state
}
func (n *NoopMatch) MatchLeave(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, presences []runtime.Presence) interface{} {
	return state
}
func (n *NoopMatch) MatchLoop(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, messages []runtime.MatchData) interface{} {
	return state
}
func (n *NoopMatch) MatchTerminate(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, graceSeconds int) interface{} {
	return state
}
func (n *NoopMatch) MatchSignal(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, dispatcher runtime.MatchDispatcher, tick int64, state interface{}, data string) (interface{}, string) {
	return state, ""
}

// ─── InitModule: Nakama 入口 ───

func InitModule(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, initializer runtime.Initializer) error {
	logger.Info("🎴 Card Game Hall initializing...")

	// 注册 Match Handler — Nakama 通过 "card_match" 标签创建新 MatchHandler 实例
	if err := initializer.RegisterMatch("card_match", func(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule) (runtime.Match, error) {
		return &platform.MatchHandler{}, nil
	}); err != nil {
		return fmt.Errorf("register match: %w", err)
	}

	// 注册 RPC
	if err := initializer.RegisterRpc("matchmaking", platform.MatchmakingRPC); err != nil {
		return fmt.Errorf("register matchmaking rpc: %w", err)
	}
	if err := initializer.RegisterRpc("game_history", platform.GameHistoryRPC); err != nil {
		return fmt.Errorf("register game_history rpc: %w", err)
	}
	if err := initializer.RegisterRpc("leaderboard", platform.LeaderboardRPC); err != nil {
		return fmt.Errorf("register leaderboard rpc: %w", err)
	}

	// 为每种游戏创建排行榜 (Nakama 会在已存在时忽略)
	for _, gameType := range platform.GetGameTypes() {
		leaderboardID := "score_" + gameType
		if err := nk.LeaderboardCreate(ctx, leaderboardID, false, "desc", "incr", "", nil, false); err != nil {
			logger.Warn("Leaderboard %s: %v (may already exist)", leaderboardID, err)
		}
	}

	logger.Info("🎴 Card Game Hall ready! Games: %v", platform.GetGameTypes())
	return nil
}
