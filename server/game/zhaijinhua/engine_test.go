package zhaijinhua

import (
	"encoding/json"
	"fmt"
	"testing"

	"nakama-card-game/server/game"
)

// ---- helpers ----

func makePlayerIDs(n int) []string {
	ids := make([]string, n)
	for i := 0; i < n; i++ {
		ids[i] = fmt.Sprintf("p%d", i)
	}
	return ids
}

func mustInitEngine(t *testing.T, n int) *Engine {
	t.Helper()
	e := New()
	err := e.Init(makePlayerIDs(n), game.GameConfig{
		GameType:  "zhaijinhua",
		BaseScore: 1,
	})
	if err != nil {
		t.Fatalf("Init(%d): %v", n, err)
	}
	return e
}

// marshal helper (same as engine uses)
func marshal(v interface{}) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}

// ---- 1. Deck构建(52张无Joker) ----
func TestBuildDeck(t *testing.T) {
	deck := buildDeck()
	if len(deck) != 52 {
		t.Fatalf("expected 52 cards, got %d", len(deck))
	}

	// 检查花色和点数完整
	seen := make(map[game.Card]bool)
	for _, c := range deck {
		if c.Suit < game.Spade || c.Suit > game.Club {
			t.Errorf("invalid suit %d", c.Suit)
		}
		if c.Rank < game.Rank3 || c.Rank > game.Rank2 {
			t.Errorf("invalid rank %d", c.Rank)
		}
		if seen[c] {
			t.Errorf("duplicate card %v", c)
		}
		seen[c] = true
	}

	// 理应没有 Joker（大小王），本题未定义
}

// ---- 2. Init初始化(2-6人) ----
func TestInit(t *testing.T) {
	// 合法范围
	for n := 2; n <= 6; n++ {
		e := mustInitEngine(t, n)
		if len(e.players) != n {
			t.Errorf("players count expect %d, got %d", n, len(e.players))
		}
	}
	// 无效人数
	e := New()
	for _, n := range []int{0, 1, 7, 10} {
		err := e.Init(makePlayerIDs(n), game.GameConfig{BaseScore: 1})
		if err == nil {
			t.Errorf("expected error for %d players", n)
		}
	}
}

// ---- 3. DealCards(每人3张+底注扣除) ----
func TestDealCards(t *testing.T) {
	n := 4
	e := mustInitEngine(t, n)
	err := e.DealCards()
	if err != nil {
		t.Fatalf("DealCards error: %v", err)
	}

	// 每人3张
	for i, p := range e.players {
		if len(p.Hand) != 3 {
			t.Errorf("player %d has %d cards (want 3)", i, len(p.Hand))
		}
	}

	// 底注：每人扣1，pot = n
	expectedPot := int64(n)
	if e.pot != expectedPot {
		t.Errorf("pot = %d, want %d", e.pot, expectedPot)
	}
	for _, p := range e.players {
		if p.Stack != 1000-1 {
			t.Errorf("player %s stack = %d, want %d", p.ID, p.Stack, 999)
		}
	}
	if e.round != 0 {
		t.Errorf("round = %d want 0", e.round)
	}
	if e.turn != e.players[0].ID {
		t.Errorf("first turn = %s, want %s", e.turn, e.players[0].ID)
	}
}

// ---- 4. 看牌 see_cards ----
func TestSeeCards(t *testing.T) {
	e := mustInitEngine(t, 2)
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	// 当前玩家看牌
	cur := e.turn
	idx := 0
	if e.players[1].ID == cur {
		idx = 1
	}
	act := game.Action{
		Type:     game.ActionBet,
		PlayerID: cur,
		Data:     marshal(map[string]interface{}{"bet_action": "see_cards"}),
	}
	res, err := e.HandleAction(act)
	if err != nil || !res.Valid {
		t.Fatalf("see_cards: err=%v valid=%v", err, res.Valid)
	}
	if !e.players[idx].SeenCards {
		t.Fatal("SeenCards not set")
	}
	if e.turn == cur {
		t.Fatal("turn did not change after see_cards")
	}
}

