package niuniu

import (
	"encoding/json"
	"errors"
	"math/rand"
	"sort"

	"nakama-card-game/server/game"
)

// ─── 牛牛引擎 ───

type Engine struct {
	players     []string
	phase       game.Phase
	turnIdx     int
	playerCards map[string]game.Cards // 每人5张
	config      game.GameConfig
	bids        map[string]int    // 叫分（1-4）
	banker      string
	oxTypes     map[string]string // 牌型记录

	gameOver bool
	result   *game.GameResult
}

func New() game.Game {
	return &Engine{
		playerCards: make(map[string]game.Cards),
		bids:        make(map[string]int),
		oxTypes:     make(map[string]string),
		phase:       game.PhaseWaiting,
	}
}

func (e *Engine) GameType() string { return "niuniu" }
func (e *Engine) MinPlayers() int  { return 2 }
func (e *Engine) MaxPlayers() int  { return 6 }

func (e *Engine) Init(players []string, config game.GameConfig) error {
	if len(players) < e.MinPlayers() || len(players) > e.MaxPlayers() {
		return errors.New("niuniu: invalid player count")
	}
	e.players = make([]string, len(players))
	copy(e.players, players)
	e.config = config
	e.turnIdx = 0
	e.phase = game.PhaseWaiting
	e.gameOver = false
	e.bids = make(map[string]int)
	e.oxTypes = make(map[string]string)
	e.playerCards = make(map[string]game.Cards)
	return nil
}

func (e *Engine) DealCards() error {
	deck := make(game.Cards, 0)
	for suit := game.Spade; suit <= game.Club; suit++ {
		for rank := game.Rank3; rank <= game.Rank2; rank++ {
			deck = append(deck, game.NewCard(suit, rank))
		}
	}
	rand.Shuffle(len(deck), func(i, j int) { deck[i], deck[j] = deck[j], deck[i] })

	cardsPerPlayer := 5
	for i, pid := range e.players {
		hand := make(game.Cards, cardsPerPlayer)
		copy(hand, deck[i*cardsPerPlayer:(i+1)*cardsPerPlayer])
		sort.Sort(hand)
		e.playerCards[pid] = hand
	}
	e.phase = game.PhaseBetting
	e.turnIdx = 0
	return nil
}

func (e *Engine) HandleAction(action game.Action) (*game.ActionResult, error) {
	switch e.phase {
	case game.PhaseBetting:
		if action.Type != game.ActionBet {
			return &game.ActionResult{Valid: false, Message: "expect bet action"}, nil
		}
		var d struct {
			Multiplier int `json:"multiplier"`
		}
		if err := json.Unmarshal(action.Data, &d); err != nil || d.Multiplier < 1 || d.Multiplier > 4 {
			return &game.ActionResult{Valid: false, Message: "invalid bet"}, nil
		}
		// 仅允许当前回合玩家操作
		if action.PlayerID != e.currentTurn() {
			return &game.ActionResult{Valid: false, Message: "not your turn"}, nil
		}
		e.bids[action.PlayerID] = d.Multiplier
		e.turnIdx = (e.turnIdx + 1) % len(e.players)

		if len(e.bids) == len(e.players) {
			// 先计算每个玩家的牛型，供平局时比较
			for _, pid := range e.players {
				e.oxTypes[pid] = calcOxType(e.playerCards[pid])
			}

			best := -1
			var bestPlayers []string
			for pid, mul := range e.bids {
				if mul > best {
					best = mul
					bestPlayers = []string{pid}
				} else if mul == best {
					bestPlayers = append(bestPlayers, pid)
				}
			}

			// 同分时比较牛型大小，再比较手牌最大点
			e.banker = bestPlayers[0]
			for _, pid := range bestPlayers[1:] {
				cmpOx := compareOx(e.oxTypes[pid], e.oxTypes[e.banker])
				if cmpOx > 0 {
					e.banker = pid
				} else if cmpOx == 0 {
					if handMaxCompare(e.playerCards[pid], e.playerCards[e.banker]) > 0 {
						e.banker = pid
					}
				}
			}

			e.phase = game.PhaseResult
			e.gameOver = true
			e.computeResult()
		}
		return &game.ActionResult{
			Valid:    true,
			NextTurn: e.currentTurn(),
			GameOver: e.gameOver,
		}, nil
	default:
		return &game.ActionResult{Valid: false, Message: "wrong phase"}, nil
	}
}

