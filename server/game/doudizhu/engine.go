package doudizhu

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"sort"

	"nakama-card-game/server/game"
)

// ─── 常量 ───

const (
	MinPlayers = 3
	MaxPlayers = 3
	TotalCards = 54
	HandSize   = 17
	BottomSize = 3
)

// ─── 牌型 ───

type HandType int

const (
	TypeInvalid HandType = iota
	TypeSingle
	TypePair
	TypeTriple
	TypeTriplePlusOne
	TypeTriplePlusTwo
	TypeStraight          // 顺子(≥5)
	TypeConsecutivePairs  // 连对(≥3对)
	TypeAirplane          // 飞机不带
	TypeAirplaneWithWings // 飞机带翅膀
	TypeBomb              // 炸弹(4张同点)
	TypeRocket            // 火箭(双王)
)

func (ht HandType) String() string {
	return [...]string{
		"invalid", "single", "pair", "triple",
		"triple+1", "triple+2", "straight", "consecutive_pairs",
		"airplane", "airplane+wings", "bomb", "rocket",
	}[ht]
}

type PlayedCards struct {
	Type  HandType  `json:"type"`
	Cards game.Cards `json:"cards"`
}

// ─── 斗地主引擎 ───

type Engine struct {
	players          []string
	hands            map[string]game.Cards
	deck             game.Cards
	bottomCards      game.Cards
	landlord         string
	turn             string
	lastPlay         *PlayedCards
	lastPlayer       string
	passCount        int
	phase            game.Phase
	baseScore        int64
	scores           map[string]int64
	bids             map[string]int
	currentBid       int
	bidWinner        string
	seenBids         int
	config           game.GameConfig
	// 加倍相关
	doublingCount     int
	doubleMultiplier  map[string]int
	farmerPlayed      bool
	landLordPlayCount int
}

func New() *Engine {
	return &Engine{
		hands:  make(map[string]game.Cards),
		scores: make(map[string]int64),
		bids:   make(map[string]int),
	}
}

// ─── Game 接口实现 ───

func (e *Engine) GameType() string  { return "doudizhu" }
func (e *Engine) MinPlayers() int   { return MinPlayers }
func (e *Engine) MaxPlayers() int   { return MaxPlayers }

func (e *Engine) Init(players []string, config game.GameConfig) error {
	if len(players) < MinPlayers {
		return fmt.Errorf("doudizhu requires %d players, got %d", MinPlayers, len(players))
	}
	e.players = players[:MinPlayers]
	e.config = config
	e.baseScore = config.BaseScore
	if e.baseScore <= 0 {
		e.baseScore = 1
	}
	for _, p := range e.players {
		e.scores[p] = 0
		e.bids[p] = 0
	}
	e.phase = game.PhaseDealing
	return nil
}

func (e *Engine) DealCards() error {
	e.deck = buildDeck()
	rand.Shuffle(len(e.deck), func(i, j int) {
		e.deck[i], e.deck[j] = e.deck[j], e.deck[i]
	})

	e.hands[e.players[0]] = make(game.Cards, HandSize)
	e.hands[e.players[1]] = make(game.Cards, HandSize)
	e.hands[e.players[2]] = make(game.Cards, HandSize)

	copy(e.hands[e.players[0]], e.deck[0:HandSize])
	copy(e.hands[e.players[1]], e.deck[HandSize:2*HandSize])
	copy(e.hands[e.players[2]], e.deck[2*HandSize:3*HandSize])
	e.bottomCards = make(game.Cards, BottomSize)
	copy(e.bottomCards, e.deck[3*HandSize:])

	// 排序手牌
	for _, p := range e.players {
		sort.Sort(e.hands[p])
	}

	// 随机选一个开始叫地主
	e.turn = e.players[rand.Intn(3)]
	e.phase = game.PhaseBidding
	e.currentBid = 0
	e.seenBids = 0
	return nil
}

func (e *Engine) HandleAction(action game.Action) (*game.ActionResult, error) {
	switch action.Type {
	case game.ActionBid:
		return e.handleBid(action)
	case game.ActionPlayCards:
		return e.handlePlayCards(action)
	case game.ActionPass:
		return e.handlePass(action)
	case game.ActionReady:
		return e.handleReady(action)
	case "double":
		return e.handleDouble(action)
	default:
		return &game.ActionResult{Valid: false, Message: "unknown action type"}, nil
	}
}

// ─── 叫地主 ───

