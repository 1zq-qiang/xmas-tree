/**
 * 手部关键点骨架叠加层。
 *
 * 作用：在摄像头预览窗上画出 MediaPipe 识别到的 21 个手部关键点和连线，
 * 这样你能直观看到「识别到底准不准」——手指有没有跟到位、
 * 是不是左右手搞反了、捏合时拇指食指是不是真的贴住了。
 *
 * 实现要点：
 *  - 独立 canvas 叠在 <video> 上面，不影响视频本身
 *  - 每帧只在识别结果更新时重绘（不是每个 rAF 都画），省 CPU
 *  - 坐标是归一化的 0~1，直接映射到 canvas 尺寸
 *  - 视频有 scaleX(-1) 镜像，canvas 也要镜像，否则左右反了
 */

/** 21 个关键点的连线关系（MediaPipe Hands 标准拓扑） */
const CONNECTIONS = [
    // 拇指
    [0, 1], [1, 2], [2, 3], [3, 4],
    // 食指
    [0, 5], [5, 6], [6, 7], [7, 8],
    // 中指
    [5, 9], [9, 10], [10, 11], [11, 12],
    // 无名指
    [9, 13], [13, 14], [14, 15], [15, 16],
    // 小指
    [13, 17], [17, 18], [18, 19], [19, 20],
    // 掌根
    [0, 17],
];

/** 指尖索引（画得更大更亮，方便看捏合距离） */
const FINGERTIPS = [4, 8, 12, 16, 20];

let canvas = null;
let ctx = null;
let wrapper = null;
/** 默认开启：能直观看到识别准不准 */
let visible = true;
let lastDrawKey = '';

/** 左右手用不同颜色区分 */
const COLORS = [
    { line: '#4fd8ff', point: '#ffffff', tip: '#ffd166' },   // 第一只手：冰蓝
    { line: '#ff7ab8', point: '#ffffff', tip: '#ffd166' },   // 第二只手：粉
];

export function initHandOverlay() {
    wrapper = document.getElementById('webcam-wrapper');
    if (!wrapper) return;

    // 已经有就不重复建
    if (document.getElementById('hand-overlay')) {
        canvas = document.getElementById('hand-overlay');
        ctx = canvas.getContext('2d');
        return;
    }

    canvas = document.createElement('canvas');
    canvas.id = 'hand-overlay';
    canvas.className = 'hand-overlay';
    wrapper.appendChild(canvas);
    ctx = canvas.getContext('2d');

    resizeOverlay();
    window.addEventListener('resize', resizeOverlay);
}

