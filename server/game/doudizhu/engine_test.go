package doudizhu

import (
	"encoding/json"
	"testing"

	"nakama-card-game/server/game"
)

func TestBuildDeck(t *testing.T) {
	d := buildDeck()
	if len(d) != TotalCards {
		t.Errorf("deck size = %d, want %d", len(d), TotalCards)
	}

	// 检查双王
	hasSmall := false
	hasBig := false
	for _, c := range d {
		if c.Rank == game.RankSmallJoker {
			hasSmall = true
		}
		if c.Rank == game.RankBigJoker {
			hasBig = true
		}
	}
	if !hasSmall || !hasBig {
		t.Error("missing jokers in deck")
	}
}

func TestParseCard(t *testing.T) {
	tests := []struct {
		input string
		ok    bool
		rank  game.Rank
		suit  game.Suit
	}{
		{"S3", true, game.Rank3, game.Spade},
		{"HA", true, game.RankA, game.Heart},
		{"D10", true, game.Rank10, game.Diamond},
		{"CK", true, game.RankK, game.Club},
		{"SJ", true, game.RankSmallJoker, game.Joker},
		{"BJ", true, game.RankBigJoker, game.Joker},
		{"X3", false, 0, 0},
		{"S99", false, 0, 0},
	}

	for _, tt := range tests {
		c, err := parseOneCard(tt.input)
		if tt.ok && err != nil {
			t.Errorf("parseOneCard(%q) error: %v", tt.input, err)
		}
		if !tt.ok && err == nil {
			t.Errorf("parseOneCard(%q) should fail", tt.input)
		}
		if tt.ok && c.Rank != tt.rank {
			t.Errorf("parseOneCard(%q) rank = %d, want %d", tt.input, c.Rank, tt.rank)
		}
	}
}

func TestClassifySingle(t *testing.T) {
	cards := game.Cards{game.NewCard(game.Spade, game.Rank3)}
	ht := classify(cards)
	if ht != TypeSingle {
		t.Errorf("single card classify = %s, want single", ht)
	}
}

func TestClassifyPair(t *testing.T) {
	cards := game.Cards{
		game.NewCard(game.Spade, game.Rank5),
		game.NewCard(game.Heart, game.Rank5),
	}
	ht := classify(cards)
	if ht != TypePair {
		t.Errorf("pair classify = %s, want pair", ht)
	}
}

func TestClassifyTriple(t *testing.T) {
	cards := game.Cards{
		game.NewCard(game.Spade, game.RankK),
		game.NewCard(game.Heart, game.RankK),
		game.NewCard(game.Diamond, game.RankK),
	}
	ht := classify(cards)
	if ht != TypeTriple {
		t.Errorf("triple classify = %s, want triple", ht)
	}
}

func TestClassifyBomb(t *testing.T) {
	cards := game.Cards{
		game.NewCard(game.Spade, game.Rank8),
		game.NewCard(game.Heart, game.Rank8),
		game.NewCard(game.Diamond, game.Rank8),
		game.NewCard(game.Club, game.Rank8),
	}
	ht := classify(cards)
	if ht != TypeBomb {
		t.Errorf("bomb classify = %s, want bomb", ht)
	}
}

func TestClassifyRocket(t *testing.T) {
	cards := game.Cards{
		game.NewCard(game.Joker, game.RankSmallJoker),
		game.NewCard(game.Joker, game.RankBigJoker),
	}
	ht := classify(cards)
	if ht != TypeRocket {
		t.Errorf("rocket classify = %s, want rocket", ht)
	}
}

func TestClassifyStraight(t *testing.T) {
	cards := game.Cards{
		game.NewCard(game.Spade, game.Rank3),
		game.NewCard(game.Heart, game.Rank4),
		game.NewCard(game.Diamond, game.Rank5),
		game.NewCard(game.Club, game.Rank6),
		game.NewCard(game.Spade, game.Rank7),
	}
	ht := classify(cards)
	if ht != TypeStraight {
		t.Errorf("straight classify = %s, want straight", ht)
	}
}

func TestStraightWith2ShouldFail(t *testing.T) {
	cards := game.Cards{
		game.NewCard(game.Spade, game.RankQ),
		game.NewCard(game.Heart, game.RankK),
		game.NewCard(game.Diamond, game.RankA),
		game.NewCard(game.Club, game.Rank2),
		game.NewCard(game.Spade, game.Rank3),
	}
	ht := classify(cards)
	if ht == TypeStraight {
		t.Error("straight with 2 should be invalid")
	}
}

func TestConsecutivePairs(t *testing.T) {
	cards := game.Cards{
		game.NewCard(game.Spade, game.Rank5),
		game.NewCard(game.Heart, game.Rank5),
		game.NewCard(game.Diamond, game.Rank6),
		game.NewCard(game.Club, game.Rank6),
		game.NewCard(game.Spade, game.Rank7),
		game.NewCard(game.Heart, game.Rank7),
	}
	ht := classify(cards)
	if ht != TypeConsecutivePairs {
		t.Errorf("consecutive pairs classify = %s, want consecutive_pairs", ht)
	}
}

