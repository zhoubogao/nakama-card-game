var cardMatchInit = function(ctx, logger, nk, params) {
    var gt = params.game_type || "doudizhu";
    logger.info("Match: %s", gt);
    var s = { game: gt, players: [], phase: "waiting", turn: "", hands: {}, bottomCards: [], landlord: "", lastPlay: null, lastPlayer: "", passCount: 0, currentBid: 0, bidWinner: "", bids: {}, seenBids: 0, baseScore: 1, scores: {}, deck: [] };
    return { state: s, tickRate: 10, label: gt, maxPlayers: 9 };
};
var cardMatchJoinAttempt = function(ctx, logger, nk, d, tick, state, presence, md) { return { state: state, allow: true }; };
var cardMatchJoin = function(ctx, logger, nk, d, tick, state, presences) { for (var i=0;i<presences.length;i++){state.players.push(presences[i].userId);state.scores[presences[i].userId]=0;} return { state: state }; };
var cardMatchLeave = function(ctx, logger, nk, d, tick, state, presences) { return { state: state }; };
var cardMatchLoop = function(ctx, logger, nk, d, tick, state, msgs) {
    for (var i=0;i<msgs.length;i++){var m=msgs[i],data={};try{data=JSON.parse(m.data||"{}");}catch(e){} if(m.opCode===2){state.bids[m.userId]=data.score||0;state.seenBids=(state.seenBids||0)+1;if(data.score>state.currentBid){state.currentBid=data.score;state.bidWinner=m.userId;}if(state.seenBids>=3){state.landlord=state.bidWinner||state.players[0];state.phase="playing";state.turn=state.landlord;}}else if(m.opCode===3){state.lastPlay={player:m.userId,cards:data.cards||[]};state.lastPlayer=m.userId;state.passCount=0;var idx=state.players.indexOf(m.userId);state.turn=state.players[(idx+1)%state.players.length];}else if(m.opCode===4){state.passCount=(state.passCount||0)+1;var idx2=state.players.indexOf(m.userId);state.turn=state.players[(idx2+1)%state.players.length];if(state.passCount>=2){state.lastPlay=null;state.lastPlayer="";state.passCount=0;}} d.broadcastMessage(0,JSON.stringify({phase:state.phase,turn:state.turn,players:state.players,landlord:state.landlord,lastPlay:state.lastPlay,scores:state.scores}),null,null,true); } return { state: state };
};
var cardMatchTerminate = function(ctx, logger, nk, d, tick, state, gs) { return { state: state }; };
var cardMatchSignal = function(ctx, logger, nk, d, tick, state, data) { return { state: state, data: "" }; };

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
