package texas

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"sort"

	"nakama-card-game/server/game"
)

const (
	MinPlayers = 2
	MaxPlayers = 9
	DeckSize   = 52
)

type Round string

const (
	PreFlop  Round = "preflop"
	Flop     Round = "flop"
	Turn     Round = "turn"
	River    Round = "river"
	Showdown Round = "showdown"
)

type PlayerState struct {
	ID     string      `json:"id"`
	Hand   game.Cards  `json:"-"` // 不序列化
	Stack  int64       `json:"stack"`
	Bet    int64       `json:"bet"`
	Folded bool        `json:"folded"`
	AllIn  bool        `json:"all_in"`
	Seat   int         `json:"seat"`
}

type Engine struct {
	players    []*PlayerState
	deck       game.Cards
	community  game.Cards
	pot        int64
	sidePots   []int64
	round      Round
	dealerIdx  int
	activeIdx  int
	currentBet int64
	smallBlind int64
	bigBlind   int64
	phase      game.Phase
	turn       string
	config     game.GameConfig
	actedCount int
}

func New() *Engine {
	return &Engine{}
}

func (e *Engine) GameType() string  { return "texas" }
func (e *Engine) MinPlayers() int   { return MinPlayers }
func (e *Engine) MaxPlayers() int   { return MaxPlayers }

func (e *Engine) Init(players []string, config game.GameConfig) error {
	if len(players) < MinPlayers {
		return fmt.Errorf("texas requires at least %d players", MinPlayers)
	}
	n := len(players)
	if n > MaxPlayers {
		n = MaxPlayers
	}
	e.config = config
	e.smallBlind = config.BaseScore
	if e.smallBlind <= 0 {
		e.smallBlind = 1
	}
	e.bigBlind = e.smallBlind * 2
	e.players = make([]*PlayerState, n)
	for i, id := range players[:n] {
		e.players[i] = &PlayerState{ID: id, Stack: 1000, Seat: i}
	}
	e.dealerIdx = rand.Intn(n)
	e.phase = game.PhaseDealing
	return nil
}

func (e *Engine) DealCards() error {
	e.deck = buildDeck()
	rand.Shuffle(len(e.deck), func(i, j int) {
		e.deck[i], e.deck[j] = e.deck[j], e.deck[i]
	})

	// 每人 2 张
	for i, p := range e.players {
		p.Hand = make(game.Cards, 2)
		p.Hand[0] = e.deck[i*2]
		p.Hand[1] = e.deck[i*2+1]
		p.Folded = false
		p.AllIn = false
		p.Bet = 0
	}
	e.community = nil
	e.pot = 0
	e.sidePots = nil
	e.round = PreFlop
	e.currentBet = e.bigBlind

	// 盲注
	sbIdx := (e.dealerIdx + 1) % len(e.players)
	bbIdx := (e.dealerIdx + 2) % len(e.players)
	e.players[sbIdx].Stack -= e.smallBlind
	e.players[sbIdx].Bet = e.smallBlind
	e.players[bbIdx].Stack -= e.bigBlind
	e.players[bbIdx].Bet = e.bigBlind
	e.pot = e.smallBlind + e.bigBlind

	// 小盲后面第一个行动
	e.activeIdx = (e.dealerIdx + 3) % len(e.players)
	e.turn = e.players[e.activeIdx].ID
	e.phase = game.PhaseBetting
	e.actedCount = 0
	return nil
}

func (e *Engine) HandleAction(action game.Action) (*game.ActionResult, error) {
	switch action.Type {
	case game.ActionBet:
		return e.handleBet(action)
	case game.ActionFold:
		return e.handleFold(action)
	default:
		return &game.ActionResult{Valid: false, Message: "unknown action"}, nil
	}
}