func (e *Engine) handleBid(action game.Action) (*game.ActionResult, error) {
	if e.phase != game.PhaseBidding {
		return &game.ActionResult{Valid: false, Message: "not in bidding phase"}, nil
	}
	if action.PlayerID != e.turn {
		return &game.ActionResult{Valid: false, Message: "not your turn to bid"}, nil
	}

	var bid struct {
		Score int `json:"score"` // 1,2,3 分；0 = 不叫
	}
	if err := json.Unmarshal(action.Data, &bid); err != nil {
		bid.Score = 0
	}

	if bid.Score < 0 || bid.Score > 3 {
		return &game.ActionResult{Valid: false, Message: "bid must be 0-3"}, nil
	}

	e.bids[action.PlayerID] = bid.Score
	e.seenBids++

	if bid.Score > e.currentBid {
		e.currentBid = bid.Score
		e.bidWinner = action.PlayerID
	}

	// 如果是最后一个叫牌的，且前面都没人叫，强制叫1分
	if e.seenBids >= 3 && e.currentBid == 0 {
		e.currentBid = 1
		e.bidWinner = action.PlayerID
		e.bids[action.PlayerID] = 1
	}

	// 三个人都叫完了
	if e.seenBids >= 3 {
		return e.finishBidding()
	}

	// 轮到下一个
	idx := playerIndex(e.players, action.PlayerID)
	e.turn = e.players[(idx+1)%3]

	return &game.ActionResult{
		Valid:    true,
		NextTurn: e.turn,
		Data:     jsonMarshal(map[string]interface{}{"bid": bid.Score, "current_bid": e.currentBid}),
	}, nil
}

func (e *Engine) finishBidding() (*game.ActionResult, error) {
	if e.currentBid == 0 {
		// 没人叫，重新发牌
		return &game.ActionResult{
			Valid:    true,
			Message:  "no one bid, redeal",
			NextTurn: "",
			Data:     jsonMarshal(map[string]interface{}{"action": "redeal"}),
		}, nil
	}

	e.landlord = e.bidWinner
	e.baseScore = int64(e.currentBid)

	// 地主拿底牌
	e.hands[e.landlord] = append(e.hands[e.landlord], e.bottomCards...)
	sort.Sort(e.hands[e.landlord])

	// 进入加倍阶段
	e.phase = game.Phase("doubling")
	e.turn = e.landlord
	e.doublingCount = 0
	e.doubleMultiplier = make(map[string]int)
	for _, p := range e.players {
		e.doubleMultiplier[p] = 1
	}

	return &game.ActionResult{
		Valid:    true,
		NextTurn: e.turn,
		Data: jsonMarshal(map[string]interface{}{
			"landlord":     e.landlord,
			"bottom_cards": e.bottomCards.Strings(),
			"base_score":   e.baseScore,
			"phase":        "doubling",
		}),
	}, nil
}

// ─── 加倍 ───

func (e *Engine) handleDouble(action game.Action) (*game.ActionResult, error) {
	if e.phase != "doubling" {
		return &game.ActionResult{Valid: false, Message: "not in doubling phase"}, nil
	}
	if action.PlayerID != e.turn {
		return &game.ActionResult{Valid: false, Message: "not your turn to double"}, nil
	}

	var req struct {
		Double bool `json:"double"`
	}
	if err := json.Unmarshal(action.Data, &req); err != nil {
		req.Double = false
	}

	if req.Double {
		e.doubleMultiplier[action.PlayerID] = 2
	} else {
		e.doubleMultiplier[action.PlayerID] = 1
	}
	e.doublingCount++

	updateData := map[string]interface{}{
		"player":  action.PlayerID,
		"doubled": req.Double,
	}

	if e.doublingCount >= 3 {
		// 结束加倍，进入出牌阶段
		e.phase = game.PhasePlaying
		e.turn = e.landlord
		e.lastPlay = nil
		e.passCount = 0
		e.farmerPlayed = false
		e.landLordPlayCount = 0
		updateData["phase"] = "playing"
		updateData["next_turn"] = e.turn
		return &game.ActionResult{
			Valid:    true,
			NextTurn: e.turn,
			Data:     jsonMarshal(updateData),
		}, nil
	}

	// 轮到下一个
	idx := playerIndex(e.players, action.PlayerID)
	e.turn = e.players[(idx+1)%3]
	return &game.ActionResult{
		Valid:    true,
		NextTurn: e.turn,
		Data:     jsonMarshal(updateData),
	}, nil
}

// ─── 出牌 ───

