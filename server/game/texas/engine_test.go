package texas

import (
	"encoding/json"
	"fmt"
	"testing"

	"nakama-card-game/server/game"
)

func TestBuildDeck(t *testing.T) {
	deck := buildDeck()
	if len(deck) != 52 {
		t.Fatalf("expected 52 cards, got %d", len(deck))
	}
	seen := make(map[string]bool)
	for _, c := range deck {
		s := fmt.Sprint(c)
		if seen[s] {
			t.Fatalf("duplicate card %s", s)
		}
		seen[s] = true
	}
}

func TestInit(t *testing.T) {
	e := New()
	cfg := game.GameConfig{BaseScore: 10}

	// too few players
	err := e.Init([]string{"p1"}, cfg)
	if err == nil {
		t.Fatal("expected error for < min players")
	}

	// maximum players
	err = e.Init([]string{"p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10"}, cfg)
	if err != nil {
		t.Fatalf("unexpected error %v", err)
	}
	if len(e.players) != MaxPlayers {
		t.Fatalf("expected %d players, got %d", MaxPlayers, len(e.players))
	}
	for i, p := range e.players {
		if p.Stack != 1000 {
			t.Fatalf("player %d stack %d", i, p.Stack)
		}
		if p.Seat != i {
			t.Fatalf("player %d seat %d", i, p.Seat)
		}
	}
	if e.smallBlind != 10 {
		t.Fatal("small blind not set")
	}
	if e.bigBlind != 20 {
		t.Fatal("big blind not set")
	}
	if e.phase != game.PhaseDealing {
		t.Fatal("phase after init not dealing")
	}
}

func TestDealCards(t *testing.T) {
	e := New()
	cfg := game.GameConfig{BaseScore: 5}
	if err := e.Init([]string{"a", "b"}, cfg); err != nil {
		t.Fatal(err)
	}
	e.dealerIdx = 0 // deterministic
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	if len(e.players) != 2 {
		t.Fatal("wrong players")
	}

	// small blind: (dealer+1)%2 = 1 => player "b"
	sb := e.players[1]
	bb := e.players[0]
	if sb.Bet != e.smallBlind {
		t.Fatalf("sb bet %d", sb.Bet)
	}
	if sb.Stack != 1000-e.smallBlind {
		t.Fatalf("sb stack")
	}
	if bb.Bet != e.bigBlind {
		t.Fatalf("bb bet")
	}
	if bb.Stack != 1000-e.bigBlind {
		t.Fatalf("bb stack")
	}
	if e.pot != e.smallBlind+e.bigBlind {
		t.Fatal("pot")
	}
	if e.activeIdx != (e.dealerIdx+3)%2 {
		t.Fatalf("activeIdx %d", e.activeIdx)
	}
	if e.round != PreFlop {
		t.Fatal("round")
	}
	if e.phase != game.PhaseBetting {
		t.Fatal("phase")
	}
	for _, p := range e.players {
		if len(p.Hand) != 2 {
			t.Fatalf("hand size %d", len(p.Hand))
		}
	}
}

func TestCall(t *testing.T) {
	e := New()
	cfg := game.GameConfig{BaseScore: 5}
	if err := e.Init([]string{"a", "b"}, cfg); err != nil {
		t.Fatal(err)
	}
	e.dealerIdx = 0
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	sb := e.players[e.activeIdx]
	// sb must call to match big blind
	data, _ := json.Marshal(map[string]string{"bet_action": "call"})
	act := game.Action{Type: game.ActionBet, PlayerID: sb.ID, Data: data}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Valid {
		t.Fatal("call not valid")
	}
	// pot should be sb+bb + (bb - sb)
	expPot := int64(2 * e.bigBlind)
	if e.pot != expPot {
		t.Fatalf("expected pot %d got %d", expPot, e.pot)
	}
	// next turn moves to bb
	if e.turn != e.players[0].ID {
		t.Fatal("next turn not bb")
	}
}

func TestRaise(t *testing.T) {
	e := New()
	cfg := game.GameConfig{BaseScore: 10}
	if err := e.Init([]string{"a", "b"}, cfg); err != nil {
		t.Fatal(err)
	}
	e.dealerIdx = 0
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	sb := e.players[e.activeIdx]
	raiseAmt := int64(50)
	data, _ := json.Marshal(map[string]interface{}{"bet_action": "raise", "amount": raiseAmt})
	act := game.Action{Type: game.ActionBet, PlayerID: sb.ID, Data: data}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Valid {
		t.Fatalf("raise invalid: %s", res.Message)
	}
	if e.currentBet != raiseAmt {
		t.Fatalf("expected currentBet %d got %d", raiseAmt, e.currentBet)
	}
	if sb.Bet != raiseAmt {
		t.Fatalf("sb bet %d", sb.Bet)
	}
	if e.turn != e.players[0].ID {
		t.Fatalf("next turn not bb (got %s)", e.turn)
	}
}

