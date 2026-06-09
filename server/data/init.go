// init.go — 数据库初始化、AI 玩家播种、存储读写
package data

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/heroiclabs/nakama-common/runtime"
)

const (
	CollectionProfiles     = "player_profiles"
	CollectionAchievements = "player_achievements"
	CollectionGameHistory  = "game_history"
	CollectionBotRegistry  = "bot_registry"
)

// ─── 服务器启动时初始化 ───

// InitData 在服务器启动时调用：播种 AI 玩家、初始化排行榜
func InitData(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule) error {
	logger.Info("📊 Initializing data layer...")

	// 1. 播种 AI 玩家
	if err := SeedAIPlayers(ctx, logger, nk); err != nil {
		logger.Error("Failed to seed AI players: %v", err)
		// 不阻塞启动
	}

	// 2. 初始化各游戏排行榜（含金币榜和连胜榜）
	leaderboards := []string{
		"score_doudizhu", "score_texas", "score_zhaijinhua",
		"score_niuniu", "score_paodekuai", "score_guandan",
		"gold_rank", "streak_rank",
	}
	for _, lbID := range leaderboards {
		if err := nk.LeaderboardCreate(ctx, lbID, false, "desc", "incr", "", nil, true); err != nil {
			logger.Warn("Leaderboard %s already exists or: %v", lbID, err)
		}
	}

	// 3. 更新 AI 玩家的排行榜数据
	logger.Info("📊 Writing AI leaderboard entries...")
	UpdateAIPlayerLeaderboards(context.Background(), logger, nk)
	logger.Info("📊 AI leaderboard entries written")

	logger.Info("📊 Data layer ready!")
	return nil
}

// ─── AI 玩家播种 ───

// SeedAIPlayers 创建 AI 玩家账号并写入 Storage
// 通过检查 bot_registry 来判断是否已播种
func SeedAIPlayers(ctx context.Context, logger runtime.Logger, nk runtime.NakamaModule) error {
	// 检查是否已播种
	objects, err := nk.StorageRead(ctx, []*runtime.StorageRead{
		{Collection: CollectionBotRegistry, Key: "seeded", UserID: "system"},
	})
	if err == nil && len(objects) > 0 {
		logger.Info("AI players already seeded, skipping")
		return nil
	}

	seeds := GenerateAISeeds()
	logger.Info("🌱 Seeding %d AI players...", len(seeds))

	for _, seed := range seeds {
		// 用固定 username 生成 userID（保证幂等）
		botID := GenerateBotUUID(seed.Username)
		profile := NewPlayerProfile(botID, seed.Username, true)
		profile.Gold = seed.Gold
		profile.TotalGames = seed.TotalGames
		profile.Wins = seed.Wins
		profile.Losses = seed.TotalGames - seed.Wins
		profile.Avatar = seed.Avatar
		profile.CreatedAt = time.Now().Format(time.RFC3339)

		// 初始化各游戏战绩
		for _, gameType := range []string{"doudizhu", "texas", "zhaijinhua", "niuniu", "paodekuai", "guandan"} {
			played := seed.TotalGames / 6
			won := played * seed.Wins / seed.TotalGames
			if won > played {
				won = played
			}
			profile.GameStats[gameType] = &GameStat{
				Played: played,
				Won:    won,
				Lost:   played - won,
			}
		}

		// 保存到 Nakama Storage
		if err := SaveProfile(ctx, nk, profile); err != nil {
			logger.Warn("Failed to save bot %s: %v", seed.Username, err)
		}
	}

	// 标记已播种
	if err := SaveStorage(ctx, nk, CollectionBotRegistry, "seeded", "system",
		map[string]interface{}{"seeded_at": time.Now().Format(time.RFC3339), "count": len(seeds)}); err != nil {
		logger.Warn("Failed to save bot registry: %v", err)
	}

	logger.Info("✅ Seeded %d AI players", len(seeds))
	return nil
}