func (e *Engine) handlePlayCards(action game.Action) (*game.ActionResult, error) {
	if e.phase != game.PhasePlaying {
		return &game.ActionResult{Valid: false, Message: "not in playing phase"}, nil
	}
	if action.PlayerID != e.turn {
		return &game.ActionResult{Valid: false, Message: "not your turn"}, nil
	}

	var req struct {
		Cards []string `json:"cards"`
	}
	if err := json.Unmarshal(action.Data, &req); err != nil {
		return &game.ActionResult{Valid: false, Message: "invalid cards format"}, nil
	}

	// 将字符串转为 Card
	played, err := parseCards(req.Cards)
	if err != nil {
		return &game.ActionResult{Valid: false, Message: fmt.Sprintf("invalid cards: %v", err)}, nil
	}

	// 检查手牌中是否有这些牌
	hand := e.hands[action.PlayerID]
	remaining, ok := removeCards(hand, played)
	if !ok {
		return &game.ActionResult{Valid: false, Message: "cards not in hand"}, nil
	}

	// 判断牌型
	handType := classify(played)
	if handType == TypeInvalid {
		return &game.ActionResult{Valid: false, Message: "invalid card combination"}, nil
	}

	// 如果不是新一轮出牌，必须能压过上家
	if e.lastPlay != nil && e.lastPlayer != action.PlayerID {
		if !canBeat(played, handType, e.lastPlay.Cards, e.lastPlay.Type) {
			return &game.ActionResult{Valid: false, Message: "cannot beat the last play"}, nil
		}
	}

	// 有效出牌
	e.hands[action.PlayerID] = remaining
	e.lastPlay = &PlayedCards{Type: handType, Cards: played}
	e.lastPlayer = action.PlayerID
	e.passCount = 0

	// 春天相关统计
	if action.PlayerID != e.landlord {
		e.farmerPlayed = true
	} else {
		e.landLordPlayCount++
	}

	// 检查是否获胜
	if len(remaining) == 0 {
		return e.finishGame(action.PlayerID)
	}

	// 下一个
	idx := playerIndex(e.players, action.PlayerID)
	e.turn = e.players[(idx+1)%3]

	return &game.ActionResult{
		Valid:    true,
		NextTurn: e.turn,
		Data: jsonMarshal(map[string]interface{}{
			"played": played.Strings(),
			"type":   handType.String(),
			"remain": len(remaining),
		}),
	}, nil
}

// ─── 过牌 ───

func (e *Engine) handlePass(action game.Action) (*game.ActionResult, error) {
	if e.phase != game.PhasePlaying {
		return &game.ActionResult{Valid: false, Message: "not in playing phase"}, nil
	}
	if action.PlayerID != e.turn {
		return &game.ActionResult{Valid: false, Message: "not your turn"}, nil
	}
	// 新一轮出牌必须出牌，不能 pass
	if e.lastPlay == nil || e.lastPlayer == action.PlayerID {
		return &game.ActionResult{Valid: false, Message: "must play, this is a new round"}, nil
	}

	e.passCount++
	idx := playerIndex(e.players, action.PlayerID)
	e.turn = e.players[(idx+1)%3]

	// 两 pass 开启新一轮
	if e.passCount >= 2 {
		e.lastPlay = nil
		e.lastPlayer = ""
		e.passCount = 0
	}

	return &game.ActionResult{
		Valid:    true,
		NextTurn: e.turn,
		Data:     jsonMarshal(map[string]interface{}{"action": "pass"}),
	}, nil
}

// ─── Ready / 下一局 ───

func (e *Engine) handleReady(action game.Action) (*game.ActionResult, error) {
	return &game.ActionResult{
		Valid:    true,
		GameOver: false,
		Data:     jsonMarshal(map[string]interface{}{"action": "ready", "player": action.PlayerID}),
	}, nil
}

// ─── 游戏结束 ───

func (e *Engine) finishGame(winner string) (*game.ActionResult, error) {
	e.phase = game.PhaseResult
	isLandlord := winner == e.landlord

	// 春天 / 反春天 条件
	springMult := 1
	if isLandlord && !e.farmerPlayed {
		springMult = 2 // 春天
	} else if !isLandlord && e.landLordPlayCount <= 1 {
		springMult = 2 // 反春天
	}

	// 计算分数
	for _, p := range e.players {
		mult := 1
		if v, ok := e.doubleMultiplier[p]; ok {
			mult = v
		}
		factor := int64(mult * springMult)

		var s int64
		if isLandlord {
			if p == e.landlord {
				s = 2 * e.baseScore
			} else {
				s = -1 * e.baseScore
			}
		} else {
			if p == e.landlord {
				s = -2 * e.baseScore
			} else {
				s = 1 * e.baseScore
			}
		}
		e.scores[p] = s * factor
	}

	// 获胜方 / 失败方
	winners := []string{}
	losers := []string{}
	if isLandlord {
		winners = append(winners, e.landlord)
		for _, p := range e.players {
			if p != e.landlord {
				losers = append(losers, p)
			}
		}
	} else {
		for _, p := range e.players {
			if p != e.landlord {
				winners = append(winners, p)
			}
		}
		losers = append(losers, e.landlord)
	}

	return &game.ActionResult{
		Valid:    true,
		GameOver: true,
		Data: jsonMarshal(map[string]interface{}{
			"is_landlord_win": isLandlord,
			"landlord":        e.landlord,
			"scores":          e.scores,
			"winners":         winners,
			"losers":          losers,
			"spring":          springMult,
		}),
	}, nil
}

// ─── 状态查询 ───

