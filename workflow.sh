#!/bin/bash
# ═══════════════════════════════════════════════════════════
#  Nakama Card Game Hall — 三件套工作流
#  Claude Code = 大脑 (设计/审查)
#  Aider        = 双手 (写代码)
#  fabric       = 体检 (快速审查, 待安装)
# ═══════════════════════════════════════════════════════════

set -e
PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_DIR"

# 颜色
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

banner() {
    echo -e "${BLUE}══════════════════════════════════════════════${NC}"
    echo -e "${GREEN}  🎴 $1${NC}"
    echo -e "${BLUE}══════════════════════════════════════════════${NC}"
}

# ─── Step 0: 加载环境变量 ───
if [ -f ".env" ]; then
    source .env
fi

if [ -z "$OPENAI_API_KEY" ]; then
    echo -e "${RED}❌ 请先设置 OPENAI_API_KEY${NC}"
    echo "   cp .env.example .env"
    echo "   编辑 .env 填入你的 deepseek-v4-pro API key"
    exit 1
fi

COMMAND="$1"
shift || true

case "$COMMAND" in
    # ─── 架构设计 (Claude Code) ───
    design)
        banner "阶段 1: Claude Code 架构设计"
        echo "在 Claude Code 对话中描述需求，让它输出设计文档"
        echo "示例: '设计 XX 游戏的状态机和协议，输出为 DESIGN_XX.md'"
        echo ""
        echo "或用 --message 直接读现有设计："
        cat ARCHITECTURE.md | head -20
        ;;

    # ─── 编码 (Aider + deepseek) ───
    code)
        banner "阶段 2: Aider + DeepSeek V4 Pro 编码"
        TASK="$*"
        if [ -z "$TASK" ]; then
            echo "用法: ./workflow.sh code '实现 XX 功能'"
            exit 1
        fi
        echo "📝 任务: $TASK"
        echo "🚀 启动 Aider..."
        aider --model openai/deepseek-v4-pro --message "$TASK"
        ;;

    # ─── 快速审查 (fabric) ───
    quick-review)
        banner "阶段 3a: fabric 快速审查"
        TARGET="${1:-server/}"
        echo "审查目标: $TARGET"
        if command -v fabric &>/dev/null; then
            for f in $(find "$TARGET" -name "*.go" -type f 2>/dev/null | head -5); do
                echo "--- $f ---"
                cat "$f" | fabric -p review_code 2>/dev/null || echo "(fabric 未配置)"
            done
        else
            echo -e "${YELLOW}⚠️  fabric 未安装，跳过${NC}"
            echo "安装: go install github.com/danielmiessler/fabric@latest"
        fi
        ;;

    # ─── 深度审查 (Claude Code) ───
    deep-review)
        banner "阶段 3b: Claude Code 深度审查"
        echo "使用 Claude Code 的 /code-review 命令"
        echo "启动 Claude Code 后运行:"
        echo "  /code-review"
        echo ""
        echo "或者检查指定文件:"
        TARGET="${1:-.}"
        echo "  claude --print '审查 $TARGET 下的代码变更，找出 Bug 和优化点'"
        ;;

    # ─── 完整循环 ───
    cycle)
        banner "🔄 完整开发循环"
        TASK="$*"
        if [ -z "$TASK" ]; then
            echo "用法: ./workflow.sh cycle '需求描述'"
            exit 1
        fi
        echo "1️⃣  Aider 编码..."
        aider --model openai/deepseek-v4-pro --message "$TASK" --auto-commits

        echo "2️⃣  Claude Code 深度审查..."
        echo "    (请手动运行: /code-review)"

        echo "3️⃣  根据审查结果修复..."
        echo "    (回到 Aider: aider --model openai/deepseek-v4-pro)"
        ;;

    # ─── 交互式 Aider ───
    aider-interactive)
        banner "🎮 Aider 交互模式"
        echo "启动交互式 Aider..."
        aider --model openai/deepseek-v4-pro
        ;;

    # ─── 测试 ───
    test)
        banner "🧪 运行测试"
        cd server
        go test ./game/... -v 2>&1 || true
        ;;

    # ─── 帮助 ───
    *)
        cat << EOF
${GREEN}🎴 Nakama Card Game Hall — 工作流${NC}

用法: ./workflow.sh <命令> [参数]

${YELLOW}命令:${NC}
  design              查看架构设计文档
  code "任务描述"      用 Aider + deepseek-v4-pro 写代码
  quick-review [路径]  fabric 快速代码审查
  deep-review  [路径]  Claude Code 深度审查指南
  cycle "任务描述"     完整开发循环 (Aider → Claude Review)
  aider-interactive   进入 Aider 交互式对话
  test                运行 Go 测试

${YELLOW}示例:${NC}
  ./workflow.sh code "在 game/doudizhu/ 下实现斗地主的完整单元测试"
  ./workflow.sh quick-review server/game/doudizhu/
  ./workflow.sh cycle "给斗地主引擎添加春天/反春天判断"

${YELLOW}环境要求:${NC}
  1. cp .env.example .env && 编辑填入 API key
  2. Aider 已安装: $(which aider 2>/dev/null && echo -e "${GREEN}✅${NC}" || echo -e "${RED}❌${NC}")
  3. Go 已安装:    $(which go    2>/dev/null && echo -e "${GREEN}✅${NC}" || echo -e "${RED}❌${NC}")
  4. fabric (可选): $(which fabric 2>/dev/null && echo -e "${GREEN}✅${NC}" || echo -e "${YELLOW}未安装${NC}")
EOF
        ;;
esac