func TestCanBeatBombOverNormal(t *testing.T) {
	bomb := game.Cards{
		game.NewCard(game.Spade, game.Rank4),
		game.NewCard(game.Heart, game.Rank4),
		game.NewCard(game.Diamond, game.Rank4),
		game.NewCard(game.Club, game.Rank4),
	}
	single := game.Cards{game.NewCard(game.Spade, game.Rank2)}
	if !canBeat(bomb, TypeBomb, single, TypeSingle) {
		t.Error("bomb should beat single")
	}
}

func TestCanBeatRocketOverBomb(t *testing.T) {
	rocket := game.Cards{
		game.NewCard(game.Joker, game.RankSmallJoker),
		game.NewCard(game.Joker, game.RankBigJoker),
	}
	bomb := game.Cards{
		game.NewCard(game.Spade, game.Rank2),
		game.NewCard(game.Heart, game.Rank2),
		game.NewCard(game.Diamond, game.Rank2),
		game.NewCard(game.Club, game.Rank2),
	}
	if !canBeat(rocket, TypeRocket, bomb, TypeBomb) {
		t.Error("rocket should beat bomb")
	}
}

func TestCanBeatBiggerBomb(t *testing.T) {
	bigBomb := game.Cards{
		game.NewCard(game.Spade, game.RankK),
		game.NewCard(game.Heart, game.RankK),
		game.NewCard(game.Diamond, game.RankK),
		game.NewCard(game.Club, game.RankK),
	}
	smallBomb := game.Cards{
		game.NewCard(game.Spade, game.Rank5),
		game.NewCard(game.Heart, game.Rank5),
		game.NewCard(game.Diamond, game.Rank5),
		game.NewCard(game.Club, game.Rank5),
	}
	if !canBeat(bigBomb, TypeBomb, smallBomb, TypeBomb) {
		t.Error("bigger bomb should beat smaller bomb")
	}
}

func TestCanBeatDifferentType(t *testing.T) {
	pair := game.Cards{
		game.NewCard(game.Spade, game.RankK),
		game.NewCard(game.Heart, game.RankK),
	}
	single := game.Cards{game.NewCard(game.Spade, game.RankA)}
	if canBeat(pair, TypePair, single, TypeSingle) {
		t.Error("pair should not beat single (different types)")
	}
}

func TestRemoveCards(t *testing.T) {
	hand := game.Cards{
		game.NewCard(game.Spade, game.Rank3),
		game.NewCard(game.Heart, game.Rank5),
		game.NewCard(game.Diamond, game.RankK),
		game.NewCard(game.Club, game.RankA),
	}
	toRemove := game.Cards{game.NewCard(game.Heart, game.Rank5)}
	remaining, ok := removeCards(hand, toRemove)
	if !ok || len(remaining) != 3 {
		t.Errorf("removeCards failed: ok=%v, len=%d", ok, len(remaining))
	}
}

func TestRemoveCardsNotInHand(t *testing.T) {
	hand := game.Cards{game.NewCard(game.Spade, game.Rank3)}
	toRemove := game.Cards{game.NewCard(game.Spade, game.Rank4)}
	_, ok := removeCards(hand, toRemove)
	if ok {
		t.Error("should fail when removing card not in hand")
	}
}

func TestEngineInit(t *testing.T) {
	e := New()
	players := []string{"p1", "p2", "p3"}
	config := game.GameConfig{GameType: "doudizhu", BaseScore: 1, MaxPlayers: 3}

	if err := e.Init(players, config); err != nil {
		t.Fatalf("Init failed: %v", err)
	}
	if e.GameType() != "doudizhu" {
		t.Errorf("game type = %s", e.GameType())
	}
}

func TestEngineDealCards(t *testing.T) {
	e := New()
	e.Init([]string{"p1", "p2", "p3"}, game.GameConfig{GameType: "doudizhu", BaseScore: 1})

	if err := e.DealCards(); err != nil {
		t.Fatalf("DealCards failed: %v", err)
	}

	if len(e.hands["p1"]) != 17 {
		t.Errorf("p1 hand size = %d, want 17", len(e.hands["p1"]))
	}
	if len(e.hands["p2"]) != 17 {
		t.Errorf("p2 hand size = %d, want 17", len(e.hands["p2"]))
	}
	if len(e.hands["p3"]) != 17 {
		t.Errorf("p3 hand size = %d, want 17", len(e.hands["p3"]))
	}
	if len(e.bottomCards) != 3 {
		t.Errorf("bottom cards = %d, want 3", len(e.bottomCards))
	}
	if e.phase != game.PhaseBidding {
		t.Errorf("phase after deal = %s, want bidding", e.phase)
	}
}

