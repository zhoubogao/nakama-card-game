// data 包 — 玩家数据模型、成就定义、AI 玩家种子数据
// 所有持久化通过 Nakama Storage API 完成
package data

import (
	"encoding/json"
	"fmt"
	"math/rand"
)

// ─── 玩家档案 (存储在 Nakama Storage: collection="profiles", key=user_id) ───

type PlayerProfile struct {
	UserID   string `json:"user_id"`
	Username string `json:"username"`
	Gold     int64  `json:"gold"`
	VIPLevel int    `json:"vip_level"`

	// 总战绩
	TotalGames int `json:"total_games"`
	Wins       int `json:"wins"`
	Losses     int `json:"losses"`

	// 连胜
	Streak    int `json:"streak"`
	MaxStreak int `json:"max_streak"`

	// 各游戏分项战绩
	GameStats map[string]*GameStat `json:"game_stats"` // key = gameType

	// 每日签到
	LastDaily     string `json:"last_daily"`     // "2006-01-02"
	DailyStreak   int    `json:"daily_streak"`   // 连续签到天数

	// 成就
	Achievements map[string]bool `json:"achievements"` // key = achievement ID

	// 元数据
	IsBot     bool   `json:"is_bot"`
	Avatar    string `json:"avatar"`    // emoji 头像
	CreatedAt string `json:"created_at"`
}

type GameStat struct {
	Played int `json:"played"`
	Won    int `json:"won"`
	Lost   int `json:"lost"`
}

func (gs *GameStat) WinRate() float64 {
	if gs.Played == 0 {
		return 0
	}
	return float64(gs.Won) / float64(gs.Played)
}

func NewPlayerProfile(userID, username string, isBot bool) *PlayerProfile {
	return &PlayerProfile{
		UserID:       userID,
		Username:     username,
		Gold:         1000, // 起始金币
		VIPLevel:     0,
		GameStats:    make(map[string]*GameStat),
		Achievements: make(map[string]bool),
		IsBot:        isBot,
		Avatar:       randomAvatar(),
	}
}

func randomAvatar() string {
	avatars := []string{"🐱","🐶","🐼","🐨","🐯","🦁","🐮","🐷","🐸","🐵","😎","🤗","😄","🥳","🤠"}
	return avatars[rand.Intn(len(avatars))]
}

// ─── 成就定义 ───

type AchievementDef struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Icon        string `json:"icon"`
	Description string `json:"description"`
	Category    string `json:"category"` // "general" | "game" | "streak"
}

var AllAchievements = []AchievementDef{
	{ID: "first_win", Name: "初战告捷", Icon: "🏆", Description: "赢得第一局游戏", Category: "general"},
	{ID: "streak_5", Name: "五连胜", Icon: "🔥", Description: "连胜5局", Category: "streak"},
	{ID: "streak_10", Name: "十连胜", Icon: "💥", Description: "连胜10局", Category: "streak"},
	{ID: "rich_10k", Name: "万元户", Icon: "💰", Description: "金币达到10000", Category: "general"},
	{ID: "rich_50k", Name: "小富翁", Icon: "💎", Description: "金币达到50000", Category: "general"},
	{ID: "play_100", Name: "百局老手", Icon: "🎯", Description: "累计游戏100局", Category: "general"},
	{ID: "play_500", Name: "千局大师", Icon: "👑", Description: "累计游戏500局", Category: "general"},
	{ID: "bomb_king", Name: "炸弹王", Icon: "💣", Description: "累计出炸弹50次", Category: "game"},
	{ID: "royal_flush", Name: "皇家同花顺", Icon: "🃏", Description: "在德州扑克中拿到皇家同花顺", Category: "game"},
	{ID: "leopard", Name: "豹子", Icon: "🐆", Description: "在扎金花中拿到豹子", Category: "game"},
	{ID: "five_flower", Name: "五花牛", Icon: "🐮", Description: "在牛牛中拿到五花牛", Category: "game"},
	{ID: "all_gate", Name: "全关", Icon: "🚫", Description: "跑得快中其他玩家一张未出", Category: "game"},
	{ID: "slam", Name: "满贯", Icon: "🎴", Description: "掼蛋中双人同时出完", Category: "game"},
	{ID: "daily_7", Name: "签到一周", Icon: "📅", Description: "连续签到7天", Category: "general"},
	{ID: "vip_3", Name: "钻石会员", Icon: "💠", Description: "达到VIP 3级", Category: "general"},
}

// ─── 签到奖励 ───

type DailyReward struct {
	Day     int   `json:"day"`     // 连续签到第几天 (1-based)
	Gold    int64 `json:"gold"`    // 基础金币
	Bonus   int64 `json:"bonus"`   // 额外奖励
}

// 7天签到奖励表
var DailyRewards = []DailyReward{
	{Day: 1, Gold: 200, Bonus: 0},
	{Day: 2, Gold: 250, Bonus: 50},
	{Day: 3, Gold: 300, Bonus: 100},
	{Day: 4, Gold: 350, Bonus: 150},
	{Day: 5, Gold: 400, Bonus: 200},
	{Day: 6, Gold: 500, Bonus: 300},
	{Day: 7, Gold: 800, Bonus: 500},
}

// ─── VIP 等级 ───