func (e *Engine) handleBet(action game.Action) (*game.ActionResult, error) {
	if e.phase != game.PhaseBetting {
		return &game.ActionResult{Valid: false, Message: "not in betting phase"}, nil
	}
	if action.PlayerID != e.turn {
		return &game.ActionResult{Valid: false, Message: "not your turn"}, nil
	}

	var req struct {
		Amount int64  `json:"amount"`
		Action string `json:"bet_action"` // call, raise, check, all_in
	}
	json.Unmarshal(action.Data, &req)

	p := e.players[e.activeIdx]

	switch req.Action {
	case "fold":
		return e.handleFold(action)
	case "check":
		if p.Bet < e.currentBet {
			return &game.ActionResult{Valid: false, Message: "cannot check, must call or raise"}, nil
		}
	case "call":
		toCall := e.currentBet - p.Bet
		if toCall > p.Stack {
			toCall = p.Stack
			p.AllIn = true
		}
		p.Stack -= toCall
		p.Bet += toCall
		e.pot += toCall
	case "raise":
		if req.Amount <= e.currentBet {
			return &game.ActionResult{Valid: false, Message: "raise must be > current bet"}, nil
		}
		toAdd := req.Amount - p.Bet
		if toAdd > p.Stack {
			toAdd = p.Stack
			p.AllIn = true
		}
		p.Stack -= toAdd
		p.Bet += toAdd
		e.currentBet = p.Bet
		e.pot += toAdd
	case "all_in":
		e.pot += p.Stack
		p.Bet += p.Stack
		p.Stack = 0
		p.AllIn = true
		if p.Bet > e.currentBet {
			e.currentBet = p.Bet
		}
	}

	return e.advanceAction()
}

func (e *Engine) handleFold(action game.Action) (*game.ActionResult, error) {
	if e.phase != game.PhaseBetting {
		return &game.ActionResult{Valid: false, Message: "not in betting phase"}, nil
	}

	p := e.players[e.activeIdx]
	p.Folded = true

	// 如果只剩一人
	active := e.activePlayers()
	if len(active) == 1 {
		return e.finishGame(active[0].ID)
	}

	return e.advanceAction()
}

func (e *Engine) advanceAction() (*game.ActionResult, error) {
	e.actedCount++
	active := e.activePlayers()

	// 所有人都行动过且 bet 对齐(或 all-in)
	allEq := true
	for _, p := range active {
		if p.Bet != e.currentBet && !p.AllIn {
			allEq = false
			break
		}
	}

	if allEq && e.actedCount >= len(active) {
		return e.advanceRound()
	}

	// 找下一个行动者
	e.moveToNextActive()
	return &game.ActionResult{
		Valid:    true,
		NextTurn: e.turn,
		Data:     jsonMarshal(map[string]interface{}{"pot": e.pot, "current_bet": e.currentBet}),
	}, nil
}

func (e *Engine) advanceRound() (*game.ActionResult, error) {
	// 收集本 round 下注到 pot
	for _, p := range e.players {
		e.pot += p.Bet
		p.Bet = 0
	}
	e.currentBet = 0

	switch e.round {
	case PreFlop:
		e.round = Flop
		e.community = append(e.community, e.deck[len(e.players)*2], e.deck[len(e.players)*2+1], e.deck[len(e.players)*2+2])
	case Flop:
		e.round = Turn
		e.community = append(e.community, e.deck[len(e.players)*2+3])
	case Turn:
		e.round = River
		e.community = append(e.community, e.deck[len(e.players)*2+4])
	case River:
		return e.showdown()
	}

	e.activeIdx = (e.dealerIdx + 1) % len(e.players)
	e.moveToNextActive()
	e.actedCount = 0
	e.phase = game.PhaseBetting

	return &game.ActionResult{
		Valid:    true,
		NextTurn: e.turn,
		Data: jsonMarshal(map[string]interface{}{
			"round":     string(e.round),
			"community": e.community.Strings(),
			"pot":       e.pot,
		}),
	}, nil
}

func (e *Engine) showdown() (*game.ActionResult, error) {
	e.phase = game.PhaseResult
	active := e.activePlayers()
	if len(active) == 1 {
		return e.finishGame(active[0].ID)
	}

	// 牌力比较
	type scored struct {
		id    string
		score int
	}
	var scores []scored
	for _, p := range active {
		scores = append(scores, scored{p.ID, evalHand(append(p.Hand, e.community...))})
	}
	sort.Slice(scores, func(i, j int) bool { return scores[i].score > scores[j].score })

	winner := scores[0].id
	return e.finishGame(winner)
}

func (e *Engine) finishGame(winner string) (*game.ActionResult, error) {
	e.phase = game.PhaseResult
	for _, p := range e.players {
		if p.ID == winner {
			p.Stack += e.pot
		}
	}
	return &game.ActionResult{
		Valid:    true,
		GameOver: true,
		Data: jsonMarshal(map[string]interface{}{
			"winner": winner,
			"pot":    e.pot,
		}),
	}, nil
}

// ─── Helpers ───

