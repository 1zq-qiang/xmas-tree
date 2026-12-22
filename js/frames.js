/**
 * 节日相框：捏合放大的照片会套上「新年快乐」风格的边框。
 *
 * 全部用 Canvas 2D 程序化绘制，不依赖任何图片文件：
 *  - 金色描边 + 双层细线
 *  - 四角雪花 / 星星装饰
 *  - 顶部彩带 + 文字（可自定义）
 *  - 底部落款
 *
 * 用法：
 *   const tex = createFrameTexture('gold', aspect);
 *   mesh.material.map = tex;
 */
import * as THREE from 'three';

/**
 * 相框样式定义。
 * 每个样式给出：底色、主描边色、副描边色、角饰颜色、文字色。
 */
export const FRAME_STYLES = {
    none: {
        label: '无边框',
        main: null,
    },
    gold: {
        label: '经典金',
        bg: 'rgba(12, 9, 4, 0.92)',
        main: '#e8c86a',
        sub: '#8a6a28',
        accent: '#fff3c4',
        text: '#ffe9a8',
        ribbon: '#c8a03c',
    },
    red: {
        label: '新年红',
        bg: 'rgba(20, 4, 6, 0.92)',
        main: '#e8453c',
        sub: '#8c1a18',
        accent: '#ffd166',
        text: '#ffd166',
        ribbon: '#b8281f',
    },
    snow: {
        label: '雪花白',
        bg: 'rgba(8, 14, 24, 0.9)',
        main: '#dfeaff',
        sub: '#6a88b0',
        accent: '#ffffff',
        text: '#ffffff',
        ribbon: '#7aa0d0',
    },
    pine: {
        label: '松枝绿',
        bg: 'rgba(4, 16, 10, 0.92)',
        main: '#3fd97a',
        sub: '#146030',
        accent: '#ffe9a8',
        text: '#9dffbb',
        ribbon: '#1e7a42',
    },
    ice: {
        label: '冰蓝',
        bg: 'rgba(4, 10, 22, 0.92)',
        main: '#7fd0ff',
        sub: '#2a6a9a',
        accent: '#ffffff',
        text: '#c8f0ff',
        ribbon: '#3f8fdd',
    },
    rose: {
        label: '樱花粉',
        bg: 'rgba(22, 6, 14, 0.92)',
        main: '#f07ab8',
        sub: '#8c3a62',
        accent: '#ffe0f0',
        text: '#ffd0e8',
        ribbon: '#c85a8c',
    },
};

/** 相框上可显示的文字（用户可改） */
let frameText = {
    top: 'Merry Christmas',
    bottom: '',
};

export function setFrameText(patch = {}) {
    frameText = { ...frameText, ...patch };
    // 让下次生成时重新绘制
    cache.clear();
}

export function getFrameText() {
    return { ...frameText };
}

/** 纹理缓存：同一 (样式, 宽高比) 只生成一次 */
const cache = new Map();

/**
 * 生成相框纹理。
 * @param {string} styleName FRAME_STYLES 的键
 * @param {number} aspect 照片宽高比
 * @returns {THREE.CanvasTexture}
 */
