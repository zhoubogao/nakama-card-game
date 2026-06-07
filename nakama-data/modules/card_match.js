var cardMatchInit = function(ctx, logger, nk, params) {
    var gt = params.game_type || "doudizhu";
    logger.info("Match: %s", gt);
    var s = {
        game: gt,
        players: [],
        phase: "waiting",
        turn: "",
        hands: {},
        bottomCards: [],
        landlord: "",
        lastPlay: null,
        lastPlayer: "",
        passCount: 0,
        currentBid: 0,
        bidWinner: "",
        bids: {},
        seenBids: 0,
        baseScore: 1,
        scores: {},
        deck: [],
        remain: {}
    };
    return { state: s, tickRate: 10, label: gt, maxPlayers: 3 };
};

var cardOrder = {
    '3': 1,
    '4': 2,
    '5': 3,
    '6': 4,
    '7': 5,
    '8': 6,
    '9': 7,
    '10': 8,
    'J': 9,
    'Q': 10,
    'K': 11,
    'A': 12,
    '2': 13,
    'BlackJoker': 14,
    'RedJoker': 15
};

var buildDeck = function() {
    var suits = ['♠', '♥', '♦', '♣'];
    var ranks = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
    var deck = [];
    for (var si = 0; si < suits.length; si++) {
        for (var ri = 0; ri < ranks.length; ri++) {
            deck.push({
                suit: suits[si],
                rank: ranks[ri],
                display: suits[si] + ranks[ri]
            });
        }
    }
    deck.push({ suit: '', rank: 'BlackJoker', display: '🃏' });
    deck.push({ suit: '', rank: 'RedJoker', display: '👑' });
    return deck;
};

var shuffle = function(arr) {
    var i = arr.length;
    while (i) {
        var j = Math.floor(Math.random() * i--);
        var tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
    }
    return arr;
};

var sortHand = function(hand) {
    hand.sort(function(a, b) {
        var oa = cardOrder[a.rank] || 0;
        var ob = cardOrder[b.rank] || 0;
        return oa - ob;
    });
    return hand;
};

var dealCards = function(state) {
    var deck = buildDeck();
    shuffle(deck);

    state.hands = {};
    state.remain = {};
    for (var i = 0; i < state.players.length; i++) {
        var pid = state.players[i];
        state.hands[pid] = [];
    }

    var p = 0;
    for (var i = 0; i < 51; i++) {
        var pid = state.players[p];
        state.hands[pid].push(deck[i]);
        p = (p + 1) % state.players.length;
    }

    state.bottomCards = deck.slice(51, 54);

    for (var i = 0; i < state.players.length; i++) {
        var pid = state.players[i];
        sortHand(state.hands[pid]);
        state.remain[pid] = state.hands[pid].length;
    }

    state.phase = "bidding";
    state.turn = state.players[0];
    state.currentBid = 0;
    state.bidWinner = "";
    state.bids = {};
    state.seenBids = 0;
    state.lastPlay = null;
    state.lastPlayer = "";
    state.passCount = 0;
    state.landlord = "";
    state.baseScore = state.baseScore || 1;
};

var cardMatchJoinAttempt = function(ctx, logger, nk, d, tick, state, presence, md) {
    return { state: state, allow: true };
};

var cardMatchJoin = function(ctx, logger, nk, d, tick, state, presences) {
    for (var i = 0; i < presences.length; i++) {
        state.players.push(presences[i].userId);
        state.scores[presences[i].userId] = 0;
    }
    if (state.players.length >= 3 && state.phase === "waiting") {
        dealCards(state);
    }
    return { state: state };
};

var cardMatchLeave = function(ctx, logger, nk, d, tick, state, presences) {
    return { state: state };
};

