package niuniu

import (
	"encoding/json"
	"testing"

	"nakama-card-game/server/game"
)

func TestInit(t *testing.T) {
	g := New()
	e := g.(*Engine)
	err := e.Init([]string{"p1", "p2"}, game.GameConfig{BaseScore: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(e.players) != 2 || e.players[0] != "p1" || e.players[1] != "p2" {
		t.Errorf("players not initialized correctly")
	}
}

func TestDealCards(t *testing.T) {
	e := New().(*Engine)
	if err := e.Init([]string{"a", "b"}, game.GameConfig{BaseScore: 1}); err != nil {
		t.Fatal(err)
	}
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	if len(e.playerCards) != 2 {
		t.Fatalf("expected 2 player hands, got %d", len(e.playerCards))
	}
	for _, pid := range e.players {
		h := e.playerCards[pid]
		if len(h) != 5 {
			t.Errorf("player %s has %d cards, want 5", pid, len(h))
		}
	}
}

func TestBidding(t *testing.T) {
	e := New().(*Engine)
	players := []string{"p1", "p2", "p3"}
	if err := e.Init(players, game.GameConfig{BaseScore: 5}); err != nil {
		t.Fatal(err)
	}
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	// 模拟叫分: p1=2, p2=4, p3=3
	actions := []struct {
		pid int
		mul int
	}{
		{0, 2},
		{1, 4},
		{2, 3},
	}
	for _, act := range actions {
		pid := players[act.pid]
		payload, _ := json.Marshal(map[string]int{"multiplier": act.mul})
		action := game.Action{
			Type:     game.ActionBet,
			PlayerID: pid,
			Data:     json.RawMessage(payload),
		}
		res, err := e.HandleAction(action)
		if err != nil {
			t.Fatal(err)
		}
		if !res.Valid {
			t.Fatalf("action for %s rejected: %s", pid, res.Message)
		}
	}
	if e.banker != "p2" { // 叫分最高为4
		t.Errorf("expected banker p2, got %s", e.banker)
	}
	if !e.IsGameOver() {
		t.Errorf("game should be over")
	}
}

func TestOxFiveFlower(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.RankJ),
		game.NewCard(game.Spade, game.RankJ),
		game.NewCard(game.Spade, game.RankQ),
		game.NewCard(game.Spade, game.RankK),
		game.NewCard(game.Spade, game.RankK),
	}
	if got := calcOxType(hand); got != "五花牛" {
		t.Errorf("expected 五花牛, got %s", got)
	}
}

func TestOxBomb(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.Rank7),
		game.NewCard(game.Spade, game.Rank7),
		game.NewCard(game.Spade, game.Rank7),
		game.NewCard(game.Spade, game.Rank7),
		game.NewCard(game.Spade, game.RankA),
	}
	if got := calcOxType(hand); got != "炸弹牛" {
		t.Errorf("expected 炸弹牛, got %s", got)
	}
}

func TestOxNiuniu(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.Rank2),
		game.NewCard(game.Spade, game.Rank8),
		game.NewCard(game.Spade, game.Rank10),
		game.NewCard(game.Spade, game.Rank5),
		game.NewCard(game.Spade, game.Rank5),
	}
	if got := calcOxType(hand); got != "牛牛" {
		t.Errorf("expected 牛牛, got %s", got)
	}
}

func TestOxNine(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.RankA),  // 1
		game.NewCard(game.Spade, game.Rank9),  // 9
		game.NewCard(game.Spade, game.Rank10), // 10
		game.NewCard(game.Spade, game.Rank4),  // 4
		game.NewCard(game.Spade, game.Rank5),  // 5
	}
	if got := calcOxType(hand); got != "牛9" {
		t.Errorf("expected 牛9, got %s", got)
	}
}

func TestOxOne(t *testing.T) {
	// 构造牛1：三张 A(1)+4+5=10，剩余 2+9=11 → 余数1
	hand := game.Cards{
		game.NewCard(game.Spade, game.RankA),
		game.NewCard(game.Spade, game.Rank4),
		game.NewCard(game.Spade, game.Rank5),
		game.NewCard(game.Spade, game.Rank2),
		game.NewCard(game.Spade, game.Rank9),
	}
	if got := calcOxType(hand); got != "牛1" {
		t.Errorf("expected 牛1, got %s", got)
	}
}

func TestOxNoNiu(t *testing.T) {
	// 该手牌实际存在三张组合 (A+4+5)=10，因此应为牛5，而非无牛
	hand := game.Cards{
		game.NewCard(game.Spade, game.RankA),
		game.NewCard(game.Spade, game.Rank2),
		game.NewCard(game.Spade, game.Rank3),
		game.NewCard(game.Spade, game.Rank4),
		game.NewCard(game.Spade, game.Rank5),
	}
	if got := calcOxType(hand); got != "牛5" {
		t.Errorf("expected 牛5, got %s", got)
	}
}

func TestAIDecide(t *testing.T) {
	e := New().(*Engine)
	if err := e.Init([]string{"x", "y"}, game.GameConfig{BaseScore: 10}); err != nil {
		t.Fatal(err)
	}
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	action, err := e.AIDecide("x")
	if err != nil {
		t.Fatal(err)
	}
	if action.Type != game.ActionBet {
		t.Errorf("expected bet action, got %v", action.Type)
	}
	var m struct{ Multiplier int `json:"multiplier"` }
	if err := json.Unmarshal(action.Data, &m); err != nil || m.Multiplier < 1 || m.Multiplier > 4 {
		t.Errorf("invalid ai bet multiplier")
	}
}

func TestFullAIGame(t *testing.T) {
	e := New().(*Engine)
	players := []string{"a", "b", "c"}
	if err := e.Init(players, game.GameConfig{BaseScore: 5}); err != nil {
		t.Fatal(err)
	}
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	for !e.IsGameOver() {
		turn := e.currentTurn()
		if turn == "" {
			break
		}
		action, err := e.AIDecide(turn)
		if err != nil {
			t.Fatal(err)
		}
		res, err := e.HandleAction(action)
		if err != nil {
			t.Fatal(err)
		}
		if !res.Valid {
			t.Fatalf("action from %s invalid: %s", turn, res.Message)
		}
	}
	result := e.GetResult()
	if result == nil {
		t.Fatal("game result is nil")
	}
	if len(result.Winners) == 0 {
		t.Error("no winner after full AI game")
	}
}
