// ai_personality.go — AI 玩家行为个性：速度/聊天/风格

package data

import "math/rand"

// AIPlayStyle AI 打牌风格
type AIPlayStyle string

const (
	StyleAggressive AIPlayStyle = "aggressive" // 激进：叫地主高分，频繁加注
	StylePassive    AIPlayStyle = "passive"    // 保守：少叫地主，倾向跟注
	StyleBluffer    AIPlayStyle = "bluffer"    // 诈唬：偶尔大注吓退对手
	StyleBalanced   AIPlayStyle = "balanced"   // 平衡：看牌行事
)

// AIPersonality AI 完整行为配置
type AIPersonality struct {
	Style       AIPlayStyle
	ThinkSpeed  int     // 思考 tick 数 (3-10, 越低越快)
	ChatChance  float64 // 每回合说话概率 (0-0.3)
	BidAggro    float64 // 叫地主激进程度 (0.5-1.5)
	RaiseAggro  float64 // 加注激进程度
	BluffChance float64 // 诈唬概率
}

// PersonalityFor 根据种子数据中的 PlayStyle 生成个性配置
func PersonalityFor(style string) AIPersonality {
	switch AIPlayStyle(style) {
	case StyleAggressive:
		return AIPersonality{
			Style: StyleAggressive, ThinkSpeed: 3 + rand.Intn(3),
			ChatChance: 0.15, BidAggro: 1.3, RaiseAggro: 1.4, BluffChance: 0.05,
		}
	case StylePassive:
		return AIPersonality{
			Style: StylePassive, ThinkSpeed: 5 + rand.Intn(4),
			ChatChance: 0.05, BidAggro: 0.6, RaiseAggro: 0.7, BluffChance: 0.02,
		}
	case StyleBluffer:
		return AIPersonality{
			Style: StyleBluffer, ThinkSpeed: 4 + rand.Intn(3),
			ChatChance: 0.2, BidAggro: 0.9, RaiseAggro: 1.2, BluffChance: 0.25,
		}
	default: // balanced
		return AIPersonality{
			Style: StyleBalanced, ThinkSpeed: 4 + rand.Intn(4),
			ChatChance: 0.1, BidAggro: 1.0, RaiseAggro: 1.0, BluffChance: 0.08,
		}
	}
}

// ─── AI 聊天消息池 ───

var aiChatMessages = map[AIPlayStyle][]string{
	StyleAggressive: {
		"👍", "出牌!", "💪", "来吧!", "🔥", "不叫?", "😤",
	},
	StylePassive: {
		"😄", "👍", "好牌", "🤔", "思考中...",
	},
	StyleBluffer: {
		"😎", "💣", "小心了!", "🎉", "🤫", "嘿嘿",
	},
	StyleBalanced: {
		"👍", "😄", "好", "🎯", "出牌吧",
	},
}

var chatReactions = []string{"😄", "👍", "🔥", "👏", "💪", "🎯"}

// RandomChat 根据个性随机生成聊天消息（概率性，可能返回空）
func RandomChat(style AIPlayStyle, isWinPlay bool) string {
	msgs := aiChatMessages[style]
	if len(msgs) == 0 {
		return ""
	}
	// 出炸弹/大牌时更可能说话
	chance := 0.08
	if isWinPlay {
		chance = 0.35
	}
	if rand.Float64() < chance {
		return msgs[rand.Intn(len(msgs))]
	}
	return ""
}

// RandomReaction 通用反应表情
func RandomReaction() string {
	return chatReactions[rand.Intn(len(chatReactions))]
}

// ThinkTicks 返回 AI 应该"思考"的 tick 数
func ThinkTicks(personality AIPersonality) int {
	// 基础速度 ± 随机波动
	base := personality.ThinkSpeed
	jitter := rand.Intn(3) - 1 // -1, 0, +1
	result := base + jitter
	if result < 2 { result = 2 }
	if result > 12 { result = 12 }
	return result
}
