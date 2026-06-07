// Nakama JavaScript Runtime — Card Game Match Handler
// Nakama JS runtime 使用 Goja 引擎

function InitModule(ctx, logger, nk, initializer) {
    logger.info("🎴 Card Game JS Runtime initializing...");

    // 注册斗地主 match handler
    initializer.registerMatch("card_match", {
        matchInit: function(ctx, logger, nk, params) {
            var gameType = params.game_type || "doudizhu";
            logger.info("Match initialized: %s", gameType);
            
            var state = {
                game: gameType,
                players: [],
                phase: "waiting",
                presences: {},
                turn: "",
                deck: [],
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
                scores: {}
            };
            
            return {
                state: state,
                tickRate: 10,
                label: gameType,
                maxPlayers: gameType === "doudizhu" ? 3 : 9
            };
        },
        
        matchJoinAttempt: function(ctx, logger, nk, dispatcher, tick, state, presence) {
            if (state.players.length >= 3) {
                return { allow: false, reason: "match full" };
            }
            return { allow: true };
        },
        
        matchJoin: function(ctx, logger, nk, dispatcher, tick, state, presences) {
            for (var i = 0; i < presences.length; i++) {
                var pid = presences[i].userId;
                state.presences[pid] = true;
                state.players.push(pid);
                state.scores[pid] = 0;
                logger.info("Player %s joined", pid);
            }
            
            if (state.players.length >= 3 && state.phase === "waiting") {
                startGame(state, logger);
                broadcastState(dispatcher, state);
            }
            
            return { state: state };
        },
        
        matchLeave: function(ctx, logger, nk, dispatcher, tick, state, presences) {
            for (var i = 0; i < presences.length; i++) {
                delete state.presences[presences[i].userId];
                logger.info("Player %s left", presences[i].userId);
            }
            return { state: state };
        },
        
        matchLoop: function(ctx, logger, nk, dispatcher, tick, state, messages) {
            for (var i = 0; i < messages.length; i++) {
                var msg = messages[i];
                handleMessage(state, msg, dispatcher, logger);
            }
            return { state: state };
        },
        
        matchTerminate: function(ctx, logger, nk, dispatcher, tick, state, graceSeconds) {
            logger.info("Match terminated");
            return { state: state };
        }
    });
    
    logger.info("🎴 Card Game JS Runtime ready!");
}

// ---- 游戏逻辑 ----

function buildDeck() {
    var suits = ["S", "H", "D", "C"];
    var ranks = ["3","4","5","6","7","8","9","10","J","Q","K","A","2"];
    var deck = [];
    for (var s = 0; s < suits.length; s++) {
        for (var r = 0; r < ranks.length; r++) {
            deck.push(suits[s] + ranks[r]);
        }
    }
    deck.push("SJ", "BJ");
    return deck;
}

function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
}

function startGame(state, logger) {
    state.deck = shuffle(buildDeck());
    state.phase = "dealing";
    
    // 发牌
    for (var i = 0; i < 3; i++) {
        var pid = state.players[i];
        state.hands[pid] = state.deck.slice(i * 17, (i + 1) * 17);
    }
    state.bottomCards = state.deck.slice(51, 54);
    state.phase = "bidding";
    state.turn = state.players[Math.floor(Math.random() * 3)];
    
    logger.info("Cards dealt, bidding starts with %s", state.turn);
}

function handleMessage(state, msg, dispatcher, logger) {
    var opCode = msg.opCode;
    var data = JSON.parse(msg.data || "{}");
    var pid = msg.userId;
    
    if (opCode === 2) { // BID
        var score = data.score || 0;
        state.bids[pid] = score;
        state.seenBids++;
        if (score > state.currentBid) {
            state.currentBid = score;
            state.bidWinner = pid;
        }
        
        if (state.seenBids >= 3) {
            if (state.currentBid === 0) {
                startGame(state, logger); // redeal
            } else {
                state.landlord = state.bidWinner;
                state.baseScore = state.currentBid;
                state.hands[state.landlord] = state.hands[state.landlord].concat(state.bottomCards);
                state.phase = "playing";
                state.turn = state.landlord;
            }
        } else {
            var idx = state.players.indexOf(pid);
            state.turn = state.players[(idx + 1) % 3];
        }
    } else if (opCode === 3) { // PLAY_CARDS
        var cards = data.cards || [];
        var hand = state.hands[pid];
        for (var i = 0; i < cards.length; i++) {
            var idx2 = hand.indexOf(cards[i]);
            if (idx2 >= 0) hand.splice(idx2, 1);
        }
        state.lastPlay = { player: pid, cards: cards };
        state.lastPlayer = pid;
        state.passCount = 0;
        
        if (hand.length === 0) {
            state.phase = "result";
            state.winner = pid;
            // 算分
            var isLandlord = pid === state.landlord;
            for (var i2 = 0; i2 < state.players.length; i2++) {
                var p = state.players[i2];
                if (isLandlord) {
                    state.scores[p] = p === state.landlord ? 2 * state.baseScore : -state.baseScore;
                } else {
                    state.scores[p] = p !== state.landlord ? state.baseScore : -2 * state.baseScore;
                }
            }
        } else {
            var idx3 = state.players.indexOf(pid);
            state.turn = state.players[(idx3 + 1) % 3];
        }
    } else if (opCode === 4) { // PASS
        state.passCount++;
        var idx4 = state.players.indexOf(pid);
        state.turn = state.players[(idx4 + 1) % 3];
        if (state.passCount >= 2) {
            state.lastPlay = null;
            state.lastPlayer = "";
            state.passCount = 0;
        }
    }
    
    broadcastState(dispatcher, state);
}

function broadcastState(dispatcher, state) {
    var msg = JSON.stringify({
        game: state.game,
        phase: state.phase,
        turn: state.turn,
        players: state.players,
        landlord: state.landlord,
        bottomCards: state.bottomCards,
        lastPlay: state.lastPlay,
        baseScore: state.baseScore,
        scores: state.scores,
        remain: state.players.map(function(p) { return state.hands[p] ? state.hands[p].length : 0; })
    });
    
    dispatcher.broadcastMessage(0, msg, null, null, true);
}

// 显式导出 InitModule 到全局作用域，确保 Nakama 能够加载模块
global.InitModule = InitModule;
