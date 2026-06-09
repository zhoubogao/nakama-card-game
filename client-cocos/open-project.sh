#!/bin/bash
# 启动 Cocos Creator 3.8.8 并打开当前项目
set -e

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
CREATOR="/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator"

if [ ! -f "$CREATOR" ]; then
    echo "❌ 未找到 Cocos Creator 3.8.8"
    echo "   请确认安装路径: $CREATOR"
    echo ""
    echo "   如果通过 Dashboard 安装了其他版本，请修改脚本中的路径。"
    echo "   查找已安装版本: ls /Applications/Cocos/Creator/"
    ls /Applications/Cocos/Creator/ 2>/dev/null || echo "   (未找到)"
    exit 1
fi

echo "🃏 启动 Cocos Creator 3.8.8..."
echo "   项目: $PROJECT_DIR"
echo ""

# --project 参数打开指定项目
"$CREATOR" --project "$PROJECT_DIR" --nologin 2>/dev/null &

echo "✅ Cocos Creator 已启动"
echo "   如果项目未自动打开，请在 Dashboard 中手动添加项目: $PROJECT_DIR"
