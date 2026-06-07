package guandan

import (
	"encoding/json"
	"errors"
	"math/rand"
	"sort"

	"nakama-card-game/server/game"
)

// ─── 掼蛋引擎 ───

type Engine struct {
	players     []string
	partner     map[string]string // 搭档关系 (P0↔P2, P1↔P3)
	phase       game.Phase
	turnIdx     int
	playerCards map[string]game.Cards
	config      game.GameConfig

	bombBonus int64 // 累计炸弹加成分数

	gameOver bool
	result   *game.GameResult
}

func New() game.Game {
	return &Engine{
		playerCards: make(map[string]game.Cards),
		partner:     make(map[string]string),
		phase:       game.PhaseWaiting,
		bombBonus:   0,
	}
}

func (e *Engine) GameType() string { return "guandan" }
func (e *Engine) MinPlayers() int  { return 4 }
func (e *Engine) MaxPlayers() int  { return 4 }

func (e *Engine) Init(players []string, config game.GameConfig) error {
	if len(players) != 4 {
		return errors.New("guandan requires exactly 4 players")
	}
	e.players = make([]string, len(players))
	copy(e.players, players)
	// 固定搭档
	e.partner[players[0]] = players[2]
	e.partner[players[2]] = players[0]
	e.partner[players[1]] = players[3]
	e.partner[players[3]] = players[1]

	e.config = config
	e.turnIdx = 0
	e.phase = game.PhaseWaiting
	e.gameOver = false
	e.bombBonus = 0
	e.playerCards = make(map[string]game.Cards)
	return nil
}

// Partner 返回指定玩家的搭档。
func (e *Engine) Partner(playerID string) (string, error) {
	p, ok := e.partner[playerID]
	if !ok {
		return "", errors.New("player not found")
	}
	return p, nil
}

func (e *Engine) DealCards() error {
	deck := make(game.Cards, 0)
	for d := 0; d < 2; d++ {
		for suit := game.Spade; suit <= game.Club; suit++ {
			for rank := game.Rank3; rank <= game.Rank2; rank++ {
				deck = append(deck, game.NewCard(suit, rank))
			}
		}
		// 每副牌包含一张小王和一张大王
		deck = append(deck, game.NewCard(game.Joker, game.RankSmallJoker))
		deck = append(deck, game.NewCard(game.Joker, game.RankBigJoker))
	}
	rand.Shuffle(len(deck), func(i, j int) { deck[i], deck[j] = deck[j], deck[i] })

	cardsPerPlayer := 27
	for i, pid := range e.players {
		hand := make(game.Cards, cardsPerPlayer)
		copy(hand, deck[i*cardsPerPlayer:(i+1)*cardsPerPlayer])
		sort.Sort(hand)
		e.playerCards[pid] = hand
	}
	// 先手为持有♠3的玩家
	e.turnIdx = 0
	for i, pid := range e.players {
		for _, c := range e.playerCards[pid] {
			if c.Suit == game.Spade && c.Rank == game.Rank3 {
				e.turnIdx = i
				break
			}
		}
	}
	e.phase = game.PhasePlaying
	return nil
}

// rankOrder 定义掼蛋牌点数顺序（用于判断顺子）
var guandanRankOrder = map[game.Rank]int{
	game.Rank3:  3,
	game.Rank4:  4,
	game.Rank5:  5,
	game.Rank6:  6,
	game.Rank7:  7,
	game.Rank8:  8,
	game.Rank9:  9,
	game.Rank10: 10,
	game.RankJ:  11,
	game.RankQ:  12,
	game.RankK:  13,
	game.RankA:  14,
	game.Rank2:  15,
}

// isStraightFlush 检测是否为同花顺
func isStraightFlush(cards game.Cards) bool {
	if len(cards) != 5 {
		return false
	}
	suit := cards[0].Suit
	for _, c := range cards[1:] {
		if c.Suit != suit {
			return false
		}
	}
	ranks := make([]int, len(cards))
	for i, c := range cards {
		v, ok := guandanRankOrder[c.Rank]
		if !ok {
			return false
		}
		ranks[i] = v
	}
	sort.Ints(ranks)
	for i := 1; i < len(ranks); i++ {
		if ranks[i] != ranks[i-1]+1 {
			return false
		}
	}
	return true
}

