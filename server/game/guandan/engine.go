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
	players        []string
	partner        map[string]string // 搭档关系 (P0↔P2, P1↔P3)
	phase          game.Phase
	turnIdx        int
	playerCards    map[string]game.Cards
	config         game.GameConfig
	bombMultiplier int64 // 炸弹倍率

	// 记录上一局的输赢，用于贡牌逻辑
	lastLoser  string
	lastWinner string

	gameOver bool
	result   *game.GameResult
}

func New() game.Game {
	return &Engine{
		playerCards:    make(map[string]game.Cards),
		partner:        make(map[string]string),
		phase:          game.PhaseWaiting,
		bombMultiplier: 1,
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
	e.bombMultiplier = 1
	e.playerCards = make(map[string]game.Cards)
	e.lastLoser = ""
	e.lastWinner = ""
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

// isFourJokerBomb 检测四张全是王（天王炸弹），不计点数是否相同。
func isFourJokerBomb(cards game.Cards) bool {
	if len(cards) != 4 {
		return false
	}
	for _, c := range cards {
		if c.Suit != game.Joker {
			return false
		}
	}
	return true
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

		// 炸弹加成
		if isBomb(cards) || isFourJokerBomb(cards) {
			e.bombMultiplier *= 2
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
			score := e.config.BaseScore * e.bombMultiplier
			for _, w := range winners {
				scores[w] = score
			}
			e.phase = game.PhaseResult
			e.gameOver = true
			e.result = &game.GameResult{Winners: winners, Losers: losers, Scores: scores}

			// 记录输赢，供下一局贡牌使用
			e.lastWinner = pid
			if len(losers) > 0 {
				e.lastLoser = losers[0]
			}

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

// cardGreater 比较两张卡牌的绝对大小，先比点数，再比花色（Spade > Heart > Club > Diamond）。
func cardGreater(a, b game.Card) bool {
	if int(a.Rank) != int(b.Rank) {
		return int(a.Rank) > int(b.Rank)
	}
	return int(a.Suit) > int(b.Suit)
}

// GongCard 返回贡牌的详细信息。
// fromPlayer 为上局输家中需要进贡的玩家，
// toPlayer  为上局赢家（受贡者），
// card      为进贡的牌（进贡方手牌中最大的一张），
// hasGong   为 toPlayer 手中是否有更大的牌可用于还贡，若没有则无法还贡。
func (e *Engine) GongCard() (fromPlayer, toPlayer string, card game.Card, hasGong bool, err error) {
	if e.lastLoser == "" {
		return "", "", game.Card{}, false, errors.New("gong not implemented: no recent loser")
	}
	fromPlayer = e.lastLoser
	toPlayer = e.lastWinner

	fromHand := e.playerCards[fromPlayer]
	if len(fromHand) == 0 {
		return "", "", game.Card{}, false, errors.New("gong: no hand for loser")
	}

	// 进贡方必须拿出自己手中最大的一张牌
	offer := fromHand[len(fromHand)-1]

	toHand := e.playerCards[toPlayer]
	found := false
	for _, c := range toHand {
		if cardGreater(c, offer) {
			found = true
			break
		}
	}

	return fromPlayer, toPlayer, offer, found, nil
}

// AntiGong 判断是否触发抗贡规则：受贡方手中有两张或以上王。
func (e *Engine) AntiGong() (bool, error) {
	if e.lastWinner == "" {
		return false, errors.New("anti-gong: no recent winner")
	}
	toHand := e.playerCards[e.lastWinner]
	count := 0
	for _, c := range toHand {
		if c.Suit == game.Joker {
			count++
		}
	}
	return count >= 2, nil
}

// FengRenPei 返回可作为“逢人配”的牌及是否存在。
func (e *Engine) FengRenPei() (card game.Card, has bool) {
	return game.Card{}, false
}
