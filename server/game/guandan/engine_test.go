package guandan

import (
	"testing"

	"nakama-card-game/server/game"
)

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

func TestGongCardPlaceholder(t *testing.T) {
	e := &Engine{}
	_, _, _, hasGong, err := e.GongCard()
	if err == nil {
		t.Fatal("expected error because gong is not implemented yet")
	}
	_ = hasGong
}

func TestFengRenPeiPlaceholder(t *testing.T) {
	e := &Engine{}
	c, has := e.FengRenPei()
	if has {
		t.Errorf("unexpected has=true")
	}
	_ = c
}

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