func (e *Engine) currentTurn() string {
	if e.turnIdx < len(e.players) {
		return e.players[e.turnIdx]
	}
	return ""
}

// computeResult 根据牛牛规则计算胜负
func (e *Engine) computeResult() {
	for _, pid := range e.players {
		e.oxTypes[pid] = calcOxType(e.playerCards[pid])
	}
	bankerOx := e.oxTypes[e.banker]
	bankerHand := e.playerCards[e.banker]

	winners := make([]string, 0)
	losers := make([]string, 0)
	scores := make(map[string]int64)
	bankerScore := int64(0)

	for _, pid := range e.players {
		if pid == e.banker {
			continue
		}
		playerOx := e.oxTypes[pid]
		playerHand := e.playerCards[pid]

		// 先比较牌型等级，等级相同比较最大牌；若仍相同，庄家胜
		var bankerWins bool
		cmpOx := compareOx(bankerOx, playerOx)
		if cmpOx > 0 {
			bankerWins = true
		} else if cmpOx < 0 {
			bankerWins = false
		} else {
			// 牌型等级相同，比较手牌中最大的点数（从大到小逐张比较）
			hcmp := handMaxCompare(bankerHand, playerHand)
			if hcmp > 0 {
				bankerWins = true
			} else if hcmp < 0 {
				bankerWins = false
			} else {
				// 完全平局 => 庄家胜
				bankerWins = true
			}
		}

		multiplier := int64(e.bids[pid])
		if multiplier == 0 {
			multiplier = 1
		}
		if bankerWins {
			losers = append(losers, pid)
			scores[pid] = -multiplier * e.config.BaseScore
			bankerScore += multiplier * e.config.BaseScore
		} else {
			winners = append(winners, pid)
			scores[pid] = multiplier * e.config.BaseScore
			bankerScore -= multiplier * e.config.BaseScore
		}
	}

	scores[e.banker] = bankerScore
	// 庄家视为赢家之一（保持展示逻辑）
	winners = append(winners, e.banker)

	e.result = &game.GameResult{
		Winners: winners,
		Losers:  losers,
		Scores:  scores,
	}
}

// 比较牌型等级，从小到大排列：无牛 < 牛1 < ... < 牛9 < 牛牛 < 炸弹牛 < 五花牛
func compareOx(a, b string) int {
	order := map[string]int{
		"无牛":   0,
		"牛1":   1,
		"牛2":   2,
		"牛3":   3,
		"牛4":   4,
		"牛5":   5,
		"牛6":   6,
		"牛7":   7,
		"牛8":   8,
		"牛9":   9,
		"牛牛":  10,
		"炸弹牛": 11,
		"五花牛": 12,
	}
	oa, okA := order[a]
	ob, okB := order[b]
	if !okA && !okB {
		return 0
	}
	if !okA {
		return -1
	}
	if !okB {
		return 1
	}
	if oa > ob {
		return 1
	}
	if oa < ob {
		return -1
	}
	return 0
}

// handMaxCompare 比较两手牌的“最大牌”，由大到小逐张比较点数。
// 返回 1 表示 a > b，-1 表示 a < b，0 表示两手牌的牌点完全一致。
func handMaxCompare(a, b game.Cards) int {
	ra := make([]int, len(a))
	rb := make([]int, len(b))
	for i := range a {
		ra[i] = int(a[i].Rank)
		rb[i] = int(b[i].Rank)
	}
	sort.Sort(sort.Reverse(sort.IntSlice(ra)))
	sort.Sort(sort.Reverse(sort.IntSlice(rb)))
	for i := 0; i < len(ra) && i < len(rb); i++ {
		if ra[i] > rb[i] {
			return 1
		}
		if ra[i] < rb[i] {
			return -1
		}
	}
	return 0
}