// ---- 5. 下注bet/加注raise ----
func TestBet(t *testing.T) {
	e := mustInitEngine(t, 2)
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	cur := e.turn
	stackBefore := e.players[0].Stack
	potBefore := e.pot
	act := game.Action{
		Type:     game.ActionBet,
		PlayerID: cur,
		Data:     marshal(map[string]interface{}{"bet_action": "bet"}),
	}
	res, err := e.HandleAction(act)
	if err != nil || !res.Valid {
		t.Fatalf("bet: err=%v valid=%v", err, res.Valid)
	}
	// e.players[0] = bettor？可能轮到的是另一个
	// 简单检查pot增加
	if e.pot != potBefore+1 {
		t.Errorf("pot after bet = %d, want %d", e.pot, potBefore+1)
	}
	for _, p := range e.players {
		if p.ID == cur {
			if p.Stack != stackBefore-1 {
				t.Errorf("stack after bet = %d, want %d", p.Stack, stackBefore-1)
			}
		}
	}
}

func TestRaise(t *testing.T) {
	e := mustInitEngine(t, 2)
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	cur := e.turn
	stackBefore := e.players[0].Stack
	potBefore := e.pot
	raise := int64(3)
	act := game.Action{
		Type:     game.ActionBet,
		PlayerID: cur,
		Data: marshal(map[string]interface{}{
			"bet_action": "raise",
			"amount":     raise,
		}),
	}
	res, err := e.HandleAction(act)
	if err != nil || !res.Valid {
		t.Fatalf("raise: err=%v valid=%v", err, res.Valid)
	}
	if e.currentBet != raise {
		t.Errorf("currentBet = %d, want %d", e.currentBet, raise)
	}
	collected := raise // because player not seen
	if e.pot != potBefore+collected {
		t.Errorf("pot after raise = %d, want %d", e.pot, potBefore+collected)
	}
	for _, p := range e.players {
		if p.ID == cur {
			if p.Stack != stackBefore-collected {
				t.Errorf("stack after raise = %d, want %d", p.Stack, stackBefore-collected)
			}
		}
	}
}

// ---- 6. 弃牌fold ----
func TestFold(t *testing.T) {
	e := mustInitEngine(t, 3)
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	cur := e.turn
	act := game.Action{
		Type:     game.ActionFold,
		PlayerID: cur,
	}
	res, err := e.HandleAction(act)
	if err != nil || !res.Valid {
		t.Fatalf("fold: err=%v valid=%v", err, res.Valid)
	}
	for _, p := range e.players {
		if p.ID == cur {
			if !p.Folded {
				t.Fatal("player not folded")
			}
		}
	}
	if len(e.activePlayers()) != 2 {
		t.Fatalf("active players = %d, want 2", len(e.activePlayers()))
	}
	if e.turn == cur {
		t.Fatal("turn not moved after fold")
	}
	// 第二次弃牌 -> 直接结束
	cur2 := e.turn
	act2 := game.Action{
		Type:     game.ActionFold,
		PlayerID: cur2,
	}
	res2, err := e.HandleAction(act2)
	if err != nil || !res2.Valid {
		t.Fatalf("second fold: err=%v valid=%v", err, res2.Valid)
	}
	if !res2.GameOver || !e.IsGameOver() {
		t.Fatal("expected game over")
	}
}