func (e *Engine) GetPublicState() json.RawMessage {
	remain := make(map[string]int)
	for _, p := range e.players {
		remain[p] = len(e.hands[p])
	}

	state := map[string]interface{}{
		"phase":        string(e.phase),
		"turn":         e.turn,
		"remain":       remain,
		"landlord":     e.landlord,
		"base_score":   e.baseScore,
		"bottom_cards": e.bottomCards.Strings(),
		"last_play":    nil,
		"players":      e.players,
	}
	if e.lastPlay != nil {
		state["last_play"] = map[string]interface{}{
			"player": e.lastPlayer,
			"type":   e.lastPlay.Type.String(),
			"cards":  e.lastPlay.Cards.Strings(),
		}
	}
	return jsonMarshal(state)
}

func (e *Engine) GetSelfState(playerID string) json.RawMessage {
	return jsonMarshal(map[string]interface{}{
		"hand":  e.hands[playerID].Strings(),
		"score": e.scores[playerID],
	})
}

func (e *Engine) IsGameOver() bool { return e.phase == game.PhaseResult }

func (e *Engine) GetResult() *game.GameResult {
	result := &game.GameResult{
		Scores: e.scores,
	}
	isLandlordWin := false
	if e.landlord != "" {
		for _, p := range e.players {
			if len(e.hands[p]) == 0 {
				isLandlordWin = p == e.landlord
				break
			}
		}
	}
	if isLandlordWin {
		result.Winners = []string{e.landlord}
		for _, p := range e.players {
			if p != e.landlord {
				result.Losers = append(result.Losers, p)
			}
		}
	} else {
		for _, p := range e.players {
			if p != e.landlord {
				result.Winners = append(result.Winners, p)
			}
		}
		result.Losers = []string{e.landlord}
	}
	return result
}

// ─── AI ───

func (e *Engine) AIDecide(playerID string) (game.Action, error) {
	hand := e.hands[playerID]
	if e.phase == game.PhaseBidding {
		score := aiBidScore(hand)
		sd, _ := json.Marshal(map[string]int{"score": score})
		return game.Action{Type: game.ActionBid, PlayerID: playerID, Data: sd}, nil
	}

	// 加倍阶段 AI 简单返回不叫或叫？暂时允许简单不加倍
	if string(e.phase) == "doubling" {
		// 简单实现：AI 总是不加倍
		sd, _ := json.Marshal(map[string]bool{"double": false})
		return game.Action{Type: "double", PlayerID: playerID, Data: sd}, nil
	}

	// Playing phase
	if e.lastPlay == nil || e.lastPlayer == playerID {
		// 新一轮，选最优牌型出
		best := findLeadPlay(hand)
		sd, _ := json.Marshal(map[string][]string{"cards": best.Strings()})
		return game.Action{Type: game.ActionPlayCards, PlayerID: playerID, Data: sd}, nil
	}

	// 尝试找到能压的最小牌
	best := findBestPlay(hand, e.lastPlay)
	if best != nil {
		sd, _ := json.Marshal(map[string][]string{"cards": best.Strings()})
		return game.Action{Type: game.ActionPlayCards, PlayerID: playerID, Data: sd}, nil
	}

	return game.Action{Type: game.ActionPass, PlayerID: playerID}, nil
}

// ─── 辅助函数 ───

func buildDeck() game.Cards {
	d := make(game.Cards, 0, TotalCards)
	for s := game.Spade; s <= game.Club; s++ {
		for r := game.Rank3; r <= game.Rank2; r++ {
			d = append(d, game.NewCard(s, r))
		}
	}
	d = append(d, game.NewCard(game.Joker, game.RankSmallJoker))
	d = append(d, game.NewCard(game.Joker, game.RankBigJoker))
	return d
}

func playerIndex(players []string, id string) int {
	for i, p := range players {
		if p == id {
			return i
		}
	}
	return -1
}

func parseCards(strs []string) (game.Cards, error) {
	cards := make(game.Cards, len(strs))
	for i, s := range strs {
		c, err := parseOneCard(s)
		if err != nil {
			return nil, err
		}
		cards[i] = c
	}
	return cards, nil
}

func parseOneCard(s string) (game.Card, error) {
	if s == "SJ" {
		return game.NewCard(game.Joker, game.RankSmallJoker), nil
	}
	if s == "BJ" {
		return game.NewCard(game.Joker, game.RankBigJoker), nil
	}
	if len(s) < 2 {
		return game.Card{}, fmt.Errorf("bad card: %s", s)
	}
	var suit game.Suit
	switch s[0] {
	case 'S':
		suit = game.Spade
	case 'H':
		suit = game.Heart
	case 'D':
		suit = game.Diamond
	case 'C':
		suit = game.Club
	default:
		return game.Card{}, fmt.Errorf("bad suit: %c", s[0])
	}
	rankStr := s[1:]
	var rank game.Rank
	switch rankStr {
	case "3":
		rank = game.Rank3
	case "4":
		rank = game.Rank4
	case "5":
		rank = game.Rank5
	case "6":
		rank = game.Rank6
	case "7":
		rank = game.Rank7
	case "8":
		rank = game.Rank8
	case "9":
		rank = game.Rank9
	case "10":
		rank = game.Rank10
	case "J":
		rank = game.RankJ
	case "Q":
		rank = game.RankQ
	case "K":
		rank = game.RankK
	case "A":
		rank = game.RankA
	case "2":
		rank = game.Rank2
	default:
		return game.Card{}, fmt.Errorf("bad rank: %s", rankStr)
	}
	return game.NewCard(suit, rank), nil
}

