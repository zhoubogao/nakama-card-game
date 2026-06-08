package paodekuai

import (
	"encoding/json"
	"testing"

	"nakama-card-game/server/game"
)

// TestDeckNoThrees verifies that the deck does not contain any rank‑3 cards or jokers.
func TestDeckNoThrees(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	if err := e.Init(players, cfg); err != nil {
		t.Fatal(err)
	}
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	for _, pid := range players {
		for _, c := range e.playerCards[pid] {
			if c.Rank == game.Rank3 {
				t.Errorf("player %s holds rank‑3 card %v", pid, c)
			}
			if c.Suit == game.Joker {
				t.Errorf("player %s holds joker %v", pid, c)
			}
		}
	}
}

// TestDealCards checks that 3 players get 16 cards each and the starter holds ♠4.
func TestDealCards(t *testing.T) {
	engine := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	if err := engine.Init(players, cfg); err != nil {
		t.Fatalf("Init: %v", err)
	}
	if err := engine.DealCards(); err != nil {
		t.Fatalf("DealCards: %v", err)
	}
	for _, pid := range players {
		hand := engine.playerCards[pid]
		if len(hand) != 16 {
			t.Errorf("player %s hand size %d, want 16", pid, len(hand))
		}
	}
	starter := players[engine.turnIdx]
	hasSpade4 := false
	for _, c := range engine.playerCards[starter] {
		if c.Suit == game.Spade && c.Rank == game.Rank4 {
			hasSpade4 = true
			break
		}
	}
	if !hasSpade4 {
		t.Errorf("starter %s does not have ♠4", starter)
	}
}

// TestPlaySingleCard verifies that playing a single card is accepted.
func TestPlaySingleCard(t *testing.T) {
	engine := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	engine.Init(players, cfg)
	engine.DealCards()
	cur := engine.currentTurn()
	hand := engine.playerCards[cur]
	if len(hand) == 0 {
		t.Fatal("empty hand")
	}
	cardToPlay := game.Cards{hand[0]}
	data, _ := json.Marshal(cardToPlay)
	action := game.Action{
		Type:     game.ActionPlayCards,
		PlayerID: cur,
		Data:     json.RawMessage(data),
	}
	res, err := engine.HandleAction(action)
	if err != nil {
		t.Fatalf("HandleAction: %v", err)
	}
	if !res.Valid {
		t.Fatal("expected valid play")
	}
	if res.GameOver {
		t.Fatal("unexpected game over")
	}
}

