import { _decorator, Component, Sprite, Label, Node, Vec3, Color, tween, v3 } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('Card')
export class Card extends Component {
    @property suit: number = 0;
    @property rank: number = 0;
    @property faceUp: boolean = true;

    @property(Node) frontNode: Node | null = null;
    @property(Node) backNode: Node | null = null;
    @property(Label) label: Label | null = null;
    @property(Sprite) frontSprite: Sprite | null = null;
    @property(Sprite) backSprite: Sprite | null = null;
    @property(Node) borderNode: Node | null = null; // 金色边框

    private _isRaised: boolean = false;
    private _originalY: number = 0;

    start() {
        this.updateVisual(this.faceUp);
        this._originalY = this.node.position.y;
    }

    /**
     * 翻转卡牌，scaleX 1→0→-1 或反向
     */
    flipTo(faceUp: boolean, duration: number = 0.3) {
        if (this.faceUp === faceUp) return;
        const targetScaleX = faceUp ? 1 : -1;
        const midDuration = duration * 0.5;
        tween(this.node)
            .to(midDuration, { scale: v3(0, 1, 1) })
            .call(() => {
                this.faceUp = faceUp;
                this.updateVisual(faceUp);
            })
            .to(midDuration, { scale: v3(targetScaleX, 1, 1) })
            .start();
    }

    /**
     * 发牌动画：从 from 移动到 to，同时缩放入场
     */
    playDeal(from: Vec3, to: Vec3, duration: number = 0.4) {
        this.node.setPosition(from);
        this.node.setScale(v3(0, 0, 1));
        tween(this.node)
            .to(duration, { position: to, scale: v3(1, 1, 1) })
            .start();
    }

    /**
     * 选中/取消选中：上移 30px + 金色边框
     */
    playSelect(raised: boolean) {
        if (this._isRaised === raised) return;
        if (raised) {
            this._originalY = this.node.position.y;
            const targetY = this._originalY + 30;
            tween(this.node)
                .to(0.2, { position: v3(this.node.position.x, targetY, this.node.position.z) })
                .start();
            if (this.borderNode) {
                this.borderNode.active = true;
                const borderSprite = this.borderNode.getComponent(Sprite);
                if (borderSprite) {
                    borderSprite.color = new Color(255, 215, 0); // 金色
                }
            }
        } else {
            tween(this.node)
                .to(0.2, { position: v3(this.node.position.x, this._originalY, this.node.position.z) })
                .start();
            if (this.borderNode) {
                this.borderNode.active = false;
            }
        }
        this._isRaised = raised;
    }

    /**
     * 弃牌：移动至指定位置
     */
    playDiscard(to: Vec3, duration: number = 0.3) {
        tween(this.node)
            .to(duration, { position: to })
            .start();
    }

    private updateVisual(faceUp: boolean) {
        if (this.frontNode) this.frontNode.active = faceUp;
        if (this.backNode) this.backNode.active = !faceUp;
        if (faceUp && this.label) {
            this.label.string = `${this.rank}`;
        }
    }
}