func removeCards(hand, toRemove game.Cards) (game.Cards, bool) {
	counts := make(map[string]int)
	for _, c := range hand {
		s := c.String()
		counts[s]++
	}
	for _, c := range toRemove {
		s := c.String()
		if counts[s] == 0 {
			return nil, false
		}
		counts[s]--
	}
	result := make(game.Cards, 0, len(hand)-len(toRemove))
	for _, c := range hand {
		s := c.String()
		if counts[s] > 0 {
			result = append(result, c)
			counts[s]--
		}
	}
	return result, true
}

// ─── 牌型判断 ───

func classify(cards game.Cards) HandType {
	n := len(cards)

	// 火箭
	if n == 2 && cards[0].Rank == game.RankSmallJoker && cards[1].Rank == game.RankBigJoker {
		return TypeRocket
	}

	rankCounts := rankHistogram(cards)
	maxCount := 0
	diffRanks := 0
	for _, c := range rankCounts {
		if c > 0 {
			diffRanks++
			if c > maxCount {
				maxCount = c
			}
		}
	}

	switch n {
	case 1:
		return TypeSingle
	case 2:
		if diffRanks == 1 && maxCount == 2 {
			return TypePair
		}
	case 3:
		if diffRanks == 1 && maxCount == 3 {
			return TypeTriple
		}
	case 4:
		if diffRanks == 1 && maxCount == 4 {
			return TypeBomb
		}
		if diffRanks == 2 && maxCount == 3 {
			return TypeTriplePlusOne
		}
	case 5:
		if diffRanks == 2 && maxCount == 3 {
			return TypeTriplePlusTwo
		}
		if isStraight(cards, n, 5) {
			return TypeStraight
		}
	case 6:
		if diffRanks == 2 && maxCount == 4 {
			// 四带二
			return TypeInvalid // 斗地主不常用，暂不支持
		}
		if isConsecutivePairs(cards, n) {
			return TypeConsecutivePairs
		}
		if isStraight(cards, n, 5) {
			return TypeStraight
		}
	default:
		if isStraight(cards, n, 5) {
			return TypeStraight
		}
		if isConsecutivePairs(cards, n) {
			return TypeConsecutivePairs
		}
		if isAirplane(cards, n) {
			return TypeAirplane
		}
	}

	return TypeInvalid
}

func rankHistogram(cards game.Cards) map[game.Rank]int {
	h := make(map[game.Rank]int)
	for _, c := range cards {
		h[c.Rank]++
	}
	return h
}

func isStraight(cards game.Cards, n int, minLen int) bool {
	if n < minLen {
		return false
	}
	// 全是单张
	h := rankHistogram(cards)
	for _, v := range h {
		if v != 1 {
			return false
		}
	}
	ranks := make([]int, n)
	for i, c := range cards {
		ranks[i] = int(c.Rank)
	}
	sort.Ints(ranks)
	// 不能含 2 和王
	for _, r := range ranks {
		if r >= int(game.Rank2) {
			return false
		}
	}
	for i := 1; i < n; i++ {
		if ranks[i] != ranks[i-1]+1 {
			return false
		}
	}
	return true
}

func isConsecutivePairs(cards game.Cards, n int) bool {
	if n%2 != 0 || n < 6 {
		return false
	}
	h := rankHistogram(cards)
	for _, c := range h {
		if c != 2 {
			return false
		}
	}
	ranks := make([]int, 0, len(h))
	for r := range h {
		if int(r) >= int(game.Rank2) {
			return false
		}
		ranks = append(ranks, int(r))
	}
	sort.Ints(ranks)
	for i := 1; i < len(ranks); i++ {
		if ranks[i] != ranks[i-1]+1 {
			return false
		}
	}
	return len(ranks) >= 3
}

func isAirplane(cards game.Cards, n int) bool {
	if n%3 != 0 || n < 6 {
		return false
	}
	h := rankHistogram(cards)
	triples := 0
	ranks := make([]int, 0)
	for r, c := range h {
		if c >= 3 {
			triples++
			ranks = append(ranks, int(r))
		}
		if c < 3 && c > 0 {
			return false // 带翅膀的暂不支持
		}
	}
	if triples < 2 {
		return false
	}
	sort.Ints(ranks)
	for i := 1; i < len(ranks); i++ {
		if ranks[i] != ranks[i-1]+1 {
			return false
		}
	}
	for _, r := range ranks {
		if r >= int(game.Rank2) {
			return false
		}
	}
	return true
}