// TestPlayCardsRemove checks that playing cards actually removes them from the hand.
func TestPlayCardsRemove(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	e.Init(players, cfg)

	hand := game.Cards{
		game.NewCard(game.Spade, game.Rank4),
		game.NewCard(game.Heart, game.Rank5),
		game.NewCard(game.Club, game.Rank6),
	}
	e.playerCards = map[string]game.Cards{
		"A": hand,
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0

	play := game.Cards{hand[0]}
	data, _ := json.Marshal(play)
	act := game.Action{Type: game.ActionPlayCards, PlayerID: "A", Data: json.RawMessage(data)}
	_, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	handAfter := e.playerCards["A"]
	if len(handAfter) != 2 {
		t.Errorf("hand size should be 2, got %d", len(handAfter))
	}
	for _, c := range handAfter {
		if c.Equals(hand[0]) {
			t.Errorf("card %v still present after play", hand[0])
		}
	}
}

// TestWinCondition simulates a player emptying their hand and checks the result.
func TestWinCondition(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	e.Init(players, cfg)

	cardA := game.NewCard(game.Spade, game.Rank4)
	e.playerCards = map[string]game.Cards{
		"A": game.Cards{cardA},
		"B": game.Cards{game.NewCard(game.Heart, game.Rank5)},
		"C": game.Cards{game.NewCard(game.Club, game.Rank6)},
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0

	data, _ := json.Marshal(game.Cards{cardA})
	act := game.Action{
		Type:     game.ActionPlayCards,
		PlayerID: "A",
		Data:     json.RawMessage(data),
	}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Valid || !res.GameOver {
		t.Fatal("expected valid play and game over")
	}
	if !e.IsGameOver() {
		t.Fatal("engine must be over")
	}
	result := e.GetResult()
	if result == nil {
		t.Fatal("expected result")
	}
	if len(result.Winners) != 1 || result.Winners[0] != "A" {
		t.Errorf("winner should be A, got %v", result.Winners)
	}
	if len(result.Losers) != 2 {
		t.Errorf("expected 2 losers, got %d", len(result.Losers))
	}
	if s, ok := result.Scores["A"]; !ok || s != cfg.BaseScore {
		t.Errorf("winner score wrong: %v", s)
	}
}

// TestAIDecisionValid ensures AIDecide returns a playable card from the player's hand.
func TestAIDecisionValid(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	e.Init(players, cfg)

	hand := game.Cards{game.NewCard(game.Spade, game.Rank4)}
	e.playerCards["A"] = hand
	e.phase = game.PhasePlaying

	act, err := e.AIDecide("A")
	if err != nil {
		t.Fatal(err)
	}
	if act.Type != game.ActionPlayCards {
		t.Fatal("expected PlayCards action")
	}
	var cards game.Cards
	if err := json.Unmarshal(act.Data, &cards); err != nil || len(cards) == 0 {
		t.Fatalf("invalid data: %v", err)
	}
	card := cards[0]
	found := false
	for _, hc := range hand {
		if hc.Equals(card) {
			found = true
			break
		}
	}
	if !found {
		t.Errorf("AI played card %v not in hand", card)
	}
}

// TestPassTurn checks that passing advances the turn to the next player.
func TestPassTurn(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	e.Init(players, cfg)

	e.phase = game.PhasePlaying
	e.turnIdx = 0

	act := game.Action{Type: game.ActionPass, PlayerID: "A"}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Valid {
		t.Fatal("pass should be valid")
	}
	if res.NextTurn != "B" {
		t.Errorf("next turn expected B, got %s", res.NextTurn)
	}
	if e.turnIdx != 1 {
		t.Errorf("turnIdx expected 1, got %d", e.turnIdx)
	}
}

// TestTurnAfterPlayOrder verifies that a successful play increments turnIdx and returns the next player.
func TestTurnAfterPlayOrder(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	e.Init(players, cfg)

	// Give player A more than one card so the hand does not become empty after playing one.
	e.playerCards = map[string]game.Cards{
		"A": {game.NewCard(game.Spade, game.Rank4), game.NewCard(game.Heart, game.Rank5)},
		"B": {game.NewCard(game.Club, game.Rank5)},
		"C": {game.NewCard(game.Diamond, game.Rank6)},
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0

	data, _ := json.Marshal(game.Cards{game.NewCard(game.Spade, game.Rank4)})
	act := game.Action{Type: game.ActionPlayCards, PlayerID: "A", Data: json.RawMessage(data)}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Valid || res.GameOver {
		t.Fatal("expected valid non‑winning play")
	}
	if e.turnIdx != 1 {
		t.Errorf("turnIdx after A's play should be 1, got %d", e.turnIdx)
	}
	if res.NextTurn != "B" {
		t.Errorf("next turn expected B, got %s", res.NextTurn)
	}
}

// TestInvalidPlayerNotFound ensures actions from unknown players are rejected.
func TestInvalidPlayerNotFound(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	e.Init(players, cfg)
	e.phase = game.PhasePlaying

	data, _ := json.Marshal(game.Cards{})
	act := game.Action{Type: game.ActionPlayCards, PlayerID: "X", Data: json.RawMessage(data)}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatalf("HandleAction: %v", err)
	}
	if res.Valid {
		t.Fatal("expected invalid for unknown player")
	}
}

// TestInvalidCardNotInHand checks that trying to play a card not present in hand fails.
func TestInvalidCardNotInHand(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	e.Init(players, cfg)

	e.playerCards = map[string]game.Cards{
		"A": game.Cards{game.NewCard(game.Spade, game.Rank4)},
		"B": game.Cards{game.NewCard(game.Heart, game.Rank5)},
		"C": game.Cards{game.NewCard(game.Club, game.Rank6)},
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0

	missing := game.NewCard(game.Diamond, game.Rank7)
	data, _ := json.Marshal(game.Cards{missing})
	act := game.Action{Type: game.ActionPlayCards, PlayerID: "A", Data: json.RawMessage(data)}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if res.Valid {
		t.Fatal("expected invalid play")
	}
}

// TestAIGame runs a full AI‑only game and expects a winner.
func TestAIGame(t *testing.T) {
	engine := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	if err := engine.Init(players, cfg); err != nil {
		t.Fatalf("Init: %v", err)
	}
	if err := engine.DealCards(); err != nil {
		t.Fatalf("DealCards: %v", err)
	}
	for !engine.IsGameOver() {
		cur := engine.currentTurn()
		act, err := engine.AIDecide(cur)
		if err != nil {
			t.Fatalf("AIDecide for %s: %v", cur, err)
		}
		_, err = engine.HandleAction(act)
		if err != nil {
			t.Fatalf("HandleAction %s: %v", cur, err)
		}
	}
	res := engine.GetResult()
	if res == nil {
		t.Fatal("expected result")
	}
	if len(res.Winners) != 1 {
		t.Errorf("expected 1 winner, got %d", len(res.Winners))
	}
	if len(res.Losers) != 2 {
		t.Errorf("expected 2 losers, got %d", len(res.Losers))
	}
	winner := res.Winners[0]
	if s, ok := res.Scores[winner]; !ok || s != cfg.BaseScore {
		t.Fatalf("winner score wrong: want %d, got %v", cfg.BaseScore, s)
	}
}

// 新增测试：不在当前回合出牌
func TestOutOfTurnPlay(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	if err := e.Init(players, cfg); err != nil {
		t.Fatal(err)
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0

	// 使用 B 打出牌，但当前回合是 A
	data, _ := json.Marshal(game.Cards{game.NewCard(game.Spade, game.Rank4)})
	act := game.Action{
		Type:     game.ActionPlayCards,
		PlayerID: "B",
		Data:     json.RawMessage(data),
	}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if res.Valid {
		t.Fatal("expected invalid play because it is not B's turn")
	}
}

// 剩余牌计分：检查失败者剩余的牌会影响分数
func TestRemainingCardsScore(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	if err := e.Init(players, cfg); err != nil {
		t.Fatal(err)
	}
	// 玩家 A 一手出完，B 和 C 剩多张
	e.playerCards = map[string]game.Cards{
		"A": game.Cards{game.NewCard(game.Spade, game.Rank5)},
		"B": game.Cards{
			game.NewCard(game.Heart, game.Rank6),
			game.NewCard(game.Club, game.Rank7),
			game.NewCard(game.Diamond, game.Rank8),
		},
		"C": game.Cards{
			game.NewCard(game.Spade, game.Rank2),
			game.NewCard(game.Heart, game.Rank3),
			game.NewCard(game.Club, game.Rank4),
			game.NewCard(game.Diamond, game.Rank5),
		},
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0

	data, _ := json.Marshal(e.playerCards["A"])
	res, err := e.HandleAction(game.Action{
		Type:     game.ActionPlayCards,
		PlayerID: "A",
		Data:     json.RawMessage(data),
	})
	if err != nil || !res.Valid || !res.GameOver {
		t.Fatalf("expected valid game‑over play, got %v %v", err, res)
	}

	result := e.GetResult()
	if result == nil {
		t.Fatal("no result")
	}
	// 输家分数应为负数
	for _, loser := range result.Losers {
		if s := result.Scores[loser]; s >= 0 {
			t.Errorf("loser %s score %d, should be negative (remaining cards penalty)", loser, s)
		}
	}
}

// 炸弹翻倍：出炸弹后得分加倍
func TestSingleBombDouble(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	if err := e.Init(players, cfg); err != nil {
		t.Fatal(err)
	}
	// 炸弹：四张相同的牌
	bomb := game.Cards{
		game.NewCard(game.Spade, game.Rank7),
		game.NewCard(game.Heart, game.Rank7),
		game.NewCard(game.Club, game.Rank7),
		game.NewCard(game.Diamond, game.Rank7),
	}
	single := game.NewCard(game.Spade, game.Rank3)
	hand := append(bomb, single)

	// 设置手牌
	e.playerCards = map[string]game.Cards{
		"A": hand,
		"B": game.Cards{game.NewCard(game.Heart, game.Rank4)},
		"C": game.Cards{game.NewCard(game.Club, game.Rank5)},
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0

	bombData, _ := json.Marshal(bomb)
	res1, err := e.HandleAction(game.Action{
		Type:     game.ActionPlayCards,
		PlayerID: "A",
		Data:     json.RawMessage(bombData),
	})
	if err != nil || !res1.Valid {
		t.Fatalf("bomb play invalid: %v %v", err, res1.Message)
	}

	e.turnIdx = 0 // 重置回合给A
	singleData, _ := json.Marshal(game.Cards{single})
	res2, err := e.HandleAction(game.Action{
		Type:     game.ActionPlayCards,
		PlayerID: "A",
		Data:     json.RawMessage(singleData),
	})
	if err != nil || !res2.Valid || !res2.GameOver {
		t.Fatalf("final play invalid: %v %v", err, res2.Message)
	}

	result := e.GetResult()
	if result == nil {
		t.Fatal("no result")
	}
	expected := cfg.BaseScore * 2 // 炸弹加倍
	winner := result.Winners[0]
	if s := result.Scores[winner]; s != expected {
		t.Errorf("winner %s score %d, want %d (bomb double)", winner, s, expected)
	}
}

// 两个炸弹：得分应为 base * 4
func TestDoubleBombQuadruple(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	if err := e.Init(players, cfg); err != nil {
		t.Fatal(err)
	}
	bomb1 := game.Cards{
		game.NewCard(game.Spade, game.Rank7),
		game.NewCard(game.Heart, game.Rank7),
		game.NewCard(game.Club, game.Rank7),
		game.NewCard(game.Diamond, game.Rank7),
	}
	bomb2 := game.Cards{
		game.NewCard(game.Spade, game.Rank8),
		game.NewCard(game.Heart, game.Rank8),
		game.NewCard(game.Club, game.Rank8),
		game.NewCard(game.Diamond, game.Rank8),
	}
	single := game.NewCard(game.Spade, game.Rank3)
	hand := append(append(bomb1, bomb2...), single)

	e.playerCards = map[string]game.Cards{
		"A": hand,
		"B": game.Cards{game.NewCard(game.Heart, game.Rank4)},
		"C": game.Cards{game.NewCard(game.Club, game.Rank5)},
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0

	play := func(cards game.Cards) {
		data, _ := json.Marshal(cards)
		res, err := e.HandleAction(game.Action{
			Type:     game.ActionPlayCards,
			PlayerID: "A",
			Data:     json.RawMessage(data),
		})
		if err != nil || !res.Valid {
			t.Fatalf("play invalid: %v %v", err, res)
		}
	}
	play(bomb1)
	e.turnIdx = 0
	play(bomb2)
	e.turnIdx = 0
	play(game.Cards{single})

	result := e.GetResult()
	if result == nil {
		t.Fatal("no result")
	}
	expected := cfg.BaseScore * 4 // 两个炸弹 -> 4 倍
	winner := result.Winners[0]
	if s := result.Scores[winner]; s != expected {
		t.Errorf("winner %s score %d, want %d (two bombs)", winner, s, expected)
	}
}

// 新增：AI 在对手 ≤2 张时优先出炸弹
func TestAIBombWhenOpponentFewCards(t *testing.T) {
	e := New().(*Engine)
	players := []string{"A", "B", "C"}
	cfg := game.GameConfig{BaseScore: 1}
	if err := e.Init(players, cfg); err != nil {
		t.Fatal(err)
	}

	// A 持有炸弹与散牌，B 只剩 1 张，C 较为完整
	e.playerCards = map[string]game.Cards{
		"A": {
			game.NewCard(game.Spade, game.Rank5),
			game.NewCard(game.Heart, game.Rank5),
			game.NewCard(game.Club, game.Rank5),
			game.NewCard(game.Diamond, game.Rank5),
			game.NewCard(game.Spade, game.Rank4),
		},
		"B": {game.NewCard(game.Heart, game.Rank6)}, // 对手剩 1 张
		"C": {game.NewCard(game.Club, game.Rank7)},
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0 // A

	act, err := e.AIDecide("A")
	if err != nil {
		t.Fatal(err)
	}
	if act.Type != game.ActionPlayCards {
		t.Fatal("expected PlayCards action")
	}

	var cards game.Cards
	if err := json.Unmarshal(act.Data, &cards); err != nil {
		t.Fatal(err)
	}
	if len(cards) != 4 {
		t.Fatalf("expected bomb with 4 cards, got %d", len(cards))
	}
	// 确认是炸弹（同点数）
	r := cards[0].Rank
	for _, c := range cards {
		if c.Rank != r {
			t.Fatal("not a bomb")
		}
	}
}