func (e *Engine) activePlayers() []*PlayerState {
	var a []*PlayerState
	for _, p := range e.players {
		if !p.Folded {
			a = append(a, p)
		}
	}
	return a
}

func (e *Engine) moveToNextActive() {
	n := len(e.players)
	for i := 1; i <= n; i++ {
		idx := (e.activeIdx + i) % n
		if !e.players[idx].Folded && !e.players[idx].AllIn {
			e.activeIdx = idx
			e.turn = e.players[idx].ID
			return
		}
	}
}

// ─── Public/Private State ───

func (e *Engine) GetPublicState() json.RawMessage {
	ps := make([]map[string]interface{}, len(e.players))
	for i, p := range e.players {
		ps[i] = map[string]interface{}{
			"id":     p.ID,
			"stack":  p.Stack,
			"bet":    p.Bet,
			"folded": p.Folded,
			"all_in": p.AllIn,
			"seat":   p.Seat,
		}
	}
	return jsonMarshal(map[string]interface{}{
		"round":       string(e.round),
		"pot":         e.pot,
		"community":   e.community.Strings(),
		"players":     ps,
		"dealer":      e.players[e.dealerIdx].ID,
		"current_bet": e.currentBet,
		"turn":        e.turn,
	})
}

func (e *Engine) GetSelfState(playerID string) json.RawMessage {
	for _, p := range e.players {
		if p.ID == playerID {
			return jsonMarshal(map[string]interface{}{
				"hand":  p.Hand.Strings(),
				"stack": p.Stack,
			})
		}
	}
	return nil
}

func (e *Engine) IsGameOver() bool { return e.phase == game.PhaseResult }

func (e *Engine) GetResult() *game.GameResult {
	r := &game.GameResult{Scores: make(map[string]int64)}
	for _, p := range e.players {
		r.Scores[p.ID] = p.Stack - 1000 // 净收益
	}
	return r
}

func (e *Engine) AIDecide(playerID string) (game.Action, error) {
	// 简单 AI：总是 call
	sd, _ := json.Marshal(map[string]interface{}{"bet_action": "call"})
	return game.Action{Type: game.ActionBet, PlayerID: playerID, Data: sd}, nil
}

// ─── Build/Cards ───

func buildDeck() game.Cards {
	d := make(game.Cards, DeckSize)
	i := 0
	for s := game.Spade; s <= game.Club; s++ {
		for r := game.Rank3; r <= game.Rank2; r++ {
			d[i] = game.NewCard(s, r)
			i++
		}
	}
	return d
}

// rankOrder 将 game.Rank 转换为标准的扑克排序值
// 2->0,3->1, ..., A->12
func rankOrder(r game.Rank) int {
	return (int(r) + 1) % 13
}

// evalHand 评估最多7张牌（2手牌+5公共牌）组成的最佳5张牌组合，
// 遍历所有 C(7,5)=21 种组合，取最优得分。
// 牌型等级：9 皇家同花顺 > 8 同花顺 > 7 四条 > 6 葫芦 > 5 同花 > 4 顺子 > 3 三条 > 2 两对 > 1 一对 > 0 高牌
func evalHand(cards game.Cards) int {
	if len(cards) < 5 {
		return 0
	}
	best := 0
	n := len(cards)
	for a := 0; a < n; a++ {
		for b := a + 1; b < n; b++ {
			for c := b + 1; c < n; c++ {
				for d := c + 1; d < n; d++ {
					for e := d + 1; e < n; e++ {
						comb := game.Cards{cards[a], cards[b], cards[c], cards[d], cards[e]}
						s := score5(comb)
						if s > best {
							best = s
						}
					}
				}
			}
		}
	}
	return best
}

