package game

import "encoding/json"

// ─── 通用卡牌定义 ───

type Suit int

const (
	Spade   Suit = 0 // ♠
	Heart   Suit = 1 // ♥
	Diamond Suit = 2 // ♦
	Club    Suit = 3 // ♣
	Joker   Suit = 4 // 王
)

func (s Suit) String() string {
	switch s {
	case Spade:
		return "S"
	case Heart:
		return "H"
	case Diamond:
		return "D"
	case Club:
		return "C"
	default:
		return "J"
	}
}

func (s Suit) Unicode() string {
	switch s {
	case Spade:
		return "♠"
	case Heart:
		return "♥"
	case Diamond:
		return "♦"
	case Club:
		return "♣"
	default:
		return "🃏"
	}
}

type Rank int

const (
	Rank3 Rank = iota + 3
	Rank4
	Rank5
	Rank6
	Rank7
	Rank8
	Rank9
	Rank10
	RankJ
	RankQ
	RankK
	RankA
	Rank2
	RankSmallJoker // 小王
	RankBigJoker   // 大王
)

func (r Rank) String() string {
	switch {
	case r >= 3 && r <= 9:
		return string('0' + byte(r))
	case r == Rank10:
		return "10"
	case r == RankJ:
		return "J"
	case r == RankQ:
		return "Q"
	case r == RankK:
		return "K"
	case r == RankA:
		return "A"
	case r == Rank2:
		return "2"
	case r == RankSmallJoker:
		return "SJ"
	case r == RankBigJoker:
		return "BJ"
	default:
		return "?"
	}
}

func (r Rank) Display() string {
	switch {
	case r >= 3 && r <= 9:
		return string('0' + byte(r))
	case r == Rank10:
		return "10"
	case r == RankJ:
		return "J"
	case r == RankQ:
		return "Q"
	case r == RankK:
		return "K"
	case r == RankA:
		return "A"
	case r == Rank2:
		return "2"
	case r == RankSmallJoker:
		return "小王"
	case r == RankBigJoker:
		return "大王"
	default:
		return "?"
	}
}

type Card struct {
	Suit Suit `json:"suit"`
	Rank Rank `json:"rank"`
}

func NewCard(s Suit, r Rank) Card {
	return Card{Suit: s, Rank: r}
}

func (c Card) String() string {
	if c.Rank == RankSmallJoker {
		return "SJ"
	}
	if c.Rank == RankBigJoker {
		return "BJ"
	}
	return c.Suit.String() + c.Rank.String()
}

func (c Card) Equals(other Card) bool {
	return c.Suit == other.Suit && c.Rank == other.Rank
}

// CompareRank 比较点数，不考虑花色。Joker > 2 > A > K > ... > 3
func (c Card) CompareRank(other Card) int {
	if c.Rank > other.Rank {
		return 1
	}
	if c.Rank < other.Rank {
		return -1
	}
	return 0
}

type Cards []Card

func (cs Cards) Len() int      { return len(cs) }
func (cs Cards) Swap(i, j int) { cs[i], cs[j] = cs[j], cs[i] }
func (cs Cards) Less(i, j int) bool {
	if cs[i].Rank != cs[j].Rank {
		return cs[i].Rank < cs[j].Rank
	}
	return cs[i].Suit < cs[j].Suit
}

func (cs Cards) Strings() []string {
	s := make([]string, len(cs))
	for i, c := range cs {
		s[i] = c.String()
	}
	return s
}

// ─── 通用 Action / State / Result ───

type ActionType string

const (
	ActionBid       ActionType = "bid"
	ActionPlayCards ActionType = "play_cards"
	ActionPass      ActionType = "pass"
	ActionBet       ActionType = "bet"
	ActionFold      ActionType = "fold"
	ActionCompare   ActionType = "compare"
	ActionAuto      ActionType = "auto"
	ActionReady     ActionType = "ready"
)

type Action struct {
	Type     ActionType      `json:"type"`
	PlayerID string          `json:"player_id"`
	Data     json.RawMessage `json:"data,omitempty"` // 各游戏自定义
}

type ActionResult struct {
	Valid    bool            `json:"valid"`
	Message  string          `json:"message,omitempty"`
	NextTurn string          `json:"next_turn,omitempty"`
	GameOver bool            `json:"game_over"`
	Data     json.RawMessage `json:"data,omitempty"`
}

type Phase string

const (
	PhaseWaiting   Phase = "waiting"
	PhaseDealing   Phase = "dealing"
	PhaseBidding   Phase = "bidding"
	PhasePlaying   Phase = "playing"
	PhaseBetting   Phase = "betting"
	PhaseComparing Phase = "comparing"
	PhaseResult    Phase = "result"
)

type GameState struct {
	Game       string          `json:"game"`
	Phase      Phase           `json:"phase"`
	Players    []string        `json:"players"`
	Turn       string          `json:"turn"`
	PublicInfo json.RawMessage `json:"public_info"`
	SelfInfo   json.RawMessage `json:"self_info,omitempty"`
}

type GameResult struct {
	Winners  []string          `json:"winners"`
	Losers   []string          `json:"losers"`
	Scores   map[string]int64  `json:"scores"`
	Details  json.RawMessage   `json:"details,omitempty"`
}

type GameConfig struct {
	GameType   string          `json:"game_type"`
	BaseScore  int64           `json:"base_score"`
	MaxPlayers int             `json:"max_players"`
	Extra      json.RawMessage `json:"extra,omitempty"`
}

// ─── 统一游戏接口 ───

type Game interface {
	GameType() string
	MinPlayers() int
	MaxPlayers() int

	Init(players []string, config GameConfig) error
	DealCards() error
	HandleAction(action Action) (*ActionResult, error)
	GetPublicState() json.RawMessage
	GetSelfState(playerID string) json.RawMessage
	IsGameOver() bool
	GetResult() *GameResult
	AIDecide(playerID string) (Action, error)
}