// getBombBonus 根据出牌类型返回炸弹加成分数
func getBombBonus(cards game.Cards) int64 {
	if len(cards) == 4 {
		// 4 王（四张鬼牌）
		allJoker := true
		for _, c := range cards {
			if c.Suit != game.Joker {
				allJoker = false
				break
			}
		}
		if allJoker {
			return 4
		}
		// 4 炸（四张点数相同）
		r := cards[0].Rank
		same := true
		for _, c := range cards[1:] {
			if c.Rank != r {
				same = false
				break
			}
		}
		if same {
			return 1
		}
		return 0
	}
	if len(cards) == 5 {
		// 同花顺
		if isStraightFlush(cards) {
			return 3
		}
		// 5 炸（五张点数相同）
		r := cards[0].Rank
		same := true
		for _, c := range cards[1:] {
			if c.Rank != r {
				same = false
				break
			}
		}
		if same {
			return 2
		}
	}
	return 0
}

func (e *Engine) HandleAction(action game.Action) (*game.ActionResult, error) {
	if e.phase != game.PhasePlaying {
		return &game.ActionResult{Valid: false, Message: "not in playing phase"}, nil
	}
	if action.Type == game.ActionPlayCards {
		var cards game.Cards
		if err := json.Unmarshal(action.Data, &cards); err != nil {
			return &game.ActionResult{Valid: false, Message: "invalid card data"}, nil
		}
		hand, ok := e.playerCards[action.PlayerID]
		if !ok {
			return &game.ActionResult{Valid: false, Message: "player not found"}, nil
		}
		newHand := removeCards(hand, cards)
		if len(newHand) == len(hand) {
			return &game.ActionResult{Valid: false, Message: "cards not in hand"}, nil
		}
		e.playerCards[action.PlayerID] = newHand
		sort.Sort(newHand)

		// 炸弹加分
		bonus := getBombBonus(cards)
		if bonus > 0 {
			e.bombBonus += bonus
		}

		if len(newHand) == 0 {
			// 一方打完，队伍获胜
			pid := action.PlayerID
			partner := e.partner[pid]
			winners := []string{pid, partner}
			losers := make([]string, 0)
			for _, p := range e.players {
				if p != pid && p != partner {
					losers = append(losers, p)
				}
			}
			scores := map[string]int64{}
			score := e.config.BaseScore + e.bombBonus
			for _, w := range winners {
				scores[w] = score
			}
			e.phase = game.PhaseResult
			e.gameOver = true
			e.result = &game.GameResult{Winners: winners, Losers: losers, Scores: scores}
			return &game.ActionResult{Valid: true, GameOver: true}, nil
		}
		e.turnIdx = (e.turnIdx + 1) % len(e.players)
		return &game.ActionResult{Valid: true, NextTurn: e.currentTurn()}, nil
	}
	if action.Type == game.ActionPass {
		e.turnIdx = (e.turnIdx + 1) % len(e.players)
		return &game.ActionResult{Valid: true, NextTurn: e.currentTurn()}, nil
	}
	return &game.ActionResult{Valid: false, Message: "invalid action"}, nil
}

func (e *Engine) currentTurn() string {
	if e.turnIdx < len(e.players) {
		return e.players[e.turnIdx]
	}
	return ""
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
			"hand":    e.playerCards[playerID],
			"partner": e.partner[playerID],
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
	if len(hand) == 0 {
		return game.Action{Type: game.ActionPass, PlayerID: playerID}, nil
	}
	payload, _ := json.Marshal(game.Cards{hand[0]})
	return game.Action{
		Type:     game.ActionPlayCards,
		PlayerID: playerID,
		Data:     json.RawMessage(payload),
	}, nil
}

func removeCards(hand, out game.Cards) game.Cards {
	cp := make(game.Cards, len(hand))
	copy(cp, hand)
	for _, o := range out {
		for i, c := range cp {
			if c.Equals(o) {
				cp = append(cp[:i], cp[i+1:]...)
				break
			}
		}
	}
	return cp
}

// GongCard returns the gong card details if any.
// It returns fromPlayer (the player who offers), toPlayer (the receiver),
// the card, hasGong (true if a gong is required), and err if something is wrong.
func (e *Engine) GongCard() (fromPlayer, toPlayer string, card game.Card, hasGong bool, err error) {
	return "", "", game.Card{}, false, errors.New("gong not implemented")
}

// AntiGong returns whether the anti‑gong rule applies at the start of a round.
// When true, the Gong stage is skipped because the receiver holds two Jokers.
func (e *Engine) AntiGong() (bool, error) {
	return false, errors.New("anti-gong not implemented")
}

// FengRenPei 返回红心2作为“逢人配”，可用于代替任意牌。
func (e *Engine) FengRenPei() (card game.Card, has bool) {
	for _, pid := range e.players {
		for _, c := range e.playerCards[pid] {
			if c.Suit == game.Heart && c.Rank == game.Rank2 {
				return c, true
			}
		}
	}
	return game.Card{}, false
}
