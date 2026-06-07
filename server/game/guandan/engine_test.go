package guandan

import (
	"encoding/json"
	"testing"

	"nakama-card-game/server/game"
)

// TestDeckConstruction verifies that the deck contains exactly 108 cards,
// and that every rank appears twice, with four jokers total.
func TestDeckConstruction(t *testing.T) {
	// replicate the deck‑building logic used by Engine.DealCards
	deck := make(game.Cards, 0)
	for d := 0; d < 2; d++ {
		for suit := game.Spade; suit <= game.Club; suit++ {
			for rank := game.Rank3; rank <= game.Rank2; rank++ {
				deck = append(deck, game.NewCard(suit, rank))
			}
		}
		deck = append(deck, game.NewCard(game.Joker, game.RankSmallJoker))
		deck = append(deck, game.NewCard(game.Joker, game.RankBigJoker))
	}
	if len(deck) != 108 {
		t.Fatalf("deck size %d, want 108", len(deck))
	}
	// count per rank
	count := map[int]int{}
	for _, c := range deck {
		if c.Suit == game.Joker {
			count[int(c.Rank)]++
			continue
		}
		count[int(c.Rank)]++
	}
	// checks for standard ranks
	for r := game.Rank3; r <= game.Rank2; r++ {
		if count[int(r)] != 8 { // 2 decks × 4 suits = 8
			t.Errorf("rank %d appears %d times, want 8", r, count[int(r)])
		}
	}
	if count[int(game.RankSmallJoker)] != 2 {
		t.Errorf("small joker count %d, want 2", count[int(game.RankSmallJoker)])
	}
	if count[int(game.RankBigJoker)] != 2 {
		t.Errorf("big joker count %d, want 2", count[int(game.RankBigJoker)])
	}
}

// TestDealCards checks that 4 players get 27 cards each and that the starter holds ♠3.
func TestDealCards(t *testing.T) {
	engine := New().(*Engine)
	players := []string{"P0", "P1", "P2", "P3"}
	cfg := game.GameConfig{BaseScore: 2}
	if err := engine.Init(players, cfg); err != nil {
		t.Fatalf("Init: %v", err)
	}
	if err := engine.DealCards(); err != nil {
		t.Fatalf("DealCards: %v", err)
	}
	for _, pid := range players {
		h := engine.playerCards[pid]
		if len(h) != 27 {
			t.Errorf("player %s hand size %d, want 27", pid, len(h))
		}
	}
	starter := players[engine.turnIdx]
	hasSpade3 := false
	for _, c := range engine.playerCards[starter] {
		if c.Suit == game.Spade && c.Rank == game.Rank3 {
			hasSpade3 = true
			break
		}
	}
	if !hasSpade3 {
		t.Errorf("starter %s does not hold ♠3", starter)
	}
}

// TestGongCardPlaceholder verifies that GongCard returns an error (rule not yet implemented).
func TestGongCardPlaceholder(t *testing.T) {
	e := &Engine{}
	_, _, _, hasGong, err := e.GongCard()
	if err == nil {
		t.Fatal("expected error because gong is not implemented yet")
	}
	_ = hasGong
}

// TestAntiGongPlaceholder verifies that AntiGong returns an error (rule not yet implemented).
func TestAntiGongPlaceholder(t *testing.T) {
	e := &Engine{}
	hasAnti, err := e.AntiGong()
	if err == nil {
		t.Fatal("expected error because anti-gong is not implemented yet")
	}
	if hasAnti {
		t.Error("expected false")
	}
}

// TestFengRenPeiPlaceholder checks that FengRenPei returns no card and false.
func TestFengRenPeiPlaceholder(t *testing.T) {
	e := &Engine{}
	c, has := e.FengRenPei()
	if has {
		t.Errorf("unexpected has=true")
	}
	_ = c
}

// TestWinCondition simulates a player emptying their hand and verifies that both
// the player and their partner are declared winners.
func TestWinCondition(t *testing.T) {
	e := New().(*Engine)
	players := []string{"P0", "P1", "P2", "P3"}
	cfg := game.GameConfig{BaseScore: 2}
	if err := e.Init(players, cfg); err != nil {
		t.Fatal(err)
	}
	cardP0 := game.NewCard(game.Spade, game.Rank3)
	e.playerCards = map[string]game.Cards{
		"P0": game.Cards{cardP0},
		"P1": game.Cards{game.NewCard(game.Heart, game.Rank4)},
		"P2": game.Cards{game.NewCard(game.Club, game.Rank5)},
		"P3": game.Cards{game.NewCard(game.Diamond, game.Rank6)},
	}
	e.phase = game.PhasePlaying
	e.turnIdx = 0

	data, _ := json.Marshal(game.Cards{cardP0})
	act := game.Action{
		Type:     game.ActionPlayCards,
		PlayerID: "P0",
		Data:     json.RawMessage(data),
	}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Valid || !res.GameOver {
		t.Fatal("expected valid play and game over")
	}
	result := e.GetResult()
	if result == nil {
		t.Fatal("expected result")
	}
	if len(result.Winners) != 2 {
		t.Fatalf("expected 2 winners, got %d", len(result.Winners))
	}
	winSet := map[string]bool{}
	for _, w := range result.Winners {
		winSet[w] = true
	}
	if !winSet["P0"] || !winSet["P2"] {
		t.Errorf("expected winners P0 and P2, got %v", result.Winners)
	}
	if len(result.Losers) != 2 {
		t.Errorf("expected 2 losers, got %d", len(result.Losers))
	}
	for _, w := range result.Winners {
		if s, ok := result.Scores[w]; !ok || s != cfg.BaseScore {
			t.Errorf("winner %s score wrong: %v", w, s)
		}
	}
}

// TestAIDecisionValid checks that AIDecide returns a playable card from the hand.
func TestAIDecisionValid(t *testing.T) {
	e := New().(*Engine)
	players := []string{"P0", "P1", "P2", "P3"}
	cfg := game.GameConfig{BaseScore: 2}
	e.Init(players, cfg)

	hand := game.Cards{game.NewCard(game.Spade, game.Rank3)}
	e.playerCards["P0"] = hand
	act, err := e.AIDecide("P0")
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

// TestPassTurn verifies that a pass action advances the turn to the next player.
func TestPassTurn(t *testing.T) {
	e := New().(*Engine)
	players := []string{"P0", "P1", "P2", "P3"}
	cfg := game.GameConfig{BaseScore: 2}
	e.Init(players, cfg)

	e.phase = game.PhasePlaying
	e.turnIdx = 0

	act := game.Action{Type: game.ActionPass, PlayerID: "P0"}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Valid {
		t.Fatal("pass should be valid")
	}
	if res.NextTurn != "P1" {
		t.Errorf("next turn expected P1, got %s", res.NextTurn)
	}
	if e.turnIdx != 1 {
		t.Errorf("turnIdx expected 1, got %d", e.turnIdx)
	}
}

// TestAIGame runs a full AI‑only 4‑player game and checks the final result.
func TestAIGame(t *testing.T) {
	engine := New().(*Engine)
	players := []string{"P0", "P1", "P2", "P3"}
	cfg := game.GameConfig{BaseScore: 2}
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
	if len(res.Winners) != 2 {
		t.Errorf("expected 2 winners (team), got %d", len(res.Winners))
	}
	if len(res.Losers) != 2 {
		t.Errorf("expected 2 losers, got %d", len(res.Losers))
	}
	for _, w := range res.Winners {
		if s, ok := res.Scores[w]; !ok || s != cfg.BaseScore {
			t.Errorf("winner %s score wrong: %v", w, s)
		}
	}
}
