// platform/profile.go — 玩家档案、签到、成就、AI玩家的 RPC 处理
package platform

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"math/rand"
	"time"

	"nakama-card-game/server/data"

	"github.com/heroiclabs/nakama-common/runtime"
)

// ─── 获取玩家档案 ───

func ProfileRPC(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
	userID := ctx.Value(runtime.RUNTIME_CTX_USER_ID).(string)
	username := ctx.Value(runtime.RUNTIME_CTX_USERNAME).(string)

	p, err := data.LoadOrCreateProfile(ctx, nk, userID, username)
	if err != nil {
		return "", fmt.Errorf("load profile: %w", err)
	}

	// 构建响应：混合 AI 玩家数据供大厅排行榜展示
	resp := map[string]interface{}{
		"profile": p,
		"vip": map[string]interface{}{
			"level":      p.VIPLevel,
			"name":       data.VIPLevels[p.VIPLevel].Name,
			"multiplier": data.GetVIPMultiplier(p.VIPLevel),
			"next_need":  data.VIPLevels[min(p.VIPLevel+1, len(data.VIPLevels)-1)].GoldNeed,
		},
		"daily_available": p.LastDaily != time.Now().Format("2006-01-02"),
	}

	b, _ := json.Marshal(resp)
	return string(b), nil
}

// ─── 每日签到 ───

func DailyRewardRPC(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
	userID := ctx.Value(runtime.RUNTIME_CTX_USER_ID).(string)
	username := ctx.Value(runtime.RUNTIME_CTX_USERNAME).(string)

	p, err := data.LoadOrCreateProfile(ctx, nk, userID, username)
	if err != nil {
		return "", fmt.Errorf("load profile: %w", err)
	}

	today := time.Now().Format("2006-01-02")
	if p.LastDaily == today {
		return "", fmt.Errorf("今日已签到")
	}

	// 检查是否连续
	yesterday := time.Now().AddDate(0, 0, -1).Format("2006-01-02")
	if p.LastDaily == yesterday {
		p.DailyStreak++
	} else {
		p.DailyStreak = 1
	}
	p.LastDaily = today

	// 计算奖励
	dayIdx := min(p.DailyStreak-1, len(data.DailyRewards)-1)
	reward := data.DailyRewards[dayIdx]
	vipMult := data.GetVIPMultiplier(p.VIPLevel)
	totalGold := int64(float64(reward.Gold+reward.Bonus) * vipMult)
	p.Gold += totalGold

	// 重新计算 VIP
	oldVIP := p.VIPLevel
	p.VIPLevel = data.GetVIPLevel(p.Gold)

	// 检测成就
	newAch := data.CheckAchievements(p)

	// 保存
	if err := data.SaveProfile(ctx, nk, p); err != nil {
		return "", fmt.Errorf("save profile: %w", err)
	}

	resp := map[string]interface{}{
		"gold_earned":    totalGold,
		"base_gold":      reward.Gold,
		"bonus_gold":     reward.Bonus,
		"vip_multiplier": vipMult,
		"daily_streak":   p.DailyStreak,
		"day":            dayIdx + 1,
		"total_gold":     p.Gold,
		"new_vip_level":  p.VIPLevel,
		"vip_upgraded":   p.VIPLevel > oldVIP,
		"new_achievements": newAch,
	}

	b, _ := json.Marshal(resp)
	return string(b), nil
}

// ─── 成就列表 ───

func AchievementsRPC(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
	userID := ctx.Value(runtime.RUNTIME_CTX_USER_ID).(string)
	username := ctx.Value(runtime.RUNTIME_CTX_USERNAME).(string)

	p, err := data.LoadOrCreateProfile(ctx, nk, userID, username)
	if err != nil {
		return "", fmt.Errorf("load profile: %w", err)
	}

	// 返回所有成就及解锁状态
	type AchEntry struct {
		ID          string `json:"id"`
		Name        string `json:"name"`
		Icon        string `json:"icon"`
		Description string `json:"description"`
		Category    string `json:"category"`
		Unlocked    bool   `json:"unlocked"`
	}

	entries := make([]AchEntry, 0, len(data.AllAchievements))
	for _, def := range data.AllAchievements {
		entries = append(entries, AchEntry{
			ID:          def.ID,
			Name:        def.Name,
			Icon:        def.Icon,
			Description: def.Description,
			Category:    def.Category,
			Unlocked:    p.Achievements[def.ID],
		})
	}

	resp := map[string]interface{}{
		"achievements": entries,
		"total":        len(entries),
		"unlocked":     len(p.Achievements),
	}

	b, _ := json.Marshal(resp)
	return string(b), nil
}

// ─── 排行榜 ───

