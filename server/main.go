package main

import (
	"context"
	"database/sql"
	"fmt"

	"nakama-card-game/server/data"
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

	// ═══ 1. 初始化数据库 & AI 玩家 ═══
	if err := data.InitData(ctx, logger, db, nk); err != nil {
		logger.Error("Data init failed: %v", err)
		// 不阻塞启动
	}

	// ═══ 2. 注册 Match Handler — 每个游戏一个 handler 名 ═══
	for _, gameType := range platform.GetGameTypes() {
		gt := gameType // capture
		if err := initializer.RegisterMatch(gt, func(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule) (runtime.Match, error) {
			return &platform.MatchHandler{}, nil
		}); err != nil {
			return fmt.Errorf("register match %s: %w", gt, err)
		}
	}
	// 也注册通用名 "card_match"
	if err := initializer.RegisterMatch("card_match", func(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule) (runtime.Match, error) {
		return &platform.MatchHandler{}, nil
	}); err != nil {
		return fmt.Errorf("register match card_match: %w", err)
	}

	// ═══ 3. 注册 RPC — 匹配/战绩/排行榜 ═══
	if err := initializer.RegisterRpc("matchmaking", platform.MatchmakingRPC); err != nil {
		return fmt.Errorf("register matchmaking rpc: %w", err)
	}
	if err := initializer.RegisterRpc("game_history", platform.GameHistoryRPC); err != nil {
		return fmt.Errorf("register game_history rpc: %w", err)
	}
	if err := initializer.RegisterRpc("leaderboard", platform.LeaderboardRPC); err != nil {
		return fmt.Errorf("register leaderboard rpc: %w", err)
	}

	// ═══ 4. 注册 RPC — 玩家档案/签到/成就 ═══
	if err := initializer.RegisterRpc("profile", platform.ProfileRPC); err != nil {
		return fmt.Errorf("register profile rpc: %w", err)
	}
	if err := initializer.RegisterRpc("daily_reward", platform.DailyRewardRPC); err != nil {
		return fmt.Errorf("register daily_reward rpc: %w", err)
	}
	if err := initializer.RegisterRpc("achievements", platform.AchievementsRPC); err != nil {
		return fmt.Errorf("register achievements rpc: %w", err)
	}
	if err := initializer.RegisterRpc("game_stats", platform.GameStatsRPC); err != nil {
		return fmt.Errorf("register game_stats rpc: %w", err)
	}
	if err := initializer.RegisterRpc("ai_players", platform.AIPlayersRPC); err != nil {
		return fmt.Errorf("register ai_players rpc: %w", err)
	}

	// ═══ 5. 创建排行榜 ═══
	for _, gameType := range platform.GetGameTypes() {
		leaderboardID := "score_" + gameType
		if err := nk.LeaderboardCreate(ctx, leaderboardID, false, "desc", "incr", "", nil, true); err != nil {
			logger.Debug("Leaderboard %s: %v (may already exist)", leaderboardID, err)
		}
	}
	// 金币榜和连胜榜
	nk.LeaderboardCreate(ctx, "gold_rank", false, "desc", "incr", "", nil, true)
	nk.LeaderboardCreate(ctx, "streak_rank", false, "desc", "incr", "", nil, true)

	logger.Info("🎴 Card Game Hall ready! Games: %v", platform.GetGameTypes())
	logger.Info("🎴 RPCs: matchmaking, game_history, leaderboard, profile, daily_reward, achievements, game_stats, ai_players")
	return nil
}