// ---- 7. 比牌compare ----
func TestCompare(t *testing.T) {
	e := mustInitEngine(t, 2)
	e.DealCards()

	// 制造一手牌：豹子 Ace -> 最大
	e.players[0].Hand = game.Cards{
		game.NewCard(game.Spade, game.RankA),
		game.NewCard(game.Heart, game.RankA),
		game.NewCard(game.Diamond, game.RankA),
	}
	// 另一手：散牌
	e.players[1].Hand = game.Cards{
		game.NewCard(game.Spade, game.Rank3),
		game.NewCard(game.Heart, game.Rank5),
		game.NewCard(game.Diamond, game.Rank9),
	}
	// 当前回合预设为 p0
	e.activeIdx = 0
	e.turn = e.players[0].ID

	act := game.Action{
		Type:     game.ActionCompare,
		PlayerID: e.players[0].ID,
		Data:     marshal(map[string]interface{}{"target": e.players[1].ID}),
	}
	res, err := e.HandleAction(act)
	if err != nil || !res.Valid {
		t.Fatalf("compare error: %v", err)
	}
	// 对方应该被淘汰
	if !e.players[1].Folded {
		t.Fatal("loser not folded")
	}
	if e.players[0].Folded {
		t.Fatal("winner folded incorrectly")
	}
	if e.IsGameOver() {
		// 只剩1人应结束
	}
}

// ---- 8. evalHand牌型评估 ----
func TestEvalHand(t *testing.T) {
	// 豹子A
	hand := game.Cards{
		game.NewCard(game.Spade, game.RankA),
		game.NewCard(game.Heart, game.RankA),
		game.NewCard(game.Diamond, game.RankA),
	}
	if r := evalHand(hand); r != RankTripleA {
		t.Errorf("TripleA: got %v", r)
	}
	// 豹子K
	hand = game.Cards{
		game.NewCard(game.Spade, game.RankK),
		game.NewCard(game.Heart, game.RankK),
		game.NewCard(game.Diamond, game.RankK),
	}
	if r := evalHand(hand); r != RankTriple {
		t.Errorf("TripleK: got %v", r)
	}
	// 同花顺
	hand = game.Cards{
		game.NewCard(game.Spade, game.Rank4),
		game.NewCard(game.Spade, game.Rank5),
		game.NewCard(game.Spade, game.Rank6),
	}
	if r := evalHand(hand); r != RankStraightFlush {
		t.Errorf("StraightFlush: got %v", r)
	}
	// 同花
	hand = game.Cards{
		game.NewCard(game.Heart, game.Rank7),
		game.NewCard(game.Heart, game.Rank9),
		game.NewCard(game.Heart, game.RankJ),
	}
	if r := evalHand(hand); r != RankFlush {
		t.Errorf("Flush: got %v", r)
	}
	// 顺子
	hand = game.Cards{
		game.NewCard(game.Spade, game.Rank4),
		game.NewCard(game.Heart, game.Rank5),
		game.NewCard(game.Diamond, game.Rank6),
	}
	if r := evalHand(hand); r != RankStraight {
		t.Errorf("Straight: got %v", r)
	}
	// 对子
	hand = game.Cards{
		game.NewCard(game.Spade, game.Rank7),
		game.NewCard(game.Heart, game.Rank7),
		game.NewCard(game.Diamond, game.RankJ),
	}
	if r := evalHand(hand); r != RankPair {
		t.Errorf("Pair: got %v", r)
	}
	// 散牌
	hand = game.Cards{
		game.NewCard(game.Spade, game.Rank3),
		game.NewCard(game.Heart, game.Rank8),
		game.NewCard(game.Diamond, game.RankK),
	}
	if r := evalHand(hand); r != RankHighCard {
		t.Errorf("HighCard: got %v", r)
	}
}

