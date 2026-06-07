package paodekuai

import (
	"encoding/json"
	"testing"

	"nakama-card-game/server/game"
)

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

// TestAIGame runs a full AI-only game and expects a winner.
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
}