// UpdateAIPlayerLeaderboards 将 AI 玩家数据推送到排行榜
func UpdateAIPlayerLeaderboards(ctx context.Context, logger runtime.Logger, nk runtime.NakamaModule) {
	seeds := GenerateAISeeds()
	for _, seed := range seeds {
		botID := GenerateBotUUID(seed.Username)

		// 上传金币到金币榜
		if _, err := nk.LeaderboardRecordWrite(ctx, "gold_rank", botID, seed.Username,
			seed.Gold, 0, nil, nil); err != nil {
			logger.Warn("gold_rank write: %v", err)
		}

		// 上传连胜到连胜榜
		streak := int64(seed.Wins%20 + 1)
		if _, err := nk.LeaderboardRecordWrite(ctx, "streak_rank", botID, seed.Username,
			streak, 0, nil, nil); err != nil {
			logger.Warn("streak_rank write: %v", err)
		}

		// 上传到偏好的游戏排行榜
		if seed.FavoriteGame != "" {
			score := int64(seed.Wins*10 + seed.TotalGames)
			if _, err := nk.LeaderboardRecordWrite(ctx, "score_"+seed.FavoriteGame, botID, seed.Username,
				score, 0, nil, nil); err != nil {
				logger.Warn("score_%s write: %v", seed.FavoriteGame, err)
			}
		}
	}
}

// ─── 存储读写 ───

// SaveProfile 保存玩家档案到 Nakama Storage
func SaveProfile(ctx context.Context, nk runtime.NakamaModule, p *PlayerProfile) error {
	return SaveStorage(ctx, nk, CollectionProfiles, p.UserID, p.UserID, p)
}

// LoadProfile 从 Nakama Storage 加载玩家档案
func LoadProfile(ctx context.Context, nk runtime.NakamaModule, userID string) (*PlayerProfile, error) {
	objects, err := nk.StorageRead(ctx, []*runtime.StorageRead{
		{Collection: CollectionProfiles, Key: userID, UserID: userID},
	})
	if err != nil {
		return nil, fmt.Errorf("storage read: %w", err)
	}
	if len(objects) == 0 {
		return nil, nil // 新玩家
	}

	var p PlayerProfile
	if err := FromJSON([]byte(objects[0].GetValue()), &p); err != nil {
		return nil, fmt.Errorf("unmarshal: %w", err)
	}
	return &p, nil
}

// LoadOrCreateProfile 加载或创建玩家档案
func LoadOrCreateProfile(ctx context.Context, nk runtime.NakamaModule, userID, username string) (*PlayerProfile, error) {
	p, err := LoadProfile(ctx, nk, userID)
	if err != nil {
		return nil, err
	}
	if p == nil {
		p = NewPlayerProfile(userID, username, false)
		p.CreatedAt = time.Now().Format(time.RFC3339)
		if err := SaveProfile(ctx, nk, p); err != nil {
			return nil, fmt.Errorf("save new profile: %w", err)
		}
	}
	// 更新 username（可能变了）
	if p.Username != username {
		p.Username = username
	}
	return p, nil
}

// SaveStorage 通用存储写入
func SaveStorage(ctx context.Context, nk runtime.NakamaModule, collection, key, userID string, v interface{}) error {
	data := ToJSON(v)
	_, err := nk.StorageWrite(ctx, []*runtime.StorageWrite{
		{
			Collection:      collection,
			Key:             key,
			UserID:          userID,
			Value:           string(data),
			PermissionRead:  1, // owner only
			PermissionWrite: 1, // owner only
		},
	})
	return err
}

// ─── 战绩更新 ───