// ─── 比较 ───

func canBeat(newCards game.Cards, newType HandType, oldCards game.Cards, oldType HandType) bool {
	// 火箭最大
	if newType == TypeRocket {
		return true
	}
	if oldType == TypeRocket {
		return false
	}
	// 炸弹能压普通牌
	if newType == TypeBomb && oldType != TypeBomb {
		return true
	}
	if newType == TypeBomb && oldType == TypeBomb {
		return getMaxRank(newCards) > getMaxRank(oldCards)
	}
	// 同类型比较
	if newType != oldType {
		return false
	}
	if len(newCards) != len(oldCards) {
		return false
	}

	// 三带一 / 三带二 只比较三张的大小
	if newType == TypeTriplePlusOne || newType == TypeTriplePlusTwo {
		return int(getTripleRank(newCards)) > int(getTripleRank(oldCards))
	}

	// 顺子、连对、飞机比较最大牌
	return getMaxRank(newCards) > getMaxRank(oldCards)
}

func getMaxRank(cards game.Cards) int {
	maxR := 0
	for _, c := range cards {
		if int(c.Rank) > maxR {
			maxR = int(c.Rank)
		}
	}
	return maxR
}

// getTripleRank 返回三张牌中数量为3的牌值（仅对三带系列合法）
func getTripleRank(cards game.Cards) game.Rank {
	h := rankHistogram(cards)
	for r, c := range h {
		if c == 3 {
			return r
		}
	}
	return game.Rank(0) // 不应该出现
}

// ─── AI 逻辑 ───

// findLeadPlay 找出主动出牌时的最优牌型
func findLeadPlay(hand game.Cards) game.Cards {
	n := len(hand)
	// 1. 一次出完
	if t := classify(hand); t != TypeInvalid {
		return hand
	}

	h := rankHistogram(hand)

	// 2. 火箭
	if h[game.RankSmallJoker] > 0 && h[game.RankBigJoker] > 0 {
		return findJokers(hand)
	}
	// 3. 炸弹
	if b := findBomb(hand, h); b != nil {
		return b
	}
	// 4. 飞机不带
	if a := findPlainAirplane(hand); a != nil {
		return a
	}
	// 5. 最长连对
	if p := findLongestConsecutivePairs(hand); p != nil {
		return p
	}
	// 6. 最长顺子（≥5）
	if s := findLongestStraight(hand); s != nil {
		return s
	}
	// 7. 对子优先
	for r, cnt := range h {
		if cnt >= 2 && n > 2 {
			return findRankCards(hand, r, 2)
		}
	}
	// 8. 三张
	for r, cnt := range h {
		if cnt >= 3 {
			return findRankCards(hand, r, 3)
		}
	}
	// 9. 最小的单张
	return game.Cards{hand[0]}
}

func findLongestStraight(hand game.Cards) game.Cards {
	// 收集每个点数（不含2和王）的卡片列表
	rankCards := make(map[game.Rank][]game.Card)
	for _, c := range hand {
		if c.Rank >= game.Rank2 || c.Rank == game.RankSmallJoker || c.Rank == game.RankBigJoker {
			continue
		}
		rankCards[c.Rank] = append(rankCards[c.Rank], c)
	}
	ranks := make([]int, 0, len(rankCards))
	for r := range rankCards {
		ranks = append(ranks, int(r))
	}
	sort.Ints(ranks)
	if len(ranks) < 5 {
		return nil
	}
	bestStart, bestLen := 0, 0
	start := 0
	for i := 1; i <= len(ranks); i++ {
		if i < len(ranks) && ranks[i] == ranks[i-1]+1 {
			continue
		}
		length := i - start
		if length >= 5 && length > bestLen {
			bestLen = length
			bestStart = start
		}
		start = i
	}
	if bestLen < 5 {
		return nil
	}
	result := make(game.Cards, 0, bestLen)
	for _, rv := range ranks[bestStart : bestStart+bestLen] {
		r := game.Rank(rv)
		// 取该点数的第一张
		result = append(result, rankCards[r][0])
	}
	return result
}

func aiBidScore(hand game.Cards) int {
	score := 0
	h := rankHistogram(hand)

	for _, c := range h {
		if c == 4 {
			score += 3
		}
	}
	if h[game.RankSmallJoker] > 0 && h[game.RankBigJoker] > 0 {
		score += 4
	}
	if h[game.Rank2] >= 2 {
		score += 1
	}
	if h[game.RankA] >= 2 {
		score += 1
	}

	if score >= 4 {
		return 3
	}
	if score >= 2 {
		return 2
	}
	if score >= 1 {
		return 1
	}
	return 0
}

