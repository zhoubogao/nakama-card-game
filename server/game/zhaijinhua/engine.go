package zhaijinhua

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"sort"

	"nakama-card-game/server/game"
)

const (
	MinPlayers = 2
	MaxPlayers = 6
	DeckSize   = 52
)

type HandRank int

const (
	RankHighCard    HandRank = iota // 散牌
	RankPair                        // 对子
	RankStraight                    // 顺子
	RankFlush                       // 同花
	RankStraightFlush               // 同花顺
	RankTriple                      // 豹子
	RankTripleA                     // 豹子 A (最大)
)

type PlayerState struct {
	ID         string    `json:"id"`
	Hand       game.Cards `json:"-"`
	Stack      int64     `json:"stack"`
	Bet        int64     `json:"bet"`
	Folded     bool      `json:"folded"`
	Active     bool      `json:"active"`      // 闷牌/看牌
	SeenCards  bool      `json:"seen_cards"`  // 看过自己的牌
}

type Engine struct {
	players     []*PlayerState
	deck        game.Cards
	pot         int64
	currentBet  int64
	minBet      int64
	round       int
	activeIdx   int
	phase       game.Phase
	turn        string
	config      game.GameConfig
	compareFrom string
	compareTo   string
}

func New() *Engine {
	return &Engine{}
}

func (e *Engine) GameType() string  { return "zhaijinhua" }
func (e *Engine) MinPlayers() int   { return MinPlayers }
func (e *Engine) MaxPlayers() int   { return MaxPlayers }

func (e *Engine) Init(players []string, config game.GameConfig) error {
	n := len(players)
	if n < MinPlayers || n > MaxPlayers {
		return fmt.Errorf("zhaijinhua requires %d-%d players", MinPlayers, MaxPlayers)
	}
	e.config = config
	e.minBet = config.BaseScore
	if e.minBet <= 0 {
		e.minBet = 1
	}
	e.players = make([]*PlayerState, n)
	for i, id := range players {
		e.players[i] = &PlayerState{ID: id, Stack: 1000, Active: true}
	}
	e.phase = game.PhaseDealing
	return nil
}

func (e *Engine) DealCards() error {
	e.deck = buildDeck()
	rand.Shuffle(len(e.deck), func(i, j int) {
		e.deck[i], e.deck[j] = e.deck[j], e.deck[i]
	})

	// 每人 3 张
	for i, p := range e.players {
		p.Hand = make(game.Cards, 3)
		copy(p.Hand, e.deck[i*3:(i+1)*3])
		p.Folded = false
		p.Active = true
		p.SeenCards = false
		p.Bet = 0
	}
	e.pot = 0
	e.currentBet = e.minBet
	e.round = 0
	// 每人先交底注
	for _, p := range e.players {
		p.Stack -= e.minBet
		e.pot += e.minBet
	}
	e.activeIdx = 0
	e.turn = e.players[0].ID
	e.phase = game.PhaseBetting
	return nil
}

func (e *Engine) HandleAction(action game.Action) (*game.ActionResult, error) {
	switch action.Type {
	case game.ActionBet:
		return e.handleBet(action)
	case game.ActionFold:
		return e.handleFold(action)
	case game.ActionCompare:
		return e.handleCompare(action)
	default:
		return &game.ActionResult{Valid: false, Message: "unknown action"}, nil
	}
}

// Bet 包含: 下注/跟注/加注/看牌
func (e *Engine) handleBet(action game.Action) (*game.ActionResult, error) {
	if action.PlayerID != e.turn {
		return &game.ActionResult{Valid: false, Message: "not your turn"}, nil
	}
	p := e.players[e.activeIdx]

	var req struct {
		Action    string `json:"bet_action"` // bet, raise, see_cards
		Amount    int64  `json:"amount"`
	}
	json.Unmarshal(action.Data, &req)

	switch req.Action {
	case "bet", "raise":
		amount := e.currentBet
		if req.Action == "raise" {
			amount = req.Amount
			if amount <= e.currentBet {
				return &game.ActionResult{Valid: false, Message: "raise must be > current bet"}, nil
			}
			e.currentBet = amount
		}
		if p.SeenCards {
			amount *= 2 // 明牌加倍
		}
		if amount > p.Stack {
			amount = p.Stack
		}
		p.Stack -= amount
		p.Bet += amount
		e.pot += amount
	case "see_cards":
		p.SeenCards = true
	}

	return e.nextTurn()
}

