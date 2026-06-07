// Nakama 服务器配置
const CONFIG = {
  // Nakama 服务器地址 (开发环境)
  host: '127.0.0.1',
  port: '7350',
  useSSL: false,

  // 服务器密钥 (docker-compose 默认)
  serverKey: 'defaultkey',

  // 游戏配置
  defaultGameType: 'doudizhu',
  autoReconnect: true,
  reconnectDelay: 3000,
  maxReconnectAttempts: 5,

  // 牌桌配置
  animationSpeed: 300,
  cardScale: 0.7,
};

export default CONFIG;