// RecordGameResult 记录游戏结果：更新档案、传入成就检测、更新排行榜
func RecordGameResult(ctx context.Context, logger runtime.Logger, nk runtime.NakamaModule,
	userID, username, gameType string, won bool, scoreChange int64, achievementChecker func(*PlayerProfile) []string) error {

	p, err := LoadOrCreateProfile(ctx, nk, userID, username)
	if err != nil {
		return err
	}

	// 更新总战绩
	p.TotalGames++
	if won {
		p.Wins++
		p.Streak++
		if p.Streak > p.MaxStreak {
			p.MaxStreak = p.Streak
		}
	} else {
		p.Losses++
		p.Streak = 0
	}

	// 更新分项战绩
	if p.GameStats[gameType] == nil {
		p.GameStats[gameType] = &GameStat{}
	}
	gs := p.GameStats[gameType]
	gs.Played++
	if won {
		gs.Won++
	} else {
		gs.Lost++
	}

	// 更新金币
	p.Gold += scoreChange
	if p.Gold < 0 {
		p.Gold = 0
	}

	// 更新 VIP
	oldVIP := p.VIPLevel
	p.VIPLevel = GetVIPLevel(p.Gold)

	// 检测成就
	if achievementChecker != nil {
		newAch := achievementChecker(p)
		if len(newAch) > 0 {
			logger.Info("🏅 %s unlocked achievements: %v", username, newAch)
		}
	}

	// 保存档案
	if err := SaveProfile(ctx, nk, p); err != nil {
		return fmt.Errorf("save profile: %w", err)
	}

	// 更新排行榜
	if _, err := nk.LeaderboardRecordWrite(ctx, "gold_rank", userID, username,
		p.Gold, 0, nil, nil); err != nil {
		logger.Warn("gold_rank write: %v", err)
	}
	if _, err := nk.LeaderboardRecordWrite(ctx, "streak_rank", userID, username,
		int64(p.MaxStreak), 0, nil, nil); err != nil {
		logger.Warn("streak_rank write: %v", err)
	}
	if _, err := nk.LeaderboardRecordWrite(ctx, "score_"+gameType, userID, username,
		int64(gs.Won*10+gs.Played), 0, nil, nil); err != nil {
		logger.Warn("score_%s write: %v", gameType, err)
	}

	// VIP 升级通知
	if p.VIPLevel > oldVIP {
		logger.Info("🎉 %s VIP upgraded to level %d!", username, p.VIPLevel)
	}

	return nil
}

// ─── 成就检测 ───

// CheckAchievements 检测档案中可达成的成就，返回新解锁的成就 ID 列表
func CheckAchievements(p *PlayerProfile) []string {
	newAch := []string{}

	for _, def := range AllAchievements {
		if p.Achievements[def.ID] {
			continue // 已解锁
		}

		unlocked := false
		switch def.ID {
		case "first_win":
			unlocked = p.Wins > 0
		case "streak_5":
			unlocked = p.MaxStreak >= 5
		case "streak_10":
			unlocked = p.MaxStreak >= 10
		case "rich_10k":
			unlocked = p.Gold >= 10000
		case "rich_50k":
			unlocked = p.Gold >= 50000
		case "play_100":
			unlocked = p.TotalGames >= 100
		case "play_500":
			unlocked = p.TotalGames >= 500
		case "daily_7":
			unlocked = p.DailyStreak >= 7
		case "vip_3":
			unlocked = p.VIPLevel >= 3
		// game-specific achievements are triggered from game engines
		}

		if unlocked {
			p.Achievements[def.ID] = true
			newAch = append(newAch, def.ID)
		}
	}

	return newAch
}

// ─── AI 玩家列表 ───

// GetAIPlayers 获取所有 AI 玩家档案（用于大厅展示）
func GetAIPlayers(ctx context.Context, nk runtime.NakamaModule) ([]*PlayerProfile, error) {
	seeds := GenerateAISeeds()
	profiles := make([]*PlayerProfile, 0, len(seeds))

	for _, seed := range seeds {
		botID := GenerateBotUUID(seed.Username)
		p, err := LoadProfile(ctx, nk, botID)
		if err != nil || p == nil {
			// 回退到种子数据
			p = aiSeedToProfile(seed)
		}
		profiles = append(profiles, p)
	}

	return profiles, nil
}

func aiSeedToProfile(seed AIPlayerSeed) *PlayerProfile {
	botID := GenerateBotUUID(seed.Username)
	p := NewPlayerProfile(botID, seed.Username, true)
	p.Gold = seed.Gold
	p.TotalGames = seed.TotalGames
	p.Wins = seed.Wins
	p.Losses = seed.TotalGames - seed.Wins
	p.Avatar = seed.Avatar
	return p
}