type VIPLevel struct {
	Level      int    `json:"level"`
	Name       string `json:"name"`
	GoldNeed   int64  `json:"gold_need"`   // 累计金币门槛
	Multiplier float64 `json:"multiplier"` // 收益倍率
}

var VIPLevels = []VIPLevel{
	{Level: 0, Name: "普通", GoldNeed: 0, Multiplier: 1.0},
	{Level: 1, Name: "VIP", GoldNeed: 5000, Multiplier: 1.5},
	{Level: 2, Name: "黄金", GoldNeed: 20000, Multiplier: 2.0},
	{Level: 3, Name: "钻石", GoldNeed: 50000, Multiplier: 3.0},
}

func GetVIPLevel(gold int64) int {
	for i := len(VIPLevels) - 1; i >= 0; i-- {
		if gold >= VIPLevels[i].GoldNeed {
			return i
		}
	}
	return 0
}

func GetVIPMultiplier(level int) float64 {
	if level < 0 || level >= len(VIPLevels) {
		return 1.0
	}
	return VIPLevels[level].Multiplier
}

// ─── AI 玩家种子数据 ───

type AIPlayerSeed struct {
	Username    string `json:"username"`
	Avatar      string `json:"avatar"`
	Gold        int64  `json:"gold"`
	TotalGames  int    `json:"total_games"`
	Wins        int    `json:"wins"`
	PlayStyle   string `json:"play_style"`   // "aggressive" | "passive" | "bluffer" | "balanced"
	FavoriteGame string `json:"favorite_game"`
}

// generateBotUUID 从名字确定性生成 UUID 格式的 ID
func GenerateBotUUID(name string) string {
	h := 0
	for _, c := range name { h = h*31 + int(c) }
	// 生成 8-4-4-4-12 格式的 UUID-like ID
	return fmt.Sprintf("b07%04x-%04x-4%03x-a%03x-%08x0000",
		h&0xFFFF, (h>>16)&0xFFFF, h&0xFFF, (h>>8)&0xFFF, h&0xFFFFFFFF)
}

// AI 玩家名字池（80个真实感中文名）
var aiNames = []string{
	"牌神老陈", "德州阿杰", "运气王小明", "稳如老狗", "至尊宝哥",
	"赌王小李", "发哥在此", "散财童子", "小白不白", "高手寂寞",
	"棋圣张叔", "必胜阿强", "麻将老刘", "点炮大王", "杠上开花",
	"绝地翻盘", "锦鲤附体", "一路向北", "春风十里", "淡定从容",
	"笑容满面", "好运连连", "风华正茂", "春暖花开", "如沐春风",
	"云淡风轻", "心想事成", "喜气洋洋", "阳光明媚", "花好月圆",
	"快乐小王子", "幸运星", "王牌飞行员", "温柔一刀", "剑胆琴心",
	"长河落日", "大漠孤烟", "雨后彩虹", "乘风破浪", "一见如故",
	"笑傲江湖", "龙行天下", "凤舞九天", "虎虎生风", "马到成功",
	"纵横四海", "叱咤风云", "运筹帷幄", "决胜千里", "无敌是多么",
	"菜鸟上路", "初来乍到", "老马识途", "游刃有余", "非同小可",
	"妙手回春", "出奇制胜", "所向披靡", "天下无敌", "独孤求败",
	"飞龙在天", "潜龙勿用", "见龙在田", "亢龙有悔", "降龙十八掌",
	"太极宗师", "武林盟主", "一代宗师", "不败神话", "常胜将军",
	"幸运小天使", "欢乐豆", "喜上加喜", "福星高照", "鸿运当头",
}

// 真实感头像池
var aiAvatars = []string{
	"🐱", "🐶", "🐼", "🐨", "🐯", "🦁", "🐮", "🐷", "🐸", "🐵",
	"🐔", "🐧", "🐦", "🐤", "🦄", "🐌", "🐛", "🦋", "🐞", "🕷️",
	"😎", "🤗", "😄", "🥳", "🤠", "😇", "🧐", "🤓", "😤", "😈",
}

// AI 打牌风格
var aiPlayStyles = []string{"aggressive", "passive", "bluffer", "balanced"}

// 生成 AI 玩家种子数据
func GenerateAISeeds() []AIPlayerSeed {
	seeds := make([]AIPlayerSeed, 0, len(aiNames))
	for i, name := range aiNames {
		gold := int64(500 + (i*173+77)%9500)                 // 500-10000
		totalGames := 20 + (i*37+11)%180                       // 20-200 局
		wins := totalGames * (35 + (i*7)%40) / 100             // 35%-75% 胜率

		seeds = append(seeds, AIPlayerSeed{
			Username:     name,
			Avatar:       aiAvatars[i%len(aiAvatars)],
			Gold:         gold,
			TotalGames:   totalGames,
			Wins:         wins,
			PlayStyle:    aiPlayStyles[i%len(aiPlayStyles)],
			FavoriteGame: []string{"doudizhu", "texas", "zhaijinhua", "niuniu", "paodekuai", "guandan"}[i%6],
		})
	}
	return seeds
}

// ─── JSON 辅助 ───

func ToJSON(v interface{}) []byte {
	b, _ := json.Marshal(v)
	return b
}

func FromJSON(data []byte, v interface{}) error {
	return json.Unmarshal(data, v)
}