// score5 计算5张牌的得分，使用紧凑编码：
// rank(4 bits)<<20 | kicker1(4 bits)<<16 | kicker2<<12 | kicker3<<8 | kicker4<<4 | kicker5
// 踢脚按比较重要性降序排列，空缺位填 0。
func score5(cards game.Cards) int {
	// 只接受5张牌
	r := make([]int, 5)
	suit := cards[0].Suit
	flush := true
	for i, c := range cards {
		r[i] = rankOrder(c.Rank)
		if c.Suit != suit {
			flush = false
		}
	}
	sort.Ints(r)

	// 频率
	var freq [13]int
	for _, v := range r {
		freq[v]++
	}

	// 检测顺子（含轮子A2345），必须五张不同点数
	distinct := true
	for i := 0; i < 4; i++ {
		if r[i] == r[i+1] {
			distinct = false
			break
		}
	}
	straight := false
	highStraight := 0
	if distinct {
		if r[4]-r[0] == 4 {
			straight = true
			highStraight = r[4]
		} else if r[0] == 0 && r[1] == 1 && r[2] == 2 && r[3] == 3 && r[4] == 12 {
			straight = true
			highStraight = 3 // 5 -> rankOrder 3
		}
	}

	var rank int
	var kicks [5]int

	// 同花顺
	if straight && flush {
		// 皇家同花顺：10~A 同花
		if r[0] == 8 && r[4] == 12 {
			rank = 9
		} else {
			rank = 8
		}
		kicks[0] = highStraight
	} else {
		// 四条
		var quad int = -1
		for k := 12; k >= 0; k-- {
			if freq[k] == 4 {
				quad = k
				break
			}
		}
		if quad >= 0 {
			single := -1
			for _, v := range r {
				if v != quad {
					single = v
					break
				}
			}
			rank = 7
			kicks[0] = quad
			kicks[1] = single
		} else {
			// 葫芦
			var trip int = -1
			for k := 12; k >= 0; k-- {
				if freq[k] >= 3 {
					trip = k
					break
				}
			}
			var pair int = -1
			for k := 12; k >= 0; k-- {
				if k != trip && freq[k] >= 2 {
					pair = k
					break
				}
			}
			if trip >= 0 && pair >= 0 {
				rank = 6
				kicks[0] = trip
				kicks[1] = pair
			} else if flush {
				rank = 5
				idx := 0
				for k := 12; k >= 0 && idx < 5; k-- {
					if freq[k] > 0 {
						for c := 0; c < freq[k] && idx < 5; c++ {
							kicks[idx] = k
							idx++
						}
					}
				}
			} else if straight {
				rank = 4
				kicks[0] = highStraight
			} else {
				// 三条
				var trip int = -1
				for k := 12; k >= 0; k-- {
					if freq[k] == 3 {
						trip = k
						break
					}
				}
				if trip >= 0 {
					var rem []int
					for k := 12; k >= 0 && len(rem) < 2; k-- {
						if k != trip && freq[k] > 0 {
							for i := 0; i < freq[k] && len(rem) < 2; i++ {
								rem = append(rem, k)
							}
						}
					}
					rank = 3
					kicks[0] = trip
					if len(rem) > 0 {
						kicks[1] = rem[0]
					}
					if len(rem) > 1 {
						kicks[2] = rem[1]
					}
				} else {
					// 两对
					first := -1
					second := -1
					for k := 12; k >= 0; k-- {
						if freq[k] >= 2 {
							if first == -1 {
								first = k
							} else if second == -1 {
								second = k
								break
							}
						}
					}
					if first >= 0 && second >= 0 {
						kicker := -1
						for k := 12; k >= 0; k-- {
							if k != first && k != second && freq[k] > 0 {
								kicker = k
								break
							}
						}
						rank = 2
						kicks[0] = first
						kicks[1] = second
						if kicker >= 0 {
							kicks[2] = kicker
						}
					} else {
						// 一对
						var pair int = -1
						for k := 12; k >= 0; k-- {
							if freq[k] == 2 {
								pair = k
								break
							}
						}
						if pair >= 0 {
							var rem []int
							for k := 12; k >= 0 && len(rem) < 3; k-- {
								if k != pair && freq[k] > 0 {
									for i := 0; i < freq[k] && len(rem) < 3; i++ {
										rem = append(rem, k)
									}
								}
							}
							rank = 1
							kicks[0] = pair
							if len(rem) > 0 {
								kicks[1] = rem[0]
							}
							if len(rem) > 1 {
								kicks[2] = rem[1]
							}
							if len(rem) > 2 {
								kicks[3] = rem[2]
							}
						} else {
							// 高牌
							rank = 0
							idx := 0
							for k := 12; k >= 0 && idx < 5; k-- {
								if freq[k] > 0 {
									kicks[idx] = k
									idx++
								}
							}
						}
					}
				}
			}
		}
	}

	// 编码：4 bits per component
	score := (rank << 20) | (kicks[0] << 16) | (kicks[1] << 12) | (kicks[2] << 8) | (kicks[3] << 4) | kicks[4]
	return score
}

func jsonMarshal(v interface{}) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}