// findBestPlay 寻找最小能压过上家的牌组（核心改进）
func findBestPlay(hand game.Cards, lastPlay *PlayedCards) game.Cards {
	h := rankHistogram(hand)

	switch lastPlay.Type {
	case TypeSingle:
		// 最小大于的单张
		minRank := 9999
		var best game.Card
		for _, c := range hand {
			if c.Rank > lastPlay.Cards[0].Rank && int(c.Rank) < minRank {
				minRank = int(c.Rank)
				best = c
			}
		}
		if minRank != 9999 {
			return game.Cards{best}
		}
		if b := findSmallestBombGreater(hand, h, int(lastPlay.Cards[0].Rank)); b != nil {
			return b
		}
		if h[game.RankSmallJoker] > 0 && h[game.RankBigJoker] > 0 {
			return findJokers(hand)
		}
		return nil

	case TypePair:
		candidates := []int{}
		for r, cnt := range h {
			if cnt >= 2 && int(r) > int(lastPlay.Cards[0].Rank) {
				candidates = append(candidates, int(r))
			}
		}
		if len(candidates) > 0 {
			sort.Ints(candidates)
			return findRankCards(hand, game.Rank(candidates[0]), 2)
		}
		if b := findSmallestBombGreater(hand, h, int(lastPlay.Cards[0].Rank)); b != nil {
			return b
		}
		if h[game.RankSmallJoker] > 0 && h[game.RankBigJoker] > 0 {
			return findJokers(hand)
		}
		return nil

	case TypeTriple:
		candidates := []int{}
		for r, cnt := range h {
			if cnt >= 3 && int(r) > int(lastPlay.Cards[0].Rank) {
				candidates = append(candidates, int(r))
			}
		}
		if len(candidates) > 0 {
			sort.Ints(candidates)
			return findRankCards(hand, game.Rank(candidates[0]), 3)
		}
		if b := findSmallestBombGreater(hand, h, int(lastPlay.Cards[0].Rank)); b != nil {
			return b
		}
		if h[game.RankSmallJoker] > 0 && h[game.RankBigJoker] > 0 {
			return findJokers(hand)
		}
		return nil

	case TypeTriplePlusOne:
		return findBestTripleWithAttachment(hand, lastPlay, 1)

	case TypeTriplePlusTwo:
		return findBestTripleWithAttachment(hand, lastPlay, 2)

	case TypeStraight, TypeConsecutivePairs, TypeAirplane:
		// 不拆大牌型，只找炸弹或火箭
		if b := findSmallestBombGreater(hand, h, 0); b != nil {
			return b
		}
		if h[game.RankSmallJoker] > 0 && h[game.RankBigJoker] > 0 {
			return findJokers(hand)
		}
		return nil

	case TypeBomb:
		candidates := []int{}
		for r, cnt := range h {
			if cnt == 4 && r != game.RankSmallJoker && r != game.RankBigJoker && int(r) > int(lastPlay.Cards[0].Rank) {
				candidates = append(candidates, int(r))
			}
		}
		if len(candidates) > 0 {
			sort.Ints(candidates)
			return findRankCards(hand, game.Rank(candidates[0]), 4)
		}
		if h[game.RankSmallJoker] > 0 && h[game.RankBigJoker] > 0 {
			return findJokers(hand)
		}
		return nil

	case TypeRocket:
		return nil // 无人能压
	}
	return nil
}

// findBestTripleWithAttachment 寻找能压过上家三带一/二的最小组合
func findBestTripleWithAttachment(hand game.Cards, lastPlay *PlayedCards, needed int) game.Cards {
	h := rankHistogram(hand)
	tripleRankOld := getTripleRank(lastPlay.Cards)
	candidates := []int{}
	for r, cnt := range h {
		if cnt >= 3 && int(r) > int(tripleRankOld) {
			candidates = append(candidates, int(r))
		}
	}
	if len(candidates) == 0 {
		// 没有更大的三张，尝试炸弹/火箭
		if b := findSmallestBombGreater(hand, h, int(tripleRankOld)); b != nil {
			return b
		}
		if h[game.RankSmallJoker] > 0 && h[game.RankBigJoker] > 0 {
			return findJokers(hand)
		}
		return nil
	}
	sort.Ints(candidates)
	for _, rv := range candidates {
		r := game.Rank(rv)
		triple := findRankCards(hand, r, 3)
		remaining := removeCardsCopy(hand, triple)
		attachment := findAttachment(remaining, r, needed)
		if attachment != nil {
			res := append(triple, attachment...)
			return res
		}
	}
	// 所有候选都无法搭配带牌，用炸弹/火箭
	if b := findSmallestBombGreater(hand, h, int(tripleRankOld)); b != nil {
		return b
	}
	if h[game.RankSmallJoker] > 0 && h[game.RankBigJoker] > 0 {
		return findJokers(hand)
	}
	return nil
}

