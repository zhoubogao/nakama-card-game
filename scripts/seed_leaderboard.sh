#!/bin/bash
# 给 AI 玩家播种排行榜数据（通过 Nakama HTTP API）
set -e

API="http://127.0.0.1:7350"
KEY="defaultkey"

# 认证
TOKEN=$(curl -s -X POST "$API/v2/account/authenticate/device?create=true" \
  -H "Content-Type: application/json" \
  -d '{"id":"seed-leaderboard-admin"}' \
  --basic -u "$KEY:" | python3 -c "import json,sys;print(json.load(sys.stdin)['token'])")

echo "🔑 Token: ${TOKEN:0:20}..."

# AI 玩家数据：名字、金币、偏好游戏
BOTS=(
  "牌神老陈:9500:doudizhu"
  "德州阿杰:8200:texas"
  "运气王小明:7800:zhaijinhua"
  "稳如老狗:7100:niuniu"
  "至尊宝哥:6500:paodekuai"
  "赌王小李:5900:guandan"
  "发哥在此:5200:doudizhu"
  "高手寂寞:4800:texas"
  "散财童子:4400:zhaijinhua"
  "小白不白:4100:niuniu"
  "棋圣张叔:3800:paodekuai"
  "绝地翻盘:3500:guandan"
  "锦鲤附体:3300:doudizhu"
  "春风十里:3100:texas"
  "云淡风轻:2900:zhaijinhua"
  "心想事成:2700:niuniu"
  "快乐小王子:2500:paodekuai"
  "笑傲江湖:2300:guandan"
  "纵横四海:2100:doudizhu"
  "独孤求败:1900:texas"
)

# 写入金币排行榜
echo "📊 写入金币排行榜..."
for entry in "${BOTS[@]}"; do
  IFS=':' read -r name gold fav <<< "$entry"
  curl -s -X POST "$API/v2/leaderboard/gold_rank" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"owner_id\":\"seed-${name// /-}\",\"username\":\"$name\",\"score\":$gold}" > /dev/null
  echo "  ✅ $name: $gold"
done

# 写入各游戏排行榜
echo ""
echo "📊 写入游戏排行榜..."
for entry in "${BOTS[@]}"; do
  IFS=':' read -r name gold fav <<< "$entry"
  score=$((gold / 10 + RANDOM % 100))
  curl -s -X POST "$API/v2/leaderboard/score_${fav}" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"owner_id\":\"seed-gs-${name// /-}\",\"username\":\"$name\",\"score\":$score}" > /dev/null
done
echo "  ✅ 完成"

echo ""
echo "🏆 验证："
curl -s "$API/v2/leaderboard/gold_rank?limit=5" -H "Authorization: Bearer $TOKEN" | python3 -c "
import json,sys
d=json.load(sys.stdin)
for r in d.get('records',[])[:5]:
    print(f'  #{r[\"rank\"]} {r[\"username\"]}: {r[\"score\"]}')
print(f'  总计: {len(d.get(\"records\",[]))} 条')
"

echo ""
echo "✅ 排行榜种子完成"
