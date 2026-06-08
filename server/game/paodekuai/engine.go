package paodekuai

import (
	"encoding/json"
	"errors"
	"math/rand"
	"sort"

	"nakama-card-game/server/game"
)

// ─── 跑得快引擎 ───

type Engine struct {
	players        []string
	phase          game.Phase
	turnIdx        int
	playerCards    map[string]game.Cards
	config         game.GameConfig
	bombMultiplier int64 // 炸弹倍率

	gameOver bool
	result   *game.GameResult
}

func New() game.Game {
	return &Engine{
		playerCards:    make(map[string]game.Cards),
		phase:          game.PhaseWaiting,
		bombMultiplier: 1,
	}
}

func (e *Engine) GameType() string { return "paodekuai" }
func (e *Engine) MinPlayers() int  { return 3 }
func (e *Engine) MaxPlayers() int  { return 3 }

func (e *Engine) Init(players []string, config game.GameConfig) error {
	if len(players) != 3 {
		return errors.New("paodekuai requires exactly 3 players")
	}
	e.players = make([]string, len(players))
	copy(e.players, players)
	e.config = config
	e.turnIdx = 0
	e.phase = game.PhaseWaiting
	e.gameOver = false
	e.bombMultiplier = 1
	e.playerCards = make(map[string]game.Cards)
	return nil
}

func (e *Engine) DealCards() error {
	// 48 张牌：去掉所有 3，无王；共 4 种花色，每种从 4 到 2
	deck := make(game.Cards, 0)
	suits := []game.Suit{game.Spade, game.Heart, game.Club, game.Diamond}
	for _, suit := range suits {
		for rank := game.Rank4; rank <= game.Rank2; rank++ {
			deck = append(deck, game.NewCard(suit, rank))
		}
	}
	rand.Shuffle(len(deck), func(i, j int) { deck[i], deck[j] = deck[j], deck[i] })

	cardsPerPlayer := len(deck) / len(e.players) // 16
	for i, pid := range e.players {
		hand := make(game.Cards, cardsPerPlayer)
		copy(hand, deck[i*cardsPerPlayer:(i+1)*cardsPerPlayer])
		sort.Sort(hand)
		e.playerCards[pid] = hand
	}
	// 先手为持有 ♠4 的玩家
	e.turnIdx = 0
	for i, pid := range e.players {
		for _, c := range e.playerCards[pid] {
			if c.Suit == game.Spade && c.Rank == game.Rank4 {
				e.turnIdx = i
				break
			}
		}
	}
	e.phase = game.PhasePlaying
	return nil
}

// isBomb 检查是否为炸弹（四张同点数的牌）
func isBomb(cards game.Cards) bool {
	if len(cards) != 4 {
		return false
	}
	r := cards[0].Rank
	for _, c := range cards[1:] {
		if c.Rank != r {
			return false
		}
	}
	return true
}

func (e *Engine) HandleAction(action game.Action) (*game.ActionResult, error) {
	if e.phase != game.PhasePlaying {
		return &game.ActionResult{Valid: false, Message: "not in playing phase"}, nil
	}
	// 只有当前回合玩家可以行动
	if action.PlayerID != e.currentTurn() {
		return &game.ActionResult{Valid: false, Message: "not your turn"}, nil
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
		// 移除打出的牌
		newHand := removeCards(hand, cards)
		if len(newHand) == len(hand) {
			return &game.ActionResult{Valid: false, Message: "cards not in hand"}, nil
		}
		e.playerCards[action.PlayerID] = newHand
		sort.Sort(newHand)

		// 炸弹加成
		if isBomb(cards) {
			e.bombMultiplier *= 2
		}

		// 检查胜利
		if len(newHand) == 0 {
			e.phase = game.PhaseResult
			e.gameOver = true
			losers := make([]string, 0, len(e.players)-1)
			for _, p := range e.players {
				if p != action.PlayerID {
					losers = append(losers, p)
				}
			}
			scores := map[string]int64{}
			score := e.config.BaseScore * e.bombMultiplier
			scores[action.PlayerID] = score
			for _, l := range losers {
				rem := len(e.playerCards[l])
				scores[l] = -e.config.BaseScore * int64(rem) * e.bombMultiplier
			}
			e.result = &game.GameResult{
				Winners: []string{action.PlayerID},
				Losers:  losers,
				Scores:  scores,
			}
			return &game.ActionResult{Valid: true, NextTurn: "", GameOver: true}, nil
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
			"hand": e.playerCards[playerID],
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

	// 对手快赢时优先出炸弹
	danger := false
	for _, pid := range e.players {
		if pid != playerID && len(e.playerCards[pid]) <= 2 {
			danger = true
			break
		}
	}
	if danger {
		// 统计手牌同点数
		cnt := map[game.Rank]int{}
		for _, c := range hand {
			cnt[c.Rank]++
		}
		for rank, n := range cnt {
			if n == 4 {
				bomb := make(game.Cards, 0, 4)
				for _, c := range hand {
					if c.Rank == rank {
						bomb = append(bomb, c)
					}
				}
				payload, _ := json.Marshal(bomb)
				return game.Action{
					Type:     game.ActionPlayCards,
					PlayerID: playerID,
					Data:     json.RawMessage(payload),
				}, nil
			}
		}
	}

	// 否则出最大的一张牌
	// 手牌已排序，最后一张最大
	high := hand[len(hand)-1]
	payload, _ := json.Marshal(game.Cards{high})
	return game.Action{
		Type:     game.ActionPlayCards,
		PlayerID: playerID,
		Data:     json.RawMessage(payload),
	}, nil
}

// removeCards 从手牌中移除指定牌张（不考虑排序）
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