var cardMatchLoop = function(ctx, logger, nk, d, tick, state, msgs) {
    for (var i = 0; i < msgs.length; i++) {
        var m = msgs[i];
        var data = {};
        try {
            data = JSON.parse(m.data || "{}");
        } catch (e) {}

        if (m.opCode === 2 && state.phase === "bidding") {
            if (m.userId !== state.turn) continue;
            var score = data.score || 0;
            score = Math.max(0, Math.min(3, score));
            if (score > state.currentBid) {
                state.currentBid = score;
                state.bidWinner = m.userId;
            }
            state.seenBids = (state.seenBids || 0) + 1;
            var idx = state.players.indexOf(m.userId);
            state.turn = state.players[(idx + 1) % state.players.length];

            if (state.seenBids >= state.players.length) {
                if (state.currentBid === 0) {
                    // no one bid, re-deal
                    dealCards(state);
                    continue;
                } else {
                    state.landlord = state.bidWinner;
                    var landlordHand = state.hands[state.landlord];
                    for (var bi = 0; bi < state.bottomCards.length; bi++) {
                        landlordHand.push(state.bottomCards[bi]);
                    }
                    sortHand(landlordHand);
                    state.remain[state.landlord] = landlordHand.length;
                    state.phase = "playing";
                    state.turn = state.landlord;
                    state.passCount = 0;
                    state.lastPlay = null;
                    state.lastPlayer = "";
                }
            }
        } else if (m.opCode === 3 && state.phase === "playing") {
            if (m.userId !== state.turn) continue;
            var cards = data.cards || [];
            var hand = state.hands[m.userId] || [];
            var toRemove = [];
            var usedFlags = [];
            var valid = true;

            for (var ci = 0; ci < cards.length; ci++) {
                var foundIdx = -1;
                for (var hi = 0; hi < hand.length; hi++) {
                    if (usedFlags[hi]) continue;
                    if (hand[hi].display === cards[ci]) {
                        foundIdx = hi;
                        break;
                    }
                }
                if (foundIdx === -1) {
                    valid = false;
                    break;
                }
                toRemove.push(foundIdx);
                usedFlags[foundIdx] = true;
            }

            if (!valid) {
                continue;
            }

            toRemove.sort(function(a,b){ return b - a; });
            for (var ri = 0; ri < toRemove.length; ri++) {
                hand.splice(toRemove[ri], 1);
            }

            state.remain[m.userId] = hand.length;
            state.lastPlay = { player: m.userId, cards: cards };
            state.lastPlayer = m.userId;
            state.passCount = 0;
            var idx1 = state.players.indexOf(m.userId);
            state.turn = state.players[(idx1 + 1) % state.players.length];

            if (hand.length === 0) {
                state.phase = "result";
                if (m.userId === state.landlord) {
                    state.scores[m.userId] = (state.scores[m.userId] || 0) + state.baseScore * 2;
                } else {
                    for (var pi = 0; pi < state.players.length; pi++) {
                        var p = state.players[pi];
                        if (p !== state.landlord) {
                            state.scores[p] = (state.scores[p] || 0) + state.baseScore * 1;
                        }
                    }
                }
            }
        } else if (m.opCode === 4 && state.phase === "playing") {
            if (m.userId !== state.turn) continue;
            state.passCount = (state.passCount || 0) + 1;
            var idx2 = state.players.indexOf(m.userId);
            state.turn = state.players[(idx2 + 1) % state.players.length];
            if (state.passCount >= 2) {
                // round ends, turn goes back to the player who last played
                if (state.lastPlay && state.lastPlay.player) {
                    state.turn = state.lastPlay.player;
                }
                state.lastPlay = null;
                state.lastPlayer = "";
                state.passCount = 0;
            }
        }
    }

    d.broadcastMessage(0, JSON.stringify({
        phase: state.phase,
        turn: state.turn,
        players: state.players,
        landlord: state.landlord,
        lastPlay: state.lastPlay,
        scores: state.scores,
        bottomCards: state.bottomCards,
        remain: state.remain
    }), null, null, true);

    return { state: state };
};

var cardMatchTerminate = function(ctx, logger, nk, d, tick, state, gs) {
    return { state: state };
};

var cardMatchSignal = function(ctx, logger, nk, d, tick, state, data) {
    return { state: state, data: "" };
};

function InitModule(ctx, logger, nk, initializer) {
    logger.info("🎴 Card Game JS initializing...");
    initializer.registerMatch("card_match", {
        matchInit: cardMatchInit,
        matchJoinAttempt: cardMatchJoinAttempt,
        matchJoin: cardMatchJoin,
        matchLeave: cardMatchLeave,
        matchLoop: cardMatchLoop,
        matchTerminate: cardMatchTerminate,
        matchSignal: cardMatchSignal
    });
    logger.info("🎴 Card Game JS ready!");
}