func TestBiddingFlow(t *testing.T) {
	e := New()
	e.Init([]string{"p1", "p2", "p3"}, game.GameConfig{GameType: "doudizhu", BaseScore: 1})
	e.DealCards()

	// p1 叫 2 分
	bid1, _ := json.Marshal(map[string]int{"score": 2})
	e.HandleAction(game.Action{Type: game.ActionBid, PlayerID: e.turn, Data: bid1})

	// p2 叫 3 分
	bid2, _ := json.Marshal(map[string]int{"score": 3})
	e.HandleAction(game.Action{Type: game.ActionBid, PlayerID: e.turn, Data: bid2})

	// p3 不叫
	bid3, _ := json.Marshal(map[string]int{"score": 0})
	result, _ := e.HandleAction(game.Action{Type: game.ActionBid, PlayerID: e.turn, Data: bid3})

	if !result.Valid {
		t.Errorf("bidding result invalid: %s", result.Message)
	}
	if e.landlord == "" {
		t.Error("should have a landlord")
	}
	if len(e.hands[e.landlord]) != 20 {
		t.Errorf("landlord hand size = %d, want 20", len(e.hands[e.landlord]))
	}
}

func TestPlaySingleCard(t *testing.T) {
	e := New()
	e.Init([]string{"p1", "p2", "p3"}, game.GameConfig{GameType: "doudizhu", BaseScore: 1})
	e.DealCards()
	e.phase = game.PhasePlaying

	// 找出当前玩家的手牌中最小的一张
	hand := e.hands[e.turn]
	card := hand[0]

	playData, _ := json.Marshal(map[string][]string{
		"cards": {card.String()},
	})
	result, _ := e.HandleAction(game.Action{
		Type: game.ActionPlayCards, PlayerID: e.turn, Data: playData,
	})

	if !result.Valid {
		t.Errorf("play single card failed: %s", result.Message)
	}
}

func TestPassNotAllowedNewRound(t *testing.T) {
	e := New()
	e.Init([]string{"p1", "p2", "p3"}, game.GameConfig{GameType: "doudizhu", BaseScore: 1})
	e.DealCards()
	e.phase = game.PhasePlaying

	result, _ := e.HandleAction(game.Action{
		Type: game.ActionPass, PlayerID: e.turn,
	})

	if result.Valid {
		t.Error("pass should not be allowed on new round")
	}
}

func TestAIBidDecision(t *testing.T) {
	e := New()
	e.Init([]string{"p1", "p2", "p3"}, game.GameConfig{GameType: "doudizhu", BaseScore: 1})
	e.DealCards()

	for _, p := range e.players {
		action, err := e.AIDecide(p)
		if err != nil {
			t.Errorf("AIDecide(%s) error: %v", p, err)
		}
		if action.Type != game.ActionBid {
			t.Errorf("AI should bid in bidding phase, got %s", action.Type)
		}
		var bid struct{ Score int }
		json.Unmarshal(action.Data, &bid)
		if bid.Score < 0 || bid.Score > 3 {
			t.Errorf("AI bid score out of range: %d", bid.Score)
		}
	}
}

func TestGetPublicState(t *testing.T) {
	e := New()
	e.Init([]string{"p1", "p2", "p3"}, game.GameConfig{GameType: "doudizhu", BaseScore: 1})
	e.DealCards()

	state := e.GetPublicState()
	if len(state) == 0 {
		t.Error("public state should not be empty")
	}

	var decoded map[string]interface{}
	if err := json.Unmarshal(state, &decoded); err != nil {
		t.Errorf("public state JSON invalid: %v", err)
	}
}

// ─── AI 托管完整对局测试 ───

func TestFullAIGame(t *testing.T) {
	e := New()
	e.Init([]string{"p1", "p2", "p3"}, game.GameConfig{GameType: "doudizhu", BaseScore: 1})
	e.DealCards()

	maxRounds := 3000
	for round := 0; round < maxRounds; round++ {
		if e.IsGameOver() {
			result := e.GetResult()
			t.Logf("Game over after %d rounds, winners: %v, scores: %v",
				round, result.Winners, result.Scores)
			return
		}

		if e.turn == "" {
			if e.phase == game.PhaseBidding {
				t.Log("Empty turn in bidding, forcing redeal")
				e.DealCards()
				continue
			}
			t.Fatalf("empty turn in phase %s, round %d", e.phase, round)
		}

		action, err := e.AIDecide(e.turn)
		if err != nil {
			action = game.Action{Type: game.ActionPass, PlayerID: e.turn}
		}

		result, _ := e.HandleAction(action)
		if !result.Valid {
			result, _ = e.HandleAction(game.Action{Type: game.ActionPass, PlayerID: e.turn})
			if !result.Valid {
				hand := e.hands[e.turn]
				if len(hand) > 0 {
					card := hand[0].String()
					data, _ := json.Marshal(map[string][]string{"cards": {card}})
					result, _ = e.HandleAction(game.Action{Type: game.ActionPlayCards, PlayerID: e.turn, Data: data})
				}
			}
		}
		if result.GameOver {
			t.Logf("Game over at round %d!", round)
			return
		}
	}

	t.Errorf("game did not finish within %d rounds", maxRounds)
}