func TestAllIn(t *testing.T) {
	e := New()
	cfg := game.GameConfig{BaseScore: 5}
	if err := e.Init([]string{"a", "b"}, cfg); err != nil {
		t.Fatal(err)
	}
	e.dealerIdx = 0
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	sb := e.players[e.activeIdx]
	data, _ := json.Marshal(map[string]string{"bet_action": "all_in"})
	act := game.Action{Type: game.ActionBet, PlayerID: sb.ID, Data: data}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Valid {
		t.Fatal("all-in not valid")
	}
	if sb.Stack != 0 {
		t.Fatal("stack not zero")
	}
	if !sb.AllIn {
		t.Fatal("not all-in")
	}
	// pot = previous pot (small+big) + sb's remaining stack (1000 - small blind)
	expectedPot := int64(e.smallBlind + e.bigBlind + 1000 - e.smallBlind)
	if e.pot != expectedPot {
		t.Fatalf("pot expected %d got %d", expectedPot, e.pot)
	}
}

func TestFold(t *testing.T) {
	e := New()
	cfg := game.GameConfig{BaseScore: 5}
	if err := e.Init([]string{"a", "b"}, cfg); err != nil {
		t.Fatal(err)
	}
	e.dealerIdx = 0
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	sb := e.players[e.activeIdx]
	// fold
	data, _ := json.Marshal(map[string]string{"bet_action": "fold"})
	act := game.Action{Type: game.ActionFold, PlayerID: sb.ID, Data: data}
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Valid {
		t.Fatal("fold not valid")
	}
	if !sb.Folded {
		t.Fatal("not folded")
	}
	if !res.GameOver {
		t.Fatal("game not over")
	}
	var out map[string]interface{}
	if err := json.Unmarshal(res.Data, &out); err != nil {
		t.Fatal(err)
	}
	winner, ok := out["winner"].(string)
	if !ok || winner != "a" {
		t.Fatalf("expected winner a, got %v", winner)
	}
}

func TestRoundProgression(t *testing.T) {
	e := New()
	cfg := game.GameConfig{BaseScore: 10}
	if err := e.Init([]string{"a", "b"}, cfg); err != nil {
		t.Fatal(err)
	}
	e.dealerIdx = 0
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	// helper
	doAction := func(actionType string) {
		cur := e.players[e.activeIdx]
		data, _ := json.Marshal(map[string]string{"bet_action": actionType})
		act := game.Action{Type: game.ActionBet, PlayerID: cur.ID, Data: data}
		res, err := e.HandleAction(act)
		if err != nil {
			t.Fatalf("action error: %v", err)
		}
		if !res.Valid {
			t.Fatalf("action invalid: %s", res.Message)
		}
	}

	// preflop
	if string(e.round) != "preflop" {
		t.Fatal("not preflop")
	}
	doAction("call")  // sb
	doAction("check") // bb
	if string(e.round) != "flop" {
		t.Fatalf("expected flop, got %s", e.round)
	}
	if len(e.community) != 3 {
		t.Fatalf("community flop len %d", len(e.community))
	}

	// flop
	doAction("check")
	doAction("check")
	if string(e.round) != "turn" {
		t.Fatalf("expected turn, got %s", e.round)
	}
	if len(e.community) != 4 {
		t.Fatalf("community turn len %d", len(e.community))
	}

	// turn
	doAction("check")
	doAction("check")
	if string(e.round) != "river" {
		t.Fatalf("expected river, got %s", e.round)
	}
	if len(e.community) != 5 {
		t.Fatalf("community river len %d", len(e.community))
	}

	// river
	doAction("check")
	doAction("check")
	if !e.IsGameOver() {
		t.Fatal("game not over after river")
	}
	r := e.GetResult()
	if len(r.Scores) != 2 {
		t.Fatal("wrong scores count")
	}
}