func removeCardsCopy(hand, toRemove game.Cards) game.Cards {
	remaining, ok := removeCards(hand, toRemove)
	if !ok {
		return hand
	}
	return remaining
}

func findAttachment(hand game.Cards, excludeRank game.Rank, needed int) game.Cards {
	if needed == 1 {
		for _, c := range hand {
			if c.Rank != excludeRank {
				return game.Cards{c}
			}
		}
		return nil
	}
	if needed == 2 {
		for r, cnt := range rankHistogram(hand) {
			if cnt >= 2 && r != excludeRank {
				return findRankCards(hand, r, 2)
			}
		}
		return nil
	}
	return nil
}

func findPlainAirplane(hand game.Cards) game.Cards {
	rankCards := make(map[game.Rank][]game.Card)
	for _, c := range hand {
		if c.Rank >= game.Rank2 || c.Rank == game.RankSmallJoker || c.Rank == game.RankBigJoker {
			continue
		}
		rankCards[c.Rank] = append(rankCards[c.Rank], c)
	}
	ranks := make([]int, 0)
	for r, cards := range rankCards {
		if len(cards) >= 3 {
			ranks = append(ranks, int(r))
		}
	}
	if len(ranks) < 2 {
		return nil
	}
	sort.Ints(ranks)
	bestStart, bestLen := 0, 0
	start := 0
	for i := 1; i <= len(ranks); i++ {
		if i < len(ranks) && ranks[i] == ranks[i-1]+1 {
			continue
		}
		length := i - start
		if length >= 2 && length > bestLen {
			bestLen = length
			bestStart = start
		}
		start = i
	}
	if bestLen < 2 {
		return nil
	}
	result := make(game.Cards, 0, bestLen*3)
	for _, rv := range ranks[bestStart : bestStart+bestLen] {
		r := game.Rank(rv)
		cards := rankCards[r]
		result = append(result, cards[0], cards[1], cards[2])
	}
	if classify(result) != TypeAirplane {
		return nil
	}
	return result
}

func findLongestConsecutivePairs(hand game.Cards) game.Cards {
	rankCards := make(map[game.Rank][]game.Card)
	for _, c := range hand {
		if c.Rank >= game.Rank2 || c.Rank == game.RankSmallJoker || c.Rank == game.RankBigJoker {
			continue
		}
		rankCards[c.Rank] = append(rankCards[c.Rank], c)
	}
	ranks := make([]int, 0)
	for r, cards := range rankCards {
		if len(cards) >= 2 {
			ranks = append(ranks, int(r))
		}
	}
	if len(ranks) < 3 {
		return nil
	}
	sort.Ints(ranks)
	bestStart, bestLen := 0, 0
	start := 0
	for i := 1; i <= len(ranks); i++ {
		if i < len(ranks) && ranks[i] == ranks[i-1]+1 {
			continue
		}
		length := i - start
		if length >= 3 && length > bestLen {
			bestLen = length
			bestStart = start
		}
		start = i
	}
	if bestLen < 3 {
		return nil
	}
	result := make(game.Cards, 0, bestLen*2)
	for _, rv := range ranks[bestStart : bestStart+bestLen] {
		r := game.Rank(rv)
		cards := rankCards[r]
		result = append(result, cards[0], cards[1])
	}
	if classify(result) != TypeConsecutivePairs {
		return nil
	}
	return result
}

func findSmallestBombGreater(hand game.Cards, h map[game.Rank]int, minRank int) game.Cards {
	candidates := []int{}
	for r, cnt := range h {
		if cnt == 4 && r != game.RankSmallJoker && r != game.RankBigJoker && int(r) > minRank {
			candidates = append(candidates, int(r))
		}
	}
	if len(candidates) == 0 {
		return nil
	}
	sort.Ints(candidates)
	return findRankCards(hand, game.Rank(candidates[0]), 4)
}

func findBomb(hand game.Cards, h map[game.Rank]int) game.Cards {
	for r, cnt := range h {
		if cnt == 4 && r != game.RankSmallJoker && r != game.RankBigJoker {
			return findRankCards(hand, r, 4)
		}
	}
	return nil
}

func findRankCards(hand game.Cards, rank game.Rank, count int) game.Cards {
	result := make(game.Cards, 0, count)
	for _, c := range hand {
		if c.Rank == rank && len(result) < count {
			result = append(result, c)
		}
	}
	return result
}

func findJokers(hand game.Cards) game.Cards {
	result := make(game.Cards, 0, 2)
	for _, c := range hand {
		if c.Rank == game.RankSmallJoker || c.Rank == game.RankBigJoker {
			result = append(result, c)
		}
	}
	if len(result) == 2 {
		return result
	}
	return nil
}

func jsonMarshal(v interface{}) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}