func LeaderboardRPC(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
	var req struct {
		Type  string `json:"type"`  // "gold" | "streak" | "doudizhu" | ...
		Limit int    `json:"limit"`
	}
	json.Unmarshal([]byte(payload), &req)
	if req.Limit <= 0 {
		req.Limit = 20
	}

	leaderboardID := "gold_rank"
	switch req.Type {
	case "streak":
		leaderboardID = "streak_rank"
	case "doudizhu", "texas", "zhaijinhua", "niuniu", "paodekuai", "guandan":
		leaderboardID = "score_" + req.Type
	case "gold", "":
		// default
	}

	records, _, _, _, _ := nk.LeaderboardRecordsList(ctx, leaderboardID, nil, req.Limit, "", 0)

	type Entry struct {
		Rank     int    `json:"rank"`
		UserID   string `json:"user_id"`
		Username string `json:"username"`
		Score    int64  `json:"score"`
	}

	// 混合真实数据 + AI 种子（确保排行榜始终有内容）
	seen := map[string]bool{}
	entries := make([]Entry, 0, req.Limit)
	// 先加真实记录
	for _, r := range records {
		entries = append(entries, Entry{Rank: len(entries) + 1, UserID: r.GetOwnerId(), Username: r.GetUsername().GetValue(), Score: r.GetScore()})
		seen[r.GetUsername().GetValue()] = true
	}
	// 不足时用 AI 种子补齐
	seeds := data.GenerateAISeeds()
	for _, seed := range seeds {
		if len(entries) >= req.Limit || req.Limit <= 0 { break }
		if seen[seed.Username] { continue }
		score := int64(seed.Gold)
		if req.Type != "gold" && req.Type != "" && req.Type != "streak" {
			score = int64(seed.Wins*10 + seed.TotalGames)
		}
		entries = append(entries, Entry{Rank: len(entries) + 1, UserID: data.GenerateBotUUID(seed.Username), Username: seed.Username, Score: score})
	}

	b, _ := json.Marshal(map[string]interface{}{"type": req.Type, "entries": entries})
	return string(b), nil
}

// ─── 游戏战绩 ───

func GameStatsRPC(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
	userID := ctx.Value(runtime.RUNTIME_CTX_USER_ID).(string)
	username := ctx.Value(runtime.RUNTIME_CTX_USERNAME).(string)

	p, err := data.LoadOrCreateProfile(ctx, nk, userID, username)
	if err != nil {
		return "", fmt.Errorf("load profile: %w", err)
	}

	// 计算各游戏胜率
	type GameStatsResp struct {
		GameType string  `json:"game_type"`
		Played   int     `json:"played"`
		Won      int     `json:"won"`
		Lost     int     `json:"lost"`
		WinRate  float64 `json:"win_rate"`
	}

	stats := make([]GameStatsResp, 0)
	for _, gameType := range []string{"doudizhu", "texas", "zhaijinhua", "niuniu", "paodekuai", "guandan"} {
		gs := p.GameStats[gameType]
		if gs == nil {
			gs = &data.GameStat{}
		}
		stats = append(stats, GameStatsResp{
			GameType: gameType,
			Played:   gs.Played,
			Won:      gs.Won,
			Lost:     gs.Lost,
			WinRate:  gs.WinRate(),
		})
	}

	resp := map[string]interface{}{
		"total_games":  p.TotalGames,
		"total_wins":   p.Wins,
		"total_losses": p.Losses,
		"streak":       p.Streak,
		"max_streak":   p.MaxStreak,
		"game_stats":   stats,
	}

	b, _ := json.Marshal(resp)
	return string(b), nil
}

// ─── AI 玩家大厅数据（混入真实排行榜） ───

func AIPlayersRPC(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
	aiPlayers, err := data.GetAIPlayers(ctx, nk)
	if err != nil {
		return "[]", fmt.Errorf("get ai players: %w", err)
	}

	// 只返回大厅展示需要的字段
	type AIPlayerSummary struct {
		UserID       string `json:"user_id"`
		Username     string `json:"username"`
		Avatar       string `json:"avatar"`
		Gold         int64  `json:"gold"`
		TotalGames   int    `json:"total_games"`
		Wins         int    `json:"wins"`
		VIPLevel     int    `json:"vip_level"`
		FavoriteGame string `json:"favorite_game"`
	}

	summaries := make([]AIPlayerSummary, 0, len(aiPlayers))
	seeds := data.GenerateAISeeds()
	for i, p := range aiPlayers {
		favGame := ""
		if i < len(seeds) {
			favGame = seeds[i].FavoriteGame
		}
		summaries = append(summaries, AIPlayerSummary{
			UserID:       p.UserID,
			Username:     p.Username,
			Avatar:       p.Avatar,
			Gold:         p.Gold,
			TotalGames:   p.TotalGames,
			Wins:         p.Wins,
			VIPLevel:     p.VIPLevel,
			FavoriteGame: favGame,
		})
	}

	// 随机挑选一批 AI 玩家在线上展示
	rand.Shuffle(len(summaries), func(i, j int) {
		summaries[i], summaries[j] = summaries[j], summaries[i]
	})

	n := min(10, len(summaries))
	b, _ := json.Marshal(map[string]interface{}{
		"online_ai_players": summaries[:n],
		"total_ai_players":  len(summaries),
	})
	return string(b), nil
}

// ─── 特殊成就触发（由游戏引擎调用） ───

func TriggerAchievement(ctx context.Context, logger runtime.Logger, nk runtime.NakamaModule,
	userID, username, achievementID string) (bool, error) {

	p, err := data.LoadOrCreateProfile(ctx, nk, userID, username)
	if err != nil {
		return false, err
	}

	if p.Achievements[achievementID] {
		return false, nil // 已解锁
	}

	p.Achievements[achievementID] = true
	if err := data.SaveProfile(ctx, nk, p); err != nil {
		return false, err
	}

	logger.Info("🏅 %s unlocked achievement: %s", username, achievementID)
	return true, nil
}