func TestEvalHand(t *testing.T) {
	// 高牌 (无对、无顺、无同花)
	highCard := game.Cards{
		game.NewCard(game.Spade, game.Rank3),
		game.NewCard(game.Heart, game.Rank5),
		game.NewCard(game.Club, game.Rank7),
		game.NewCard(game.Diamond, game.Rank9),
		game.NewCard(game.Spade, game.RankJ),
	}
	// 一对
	pair := game.Cards{
		game.NewCard(game.Spade, game.Rank4),
		game.NewCard(game.Heart, game.Rank4),
		game.NewCard(game.Club, game.Rank6),
		game.NewCard(game.Diamond, game.Rank8),
		game.NewCard(game.Spade, game.Rank10),
	}
	// 顺子 4-5-6-7-8
	straight := game.Cards{
		game.NewCard(game.Heart, game.Rank4),
		game.NewCard(game.Spade, game.Rank5),
		game.NewCard(game.Club, game.Rank6),
		game.NewCard(game.Diamond, game.Rank7),
		game.NewCard(game.Spade, game.Rank8),
	}
	// 同花 (不是顺子)
	flush := game.Cards{
		game.NewCard(game.Spade, game.Rank2),
		game.NewCard(game.Spade, game.Rank4),
		game.NewCard(game.Spade, game.Rank6),
		game.NewCard(game.Spade, game.Rank8),
		game.NewCard(game.Spade, game.Rank10),
	}

	highScore := evalHand(highCard)
	pairScore := evalHand(pair)
	straightScore := evalHand(straight)
	flushScore := evalHand(flush)

	if highScore >= pairScore {
		t.Fatalf("高牌 %d 应小于一对 %d", highScore, pairScore)
	}
	if pairScore >= straightScore {
		t.Fatalf("一对 %d 应小于顺子 %d", pairScore, straightScore)
	}
	if straightScore >= flushScore {
		t.Fatalf("顺子 %d 应小于同花 %d", straightScore, flushScore)
	}
}

func TestAIDecide(t *testing.T) {
	e := New()
	cfg := game.GameConfig{BaseScore: 5}
	if err := e.Init([]string{"a", "b"}, cfg); err != nil {
		t.Fatal(err)
	}
	e.dealerIdx = 0
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	act, err := e.AIDecide(e.players[1].ID) // sb
	if err != nil {
		t.Fatal(err)
	}
	// 新 AI 可能 fold 或 bet，不再强制要求 call
	if act.Type != game.ActionFold && act.Type != game.ActionBet {
		t.Fatalf("expected ActionFold or ActionBet, got %v", act.Type)
	}
	if act.Type == game.ActionBet {
		var data map[string]interface{}
		if json.Unmarshal(act.Data, &data) != nil {
			t.Fatal("data unmarshal")
		}
		if _, ok := data["bet_action"]; !ok {
			t.Fatal("missing bet_action")
		}
	}
}

func TestFullAutoGame(t *testing.T) {
	e := New()
	players := []string{"p1", "p2", "p3"}
	cfg := game.GameConfig{BaseScore: 10}
	if err := e.Init(players, cfg); err != nil {
		t.Fatal(err)
	}
	e.dealerIdx = 0
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	const maxActions = 200
	for i := 0; i < maxActions && !e.IsGameOver(); i++ {
		turn := e.turn
		act, err := e.AIDecide(turn)
		if err != nil {
			t.Fatalf("ai decide error: %v", err)
		}
		res, err := e.HandleAction(act)
		if err != nil {
			t.Fatalf("handle error: %v", err)
		}
		if !res.Valid {
			t.Fatalf("invalid action at step %d: %s", i, res.Message)
		}
	}
	if !e.IsGameOver() {
		t.Fatal("game not over after max actions")
	}
	r := e.GetResult()
	if len(r.Scores) != 3 {
		t.Fatal("unexpected score count")
	}
}

// 新增：确保位置影响 AI 决策（翻牌前）
func TestPositionAffectsPreflop(t *testing.T) {
	e := New()
	cfg := game.GameConfig{BaseScore: 1}
	// 三人桌，SB 前位
	players := []string{"A", "B", "C"}
	if err := e.Init(players, cfg); err != nil {
		t.Fatal(err)
	}
	// 给定一手中等牌
	for _, p := range e.players {
		p.Hand = game.Cards{
			game.NewCard(game.Spade, game.Rank9),
			game.NewCard(game.Heart, game.Rank8),
		}
	}
	e.round = PreFlop
	e.phase = game.PhaseBetting

	// dealerIdx 设为 2，使得 SB（seat 0）为前位
	e.dealerIdx = 2
	act, err := e.AIDecide(players[0]) // SB
	if err != nil {
		t.Fatal(err)
	}
	// 前位中等牌可能弃牌
	if act.Type != game.ActionFold && act.Type != game.ActionBet {
		t.Fatalf("unexpected action type %v", act.Type)
	}

	// 改为后位：dealerIdx=0，座位1为后位
	e.dealerIdx = 0
	act2, err := e.AIDecide(players[1])
	if err != nil {
		t.Fatal(err)
	}
	// 后位可能跟注或加注
	if act2.Type == game.ActionFold {
		t.Fatal("expected at least a call for late position")
	}
}
