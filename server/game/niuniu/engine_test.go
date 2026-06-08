package niuniu

import (
	"encoding/json"
	"sort"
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

// 额外测试：无牛
func TestOxZero(t *testing.T) {
	// 1,2,5,8,9 任意三张之和均不能整除10
	hand := game.Cards{
		game.NewCard(game.Spade, game.RankA),
		game.NewCard(game.Spade, game.Rank2),
		game.NewCard(game.Spade, game.Rank5),
		game.NewCard(game.Spade, game.Rank8),
		game.NewCard(game.Spade, game.Rank9),
	}
	if got := calcOxType(hand); got != "无牛" {
		t.Errorf("expected 无牛, got %s", got)
	}
}

// 牛2：2+3+5=10，剩余 4+8=12 -> 牛2
func TestOxTwo(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.Rank2),
		game.NewCard(game.Heart, game.Rank3),
		game.NewCard(game.Club, game.Rank5),
		game.NewCard(game.Diamond, game.Rank4),
		game.NewCard(game.Spade, game.Rank8),
	}
	if got := calcOxType(hand); got != "牛2" {
		t.Errorf("expected 牛2, got %s", got)
	}
}

// 牛3：1+4+5=10，剩余 1+2=3 -> 牛3
func TestOxThree(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.RankA),
		game.NewCard(game.Heart, game.Rank4),
		game.NewCard(game.Club, game.Rank5),
		game.NewCard(game.Diamond, game.RankA),
		game.NewCard(game.Spade, game.Rank2),
	}
	if got := calcOxType(hand); got != "牛3" {
		t.Errorf("expected 牛3, got %s", got)
	}
}

// 牛5：2+8+10=20，剩余 6+9=15 -> 牛5
func TestOxFive(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.Rank2),
		game.NewCard(game.Heart, game.Rank8),
		game.NewCard(game.Club, game.Rank10),
		game.NewCard(game.Diamond, game.Rank6),
		game.NewCard(game.Spade, game.Rank9),
	}
	if got := calcOxType(hand); got != "牛5" {
		t.Errorf("expected 牛5, got %s", got)
	}
}

// 牛7：3+7+10=20，剩余 1+6=7 -> 牛7
func TestOxSeven(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.Rank3),
		game.NewCard(game.Heart, game.Rank7),
		game.NewCard(game.Club, game.Rank10),
		game.NewCard(game.Diamond, game.RankA),
		game.NewCard(game.Spade, game.Rank6),
	}
	if got := calcOxType(hand); got != "牛7" {
		t.Errorf("expected 牛7, got %s", got)
	}
}

// 五花牛（全 JQK）
func TestOxFiveFlowerAllPictures(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.RankJ),
		game.NewCard(game.Heart, game.RankJ),
		game.NewCard(game.Club, game.RankQ),
		game.NewCard(game.Diamond, game.RankK),
		game.NewCard(game.Spade, game.RankK),
	}
	if got := calcOxType(hand); got != "五花牛" {
		t.Errorf("expected 五花牛, got %s", got)
	}
}

// 抢庄同分时 banker 的确定
func TestBiddingTie(t *testing.T) {
	e := New().(*Engine)
	players := []string{"p1", "p2", "p3"}
	if err := e.Init(players, game.GameConfig{BaseScore: 5}); err != nil {
		t.Fatal(err)
	}
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	// p1 和 p2 均出 4 分
	bid := func(pid string, multiplier int) {
		data, _ := json.Marshal(map[string]int{"multiplier": multiplier})
		act := game.Action{
			Type:     game.ActionBet,
			PlayerID: pid,
			Data:     json.RawMessage(data),
		}
		res, err := e.HandleAction(act)
		if err != nil {
			t.Fatal(err)
		}
		if !res.Valid {
			t.Fatalf("bid invalid for %s: %s", pid, res.Message)
		}
	}
	bid("p1", 4)
	bid("p2", 4)
	bid("p3", 3)
	if e.banker != "p1" && e.banker != "p2" {
		t.Errorf("expected banker p1 or p2, got %s", e.banker)
	}
}

// 新增测试：同牛型时逐张比最大点数
func TestHandMaxCompare(t *testing.T) {
	handA := game.Cards{
		game.NewCard(game.Spade, game.RankK),
		game.NewCard(game.Spade, game.RankQ),
		game.NewCard(game.Spade, game.Rank5),
		game.NewCard(game.Heart, game.Rank3),
		game.NewCard(game.Heart, game.Rank4),
	}
	handB := game.Cards{
		game.NewCard(game.Diamond, game.RankK),
		game.NewCard(game.Diamond, game.RankQ),
		game.NewCard(game.Diamond, game.Rank2),
		game.NewCard(game.Diamond, game.Rank3),
		game.NewCard(game.Diamond, game.Rank4),
	}
	if handMaxCompare(handA, handB) <= 0 {
		t.Fatalf("expected handA > handB")
	}
}

// 新增测试：牌型及点数完全一致时，庄家胜
func TestOxTieBreakDealerWins(t *testing.T) {
	eng := New().(*Engine)
	if err := eng.Init([]string{"a", "b"}, game.GameConfig{BaseScore: 1}); err != nil {
		t.Fatal(err)
	}
	// 两副完全相同点数的牌型
	eng.playerCards["a"] = game.Cards{
		game.NewCard(game.Spade, game.RankK),
		game.NewCard(game.Spade, game.RankQ),
		game.NewCard(game.Spade, game.Rank6),
		game.NewCard(game.Spade, game.Rank4),
		game.NewCard(game.Spade, game.RankJ),
	}
	eng.playerCards["b"] = game.Cards{
		game.NewCard(game.Diamond, game.RankK),
		game.NewCard(game.Diamond, game.RankQ),
		game.NewCard(game.Diamond, game.Rank6),
		game.NewCard(game.Diamond, game.Rank4),
		game.NewCard(game.Diamond, game.RankJ),
	}
	sort.Sort(eng.playerCards["a"])
	sort.Sort(eng.playerCards["b"])

	eng.bids["a"] = 1
	eng.bids["b"] = 1
	eng.banker = "a"
	eng.oxTypes["a"] = calcOxType(eng.playerCards["a"])
	eng.oxTypes["b"] = calcOxType(eng.playerCards["b"])
	eng.computeResult()

	if eng.result == nil {
		t.Fatal("expected result")
	}
	if eng.result.Scores["a"] != 1 {
		t.Fatalf("banker should win 1, got %d", eng.result.Scores["a"])
	}
	if eng.result.Scores["b"] != -1 {
		t.Fatalf("player should lose 1, got %d", eng.result.Scores["b"])
	}
}