function resizeOverlay() {
    if (!canvas || !wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    // 用 DPR 保证线条清晰
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    canvas.style.width = rect.width + 'px';
    canvas.style.height = rect.height + 'px';
}

/** 显示 / 隐藏骨架层 */
export function setHandOverlayVisible(v) {
    visible = Boolean(v);
    if (canvas) canvas.style.display = visible ? 'block' : 'none';
    if (!visible) clearOverlay();
}

export function isHandOverlayVisible() {
    return visible;
}

export function toggleHandOverlay() {
    setHandOverlayVisible(!visible);
    return visible;
}

function clearOverlay() {
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    lastDrawKey = '';
}

/**
 * 绘制一帧手部骨架。
 * @param {Array<Array<{x:number,y:number,z:number}>>} landmarks 每只手的 21 个点（归一化 0~1）
 * @param {Array<string>} handedness 每只手的 'Left' / 'Right'
 */
export function drawHands(landmarks, handedness) {
    if (!ctx || !canvas || !visible) return;

    if (!landmarks || !landmarks.length) {
        // 没检测到手：清空，避免留下残影
        if (lastDrawKey !== 'empty') {
            clearOverlay();
            lastDrawKey = 'empty';
        }
        return;
    }

    /**
     * 避免重复重绘：手势基本不动时不必每帧重画。
     * 用关键点坐标拼一个粗粒度的 key，变化不大就跳过。
     */
    const key = landmarks
        .map((lm) => lm.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(';'))
        .join('|');
    if (key === lastDrawKey) return;
    lastDrawKey = key;

    const W = canvas.width;
    const H = canvas.height;

    ctx.clearRect(0, 0, W, H);

    /**
     * 视频是 object-fit: cover + scaleX(-1) 镜像的。
     * 归一化坐标直接乘画布尺寸会错位，需要按 cover 的裁切规则换算。
     */
    const video = document.getElementById('webcam');
    const vw = video?.videoWidth || 640;
    const vh = video?.videoHeight || 480;
    const scale = Math.max(W / vw, H / vh);   // cover：取大的比例
    const drawW = vw * scale;
    const drawH = vh * scale;
    const offsetX = (W - drawW) / 2;
    const offsetY = (H - drawH) / 2;

    // 镜像：x 反过来
    const mapX = (x) => offsetX + (1 - x) * drawW;
    const mapY = (y) => offsetY + y * drawH;

    const dpr = W / (wrapper?.getBoundingClientRect().width || W);
    const lineW = Math.max(1.5, 2.2 * dpr);
    const pointR = Math.max(1.8, 2.6 * dpr);
    const tipR = Math.max(2.6, 3.8 * dpr);

    for (let h = 0; h < landmarks.length; h++) {
        const lm = landmarks[h];
        if (!lm || lm.length < 21) continue;
        const color = COLORS[h % COLORS.length];

        // ---- 连线 ----
        ctx.strokeStyle = color.line;
        ctx.lineWidth = lineW;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.shadowColor = color.line;
        ctx.shadowBlur = 4 * dpr;

        for (const [a, b] of CONNECTIONS) {
            const pa = lm[a];
            const pb = lm[b];
            if (!pa || !pb) continue;
            ctx.beginPath();
            ctx.moveTo(mapX(pa.x), mapY(pa.y));
            ctx.lineTo(mapX(pb.x), mapY(pb.y));
            ctx.stroke();
        }

        // ---- 关键点 ----
        ctx.shadowBlur = 0;
        for (let i = 0; i < lm.length; i++) {
            const p = lm[i];
            if (!p) continue;
            const isTip = FINGERTIPS.includes(i);
            ctx.beginPath();
            ctx.arc(mapX(p.x), mapY(p.y), isTip ? tipR : pointR, 0, Math.PI * 2);
            ctx.fillStyle = isTip ? color.tip : color.point;
            ctx.fill();
        }

        /**
         * ---- 拇指尖(4) 到 食指尖(8) 的连线 ----
         * 这条线就是「捏合距离」，直接画出来能看出捏合判定准不准。
         */
        const thumb = lm[4];
        const index = lm[8];
        if (thumb && index) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = Math.max(1, 1.4 * dpr);
            ctx.setLineDash([3 * dpr, 3 * dpr]);
            ctx.beginPath();
            ctx.moveTo(mapX(thumb.x), mapY(thumb.y));
            ctx.lineTo(mapX(index.x), mapY(index.y));
            ctx.stroke();
            ctx.setLineDash([]);
        }

        // ---- 手掌中心标注左右手 ----
        if (handedness && handedness[h]) {
            const wrist = lm[0];
            const mid = lm[9];
            if (wrist && mid) {
                const cx = mapX((wrist.x + mid.x) / 2);
                const cy = mapY((wrist.y + mid.y) / 2);
                const label = handedness[h] === 'Left' ? 'L' : 'R';
                const fs = Math.max(9, 11 * dpr);
                ctx.font = `600 ${fs}px ui-monospace, Menlo, monospace`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = 'rgba(0,0,0,0.55)';
                ctx.beginPath();
                ctx.arc(cx, cy, fs * 0.72, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = color.line;
                ctx.fillText(label, cx, cy + fs * 0.04);
            }
        }
    }
}