export function createFrameTexture(styleName, aspect = 1) {
    const style = FRAME_STYLES[styleName] || FRAME_STYLES.gold;
    if (!style.main) return null;

    // 缓存键：样式 + 四舍五入的宽高比（避免每次微调都重画）
    const aKey = Math.round(aspect * 20) / 20;
    const key = `${styleName}|${aKey}|${frameText.top}|${frameText.bottom}`;
    if (cache.has(key)) return cache.get(key);

    // 画布尺寸：按宽高比决定，长边 768
    const LONG = 768;
    let W;
    let H;
    if (aspect >= 1) {
        W = LONG;
        H = Math.round(LONG / aspect);
    } else {
        H = LONG;
        W = Math.round(LONG * aspect);
    }
    // 保证不出现极端细条
    W = Math.max(160, W);
    H = Math.max(160, H);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // ---- 边框宽度按短边算，保证不同比例下视觉一致 ----
    const short = Math.min(W, H);
    const bw = Math.max(10, Math.round(short * 0.055));   // 主边框厚度
    const gap = Math.max(5, Math.round(short * 0.022));   // 内层细线间距

    // ---- 计算内圈（照片区域）----
    const inset = bw + gap;
    const topPad = frameText.top ? Math.max(34, Math.round(short * 0.125)) + gap * 2 : gap;
    const botPad = frameText.bottom ? Math.round(short * 0.075) + gap * 2 : gap;

    const innerX = inset + gap;
    const innerY = inset + topPad;
    const innerW = W - (inset + gap) * 2;
    const innerH = H - inset - topPad - botPad;

    /**
     * ---- 1. 只画「框」，中间挖空 ----
     *
     * 关键：相框纹理中间必须是**完全透明**的，
     * 否则会盖住照片，照片看起来发暗、发灰。
     * 所以用 evenodd 填充规则挖一个洞。
     */
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.rect(innerX, innerY, innerW, innerH);
    ctx.fillStyle = style.bg;
    ctx.fill('evenodd');
    ctx.restore();

    // ---- 2. 主描边（外框）----
    ctx.strokeStyle = style.main;
    ctx.lineWidth = Math.max(2, bw * 0.22);
    roundRect(ctx, bw * 0.5, bw * 0.5, W - bw, H - bw, short * 0.03);
    ctx.stroke();

    // ---- 3. 内圈描边（贴着照片边缘，最重要的一条线）----
    ctx.strokeStyle = style.main;
    ctx.lineWidth = Math.max(2, bw * 0.3);
    roundRect(ctx, innerX - gap * 0.4, innerY - gap * 0.4, innerW + gap * 0.8, innerH + gap * 0.8, short * 0.018);
    ctx.stroke();

    // 内圈内侧再加一条细线，形成双线质感
    ctx.strokeStyle = hexA(style.sub, 0.85);
    ctx.lineWidth = Math.max(1, bw * 0.1);
    roundRect(ctx, innerX - gap * 0.1, innerY - gap * 0.1, innerW + gap * 0.2, innerH + gap * 0.2, short * 0.014);
    ctx.stroke();

    // ---- 4. 外层细线（靠外框内侧）----
    ctx.strokeStyle = style.sub;
    ctx.lineWidth = Math.max(1, bw * 0.09);
    roundRect(ctx, inset, inset, W - inset * 2, H - inset * 2, short * 0.022);
    ctx.stroke();

    /**
     * ---- 4. 四角装饰（雪花）----
     * 放在「内圈外面」的框带上，不能画到照片区域里。
     */
    const cornerR = Math.min(inset * 0.62, short * 0.045);
    const cx = inset * 0.55 + gap * 0.3;
    const cy = inset * 0.55 + gap * 0.3;
    drawSnowflake(ctx, cx, cy, cornerR, style.accent, 6);
    drawSnowflake(ctx, W - cx, cy, cornerR, style.accent, 6);
    drawSnowflake(ctx, cx, H - cy, cornerR, style.accent, 6);
    drawSnowflake(ctx, W - cx, H - cy, cornerR, style.accent, 6);

    /**
     * ---- 5. 顶部彩带 + 文字 ----
     * 画在内圈上方的留白区（topPad 区域内），不会压到照片。
     */
    if (frameText.top) {
        const bandH = Math.max(24, Math.round(short * 0.075));
        // 彩带放在内圈上方的留白里，垂直居中
        const bandY = inset + gap * 0.8;
        const bandW = W - (inset + gap) * 2;

        // 彩带底
        const grad = ctx.createLinearGradient(0, bandY, 0, bandY + bandH);
        grad.addColorStop(0, hexA(style.ribbon, 0.95));
        grad.addColorStop(1, hexA(style.ribbon, 0.5));
        ctx.fillStyle = grad;
        roundRect(ctx, inset + gap, bandY, bandW, bandH, bandH * 0.3);
        ctx.fill();

        // 彩带描边
        ctx.strokeStyle = hexA(style.main, 0.9);
        ctx.lineWidth = Math.max(1, short * 0.0035);
        roundRect(ctx, inset + gap, bandY, bandW, bandH, bandH * 0.3);
        ctx.stroke();

        // 文字
        const fontSize = Math.round(bandH * 0.52);
        ctx.font = `600 ${fontSize}px "Cinzel", "PingFang SC", "Microsoft YaHei", serif`;
        ctx.fillStyle = style.text;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.75)';
        ctx.shadowBlur = fontSize * 0.35;
        ctx.fillText(frameText.top, W / 2, bandY + bandH / 2 + fontSize * 0.03);
        ctx.shadowBlur = 0;
    }

    // ---- 6. 底部落款 ----
    if (frameText.bottom) {
        const fontSize = Math.max(11, Math.round(short * 0.042));
        ctx.font = `500 ${fontSize}px "PingFang SC", "Microsoft YaHei", serif`;
        ctx.fillStyle = hexA(style.text, 0.85);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = fontSize * 0.4;
        ctx.fillText(frameText.bottom, W / 2, H - inset - gap * 0.8);
        ctx.shadowBlur = 0;
    }

    /**
     * ---- 7. 两侧小星串 ----
     * 只画在框带上（x 固定在 inset*0.5 附近），不会压到照片。
     */
    const starCount = Math.max(3, Math.floor(innerH / (short * 0.13)));
    for (let i = 0; i < starCount; i++) {
        const t = (i + 0.5) / starCount;
        const y = innerY + t * innerH;
        const sx = inset * 0.55 + gap * 0.3;
        drawStar(ctx, sx, y, Math.min(inset * 0.2, short * 0.012), hexA(style.accent, 0.75), 4);
        drawStar(ctx, W - sx, y, Math.min(inset * 0.2, short * 0.012), hexA(style.accent, 0.75), 4);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    cache.set(key, tex);
    return tex;
}