func (e *Engine) handleFold(action game.Action) (*game.ActionResult, error) {
	if action.PlayerID != e.turn {
		return &game.ActionResult{Valid: false, Message: "not your turn"}, nil
	}
	e.players[e.activeIdx].Folded = true

	active := e.activePlayers()
	if len(active) == 1 {
		return e.finishGame(active[0].ID)
	}

	return e.nextTurn()
}

// Compare: 比牌
func (e *Engine) handleCompare(action game.Action) (*game.ActionResult, error) {
	if action.PlayerID != e.turn {
		return &game.ActionResult{Valid: false, Message: "not your turn"}, nil
	}

	var req struct {
		Target string `json:"target"` // 要比谁的牌
	}
	json.Unmarshal(action.Data, &req)

	targetIdx := -1
	for i, p := range e.players {
		if p.ID == req.Target && !p.Folded {
			targetIdx = i
			break
		}
	}
	if targetIdx < 0 {
		return &game.ActionResult{Valid: false, Message: "invalid target"}, nil
	}

	// 比牌
	me := e.players[e.activeIdx]
	them := e.players[targetIdx]
	myRank := evalHand(me.Hand)
	theirRank := evalHand(them.Hand)

	if myRank >= theirRank {
		// 我赢，对方出局
		them.Folded = true
	} else {
		me.Folded = true
	}

	active := e.activePlayers()
	if len(active) == 1 {
		return e.finishGame(active[0].ID)
	}

	return e.nextTurn()
}

func (e *Engine) nextTurn() (*game.ActionResult, error) {
	n := len(e.players)
	for i := 1; i <= n; i++ {
		e.activeIdx = (e.activeIdx + 1) % n
		if !e.players[e.activeIdx].Folded {
			e.turn = e.players[e.activeIdx].ID
			break
		}
	}
	e.round++
	return &game.ActionResult{
		Valid:    true,
		NextTurn: e.turn,
		Data:     jsonMarshal(map[string]interface{}{"pot": e.pot, "current_bet": e.currentBet}),
	}, nil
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

// ─── State ───

func (e *Engine) GetPublicState() json.RawMessage {
	ps := make([]map[string]interface{}, len(e.players))
	for i, p := range e.players {
		ps[i] = map[string]interface{}{
			"id":        p.ID,
			"stack":     p.Stack,
			"folded":    p.Folded,
			"seen_cards": p.SeenCards,
		}
	}
	return jsonMarshal(map[string]interface{}{
		"pot":         e.pot,
		"current_bet": e.currentBet,
		"players":     ps,
		"turn":        e.turn,
	})
}

func (e *Engine) GetSelfState(playerID string) json.RawMessage {
	for _, p := range e.players {
		if p.ID == playerID {
			return jsonMarshal(map[string]interface{}{
				"hand":  p.Hand.Strings(),
				"stack": p.Stack,
				"seen":  p.SeenCards,
			})
		}
	}
	return nil
}

func (e *Engine) IsGameOver() bool { return e.phase == game.PhaseResult }

func (e *Engine) GetResult() *game.GameResult {
	r := &game.GameResult{Scores: make(map[string]int64)}
	for _, p := range e.players {
		r.Scores[p.ID] = p.Stack - 1000
	}
	return r
}

func (e *Engine) AIDecide(playerID string) (game.Action, error) {
	sd, _ := json.Marshal(map[string]interface{}{"bet_action": "bet"})
	return game.Action{Type: game.ActionBet, PlayerID: playerID, Data: sd}, nil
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

// 牌型判断
func evalHand(cards game.Cards) HandRank {
	if len(cards) != 3 {
		return RankHighCard
	}
	r0, r1, r2 := cards[0].Rank, cards[1].Rank, cards[2].Rank

	isTriple := r0 == r1 && r1 == r2
	isSameSuit := cards[0].Suit == cards[1].Suit && cards[1].Suit == cards[2].Suit

	ranks := []int{int(r0), int(r1), int(r2)}
	sort.Ints(ranks)
	isStraight := ranks[2]-ranks[1] == 1 && ranks[1]-ranks[0] == 1
	// A23 也算顺
	isA23 := ranks[0] == int(game.Rank3) && ranks[1] == int(game.Rank2) && ranks[2] == int(game.RankA)
	if isA23 {
		isStraight = true
	}

	if isTriple {
		if r0 == game.RankA {
			return RankTripleA
		}
		return RankTriple
	}
	if isStraight && isSameSuit {
		return RankStraightFlush
	}
	if isSameSuit {
		return RankFlush
	}
	if isStraight {
		return RankStraight
	}
	if r0 == r1 || r1 == r2 || r0 == r2 {
		return RankPair
	}
	return RankHighCard
}

func jsonMarshal(v interface{}) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}
