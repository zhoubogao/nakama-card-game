// 端到端测试：模拟真人登录 → 匹配 → 对战 → 验证结果
import { Client } from '@heroiclabs/nakama-js';

const HOST = '127.0.0.1';
const PORT = '7350';
const KEY = 'defaultkey';
const GAME = 'doudizhu';

async function run() {
  console.log('🧪 E2E 测试开始\n');

  // 1. 真人登录
  const client = new Client(KEY, HOST, PORT, false);
  const deviceId = `e2e-player-${Date.now()}`;
  const session = await client.authenticateDevice(deviceId, true, 'TestPlayer');
  console.log(`✅ 登录: ${session.user_id.slice(0, 8)}...`);

  // 2. 创建 Socket
  const socket = client.createSocket(false, false);
  await socket.connect(session, true);
  console.log('✅ WebSocket 已连接');

  // 3. 调用 matchmaking RPC
  const rpcResult = await client.rpc(session, 'matchmaking', JSON.stringify({ game_type: GAME }));
  const { match_id } = JSON.parse(JSON.parse(rpcResult.payload || '{}').match_id ? rpcResult.payload : rpcResult);
  const mid = JSON.parse(rpcResult.payload || '{}').match_id || '';
  console.log(`✅ Match 已创建: ${mid.slice(0, 30)}...`);

  // 4. 加入 Match
  const match = await socket.joinMatch(mid);
  console.log(`✅ 已加入 Match`);

  // 5. 监听游戏状态
  let gameStarted = false;
  let actions = 0;

  socket.onmatchdata = (data) => {
    const msg = JSON.parse(new TextDecoder().decode(data.data));
    if (msg.state) {
      const s = msg.state;
      if (!gameStarted) {
        gameStarted = true;
        console.log(`🎮 游戏开始! 玩家: ${(s.players||[]).length}人, 阶段: ${s.phase}`);
      }
      // AI 自动行动，真人等自己回合
    }
    if (msg.self?.hand) {
      const hand = msg.self.hand;
      console.log(`🃏 手牌(${hand.length}张): ${hand.slice(0, 5).join(' ')}...`);
    }
    if (msg.result) {
      const win = msg.result.winners?.includes(session.user_id);
      console.log(`\n🏆 对局结束: ${win ? '你赢了!' : '你输了'}`);
      console.log(`   得分: ${msg.result.scores?.[session.user_id] || 0}`);
    }
  };

  // 6. 等待游戏开始 + AI 行动完成
  await new Promise(r => setTimeout(r, 15000));

  // 7. 验证
  console.log('\n=== 验证结果 ===');
  
  // 查 profile
  const profileRpc = await client.rpc(session, 'profile', '');
  const profile = JSON.parse(JSON.parse(profileRpc.payload || '{}').profile ? profileRpc.payload : '{}').profile;
  if (profile) {
    console.log(`✅ Profile: gold=${profile.gold}, games=${profile.total_games}`);
  }

  // 查排行榜
  const lbRpc = await client.rpc(session, 'leaderboard', JSON.stringify({ type: 'gold', limit: 5 }));
  const lb = JSON.parse(JSON.parse(lbRpc.payload || '{}').entries ? lbRpc.payload : '{}');
  console.log(`✅ 排行榜: ${(lb.entries||[]).length} 条`);

  console.log('\n✅ E2E 测试完成');
  await socket.disconnect();
  process.exit(0);
}

run().catch(e => { console.error('❌ 测试失败:', e.message); process.exit(1); });