/** 相框中心区域占整张纹理的比例（照片要缩放/偏移到这个范围内） */
export function frameInnerRect(aspect = 1) {
    const LONG = 768;
    let W;
    let H;
    if (aspect >= 1) {
        W = LONG;
        H = Math.round(LONG / aspect);
    } else {
        H = LONG;
        W = Math.round(LONG * aspect);
    }
    W = Math.max(160, W);
    H = Math.max(160, H);

    const short = Math.min(W, H);
    const bw = Math.max(10, Math.round(short * 0.055));
    const gap = Math.max(5, Math.round(short * 0.022));
    const inset = bw + gap;

    // 上下要给彩带和落款留位置
    const topPad = frameText.top ? Math.max(34, Math.round(short * 0.125)) + gap * 2 : gap;
    const botPad = frameText.bottom ? Math.round(short * 0.075) + gap * 2 : gap;

    const x = inset + gap;
    const y = inset + topPad;
    const w = W - (inset + gap) * 2;
    const h = H - inset - topPad - botPad;

    return {
        canvasW: W,
        canvasH: H,
        // 归一化到 0..1（Three.js UV）
        u0: x / W,
        v0: 1 - (y + h) / H,   // 注意 V 轴翻转
        u1: (x + w) / W,
        v1: 1 - y / H,
        pixelW: w,
        pixelH: h,
    };
}

/* ---------------- 绘制工具 ---------------- */

function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
}

function drawSnowflake(ctx, x, y, r, color, arms = 6) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, r * 0.13);
    ctx.lineCap = 'round';

    for (let i = 0; i < arms; i++) {
        const a = (i * Math.PI * 2) / arms;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.stroke();

        // 小分支
        const bx = Math.cos(a) * r * 0.62;
        const by = Math.sin(a) * r * 0.62;
        const bl = r * 0.32;
        for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(
                bx + Math.cos(a + s * 0.9) * bl,
                by + Math.sin(a + s * 0.9) * bl
            );
            ctx.stroke();
        }
    }
    ctx.restore();
}

function drawStar(ctx, x, y, r, color, points = 4) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
        const a = (i * Math.PI) / points - Math.PI / 2;
        const rr = i % 2 === 0 ? r : r * 0.4;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

/** '#rrggbb' + alpha → 'rgba(...)' */
function hexA(hex, alpha) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 样式名列表（给 UI 生成按钮） */
export function frameStyleNames() {
    return Object.keys(FRAME_STYLES);
}