// calcOxType 根据5张手牌计算牛牛牌型
func calcOxType(hand game.Cards) string {
	if len(hand) != 5 {
		return "无牛"
	}
	// 五花牛：所有牌均为 J/Q/K
	allFace := true
	for _, c := range hand {
		if c.Rank != game.RankJ && c.Rank != game.RankQ && c.Rank != game.RankK {
			allFace = false
			break
		}
	}
	if allFace {
		return "五花牛"
	}

	// 炸弹牛：四张点数相同的牌
	rankCount := make(map[int]int)
	for _, c := range hand {
		rankCount[int(c.Rank)]++
	}
	for _, cnt := range rankCount {
		if cnt == 4 {
			return "炸弹牛"
		}
	}

	vals := make([]int, 5)
	for i, c := range hand {
		vals[i] = cardValue(c)
	}

	bestOx := -1 // -1 表示尚未找到可凑组合
	// 枚举三张组合
	for i := 0; i < 5; i++ {
		for j := i + 1; j < 5; j++ {
			for k := j + 1; k < 5; k++ {
				if (vals[i]+vals[j]+vals[k])%10 == 0 {
					sumRemain := 0
					for idx := 0; idx < 5; idx++ {
						if idx != i && idx != j && idx != k {
							sumRemain += vals[idx]
						}
					}
					ox := sumRemain % 10
					if ox == 0 {
						return "牛牛"
					}
					if ox > bestOx {
						bestOx = ox
					}
				}
			}
		}
	}

	if bestOx == -1 {
		return "无牛"
	}
	return "牛" + string('0'+byte(bestOx))
}

func cardValue(c game.Card) int {
	switch c.Rank {
	case game.RankA:
		return 1
	case game.Rank2:
		return 2
	case game.RankJ, game.RankQ, game.RankK, game.Rank10:
		return 10
	default:
		// 3-9
		return int(c.Rank)
	}
}

func betMultiplier(ox string) int {
	switch ox {
	case "五花牛", "炸弹牛":
		return 4
	case "牛牛":
		return 3
	case "牛9", "牛8", "牛7":
		return 2
	case "牛6", "牛5", "牛4", "牛3", "牛2", "牛1":
		return 1
	default:
		// 无牛等
		return 1
	}
}

func (e *Engine) GetPublicState() json.RawMessage {
	st := game.GameState{
		Game:    e.GameType(),
		Phase:   e.phase,
		Players: e.players,
		Turn:    e.currentTurn(),
	}
	raw, _ := json.Marshal(st)
	return raw
}

func (e *Engine) GetSelfState(playerID string) json.RawMessage {
	st := game.GameState{
		Game:    e.GameType(),
		Phase:   e.phase,
		Players: e.players,
		Turn:    e.currentTurn(),
		SelfInfo: json.RawMessage(mustMarshal(map[string]interface{}{
			"hand": e.playerCards[playerID],
			"bid":  e.bids[playerID],
		})),
	}
	raw, _ := json.Marshal(st)
	return raw
}

func mustMarshal(v interface{}) []byte {
	b, _ := json.Marshal(v)
	return b
}

func (e *Engine) IsGameOver() bool           { return e.gameOver }
func (e *Engine) GetResult() *game.GameResult { return e.result }

func (e *Engine) AIDecide(playerID string) (game.Action, error) {
	hand := e.playerCards[playerID]
	ox := calcOxType(hand)
	mul := betMultiplier(ox)
	payload, _ := json.Marshal(map[string]int{"multiplier": mul})
	return game.Action{
		Type:     game.ActionBet,
		PlayerID: playerID,
		Data:     json.RawMessage(payload),
	}, nil
}