// ---- 9. AI决策 ----
func TestAIDecide(t *testing.T) {
	// 弱牌应 fold
	weakEngine := mustInitEngine(t, 3)
	if err := weakEngine.DealCards(); err != nil {
		t.Fatal(err)
	}
	weakEngine.players[0].Hand = game.Cards{
		game.NewCard(game.Spade, game.Rank3),
		game.NewCard(game.Heart, game.Rank5),
		game.NewCard(game.Diamond, game.Rank7),
	}
	actWeak, err := weakEngine.AIDecide(weakEngine.players[0].ID)
	if err != nil {
		t.Fatalf("AIDecide weak: %v", err)
	}
	if actWeak.Type != game.ActionFold {
		t.Errorf("weak hand should fold, got %s", actWeak.Type)
	}

	// 强牌不应 fold
	strongEngine := mustInitEngine(t, 3)
	if err := strongEngine.DealCards(); err != nil {
		t.Fatal(err)
	}
	strongEngine.players[0].Hand = game.Cards{
		game.NewCard(game.Spade, game.RankA),
		game.NewCard(game.Heart, game.RankA),
		game.NewCard(game.Diamond, game.RankA),
	}
	actStrong, err := strongEngine.AIDecide(strongEngine.players[0].ID)
	if err != nil {
		t.Fatalf("AIDecide strong: %v", err)
	}
	if actStrong.Type == game.ActionFold {
		t.Errorf("strong hand should not fold, got %s", actStrong.Type)
	}

	// 一般决策流程（保证返回有效动作）
	n := 3 // use 3 players so a fold does not end the game immediately
	e := mustInitEngine(t, n)
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	pid := e.players[0].ID
	act, err := e.AIDecide(pid)
	if err != nil {
		t.Fatalf("AI error: %v", err)
	}
	if act.PlayerID != pid {
		t.Errorf("AI playerID mismatch: got %s want %s", act.PlayerID, pid)
	}

	// verify that the returned action is of a known type and contains valid data
	switch act.Type {
	case game.ActionFold:
		// fold does not require data, but AI may include an empty payload
		if len(act.Data) > 0 {
			t.Logf("fold action had non-empty data: %s", string(act.Data))
		}
	case game.ActionBet:
		var d map[string]interface{}
		if err := json.Unmarshal(act.Data, &d); err != nil {
			t.Fatalf("invalid bet data: %v", err)
		}
		betAction, ok := d["bet_action"].(string)
		if !ok || (betAction != "bet" && betAction != "raise" && betAction != "see_cards") {
			t.Errorf("unexpected bet_action: %v", betAction)
		}
	case game.ActionCompare:
		var d map[string]interface{}
		if err := json.Unmarshal(act.Data, &d); err != nil {
			t.Fatalf("invalid compare data: %v", err)
		}
		target, ok := d["target"].(string)
		if !ok || target == "" {
			t.Errorf("compare missing target")
		}
	default:
		t.Errorf("unknown action type %s", act.Type)
	}

	// ensure the action can be applied successfully
	res, err := e.HandleAction(act)
	if err != nil {
		t.Fatalf("HandleAction returned error: %v", err)
	}
	if !res.Valid {
		t.Fatalf("AI action invalid: %s", res.Message)
	}
}

// ---- 10. 完整AI自动对局 ----

func TestAIGame(t *testing.T) {
	n := 3
	e := mustInitEngine(t, n)
	if err := e.DealCards(); err != nil {
		t.Fatal(err)
	}
	maxRounds := 500
	rounds := 0
	for !e.IsGameOver() && rounds < maxRounds {
		rounds++
		pid := e.turn
		act, err := e.AIDecide(pid)
		if err != nil {
			t.Fatalf("round %d AIDecide error: %v", rounds, err)
		}
		res, err := e.HandleAction(act)
		if err != nil {
			t.Fatalf("round %d error: %v", rounds, err)
		}
		if !res.Valid {
			t.Fatalf("round %d invalid: %s", rounds, res.Message)
		}
	}
	if rounds == maxRounds {
		t.Fatal("did not finish within max rounds")
	}
	result := e.GetResult()
	if result == nil {
		t.Fatal("no result")
	}
	// 总筹码差应为0
	var sum int64
	for _, v := range result.Scores {
		sum += v
	}
	if sum != 0 {
		t.Fatalf("score sum = %d, expected 0", sum)
	}
	t.Logf("finished in %d rounds", rounds)
	// 确保有胜者
	if len(e.activePlayers()) != 1 && !e.IsGameOver() {
		t.Fatal("expected one active player at game over")
	}
}
