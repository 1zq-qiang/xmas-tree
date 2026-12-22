/**
 * 全局配置与运行时状态。
 * 想调效果基本只改这一个文件就够了。
 */

export const CONFIG = {
    colors: {
        bg: 0x02040c,            // 深蓝黑（不是纯黑，留一点蓝调）
        fog: 0x02040c,
        gold: 0xffd166,
        warmGold: 0xffb347,
        leafDark: 0x0d5a24,
        leafMid: 0x27b34d,
        leafLight: 0x7dffa0,
        snow: 0xffffff,
        confetti: [0xff2d3a, 0xffd166, 0x2f8bff, 0xff7ab8, 0xffffff, 0x5fd97a],
        ornaments: [0xff2d3a, 0xffd166, 0x2f8bff, 0xff7ab8, 0xdfe9f5],
    },

    /**
     * 树色主题。每个主题定义三层主色、碎彩点缀、挂球配色、地面光晕、灯带色。
     * 切换只改 GPU 端颜色 uniform / instanceColor，不重建几何体，所以是瞬时的。
     */
    themes: {
        green: {
            label: '经典绿',
            swatch: '#27b34d',
            gain: 1.0,
            leafDark: 0x0a4a1e,
            leafMid: 0x2fd35e,
            leafLight: 0x9dffbb,
            leafCool: 0x4fd8d8,      // 冰蓝绿点缀
            confetti: [0xff2d3a, 0xffd166, 0x2f8bff, 0xff7ab8, 0xffffff, 0x5fd97a],
            ornaments: [0xff2d3a, 0xffd166, 0x2f8bff, 0xff7ab8, 0xdfe9f5],
            ground: 0x3fd97a,
            light: 0xffc93c,
        },
        white: {
            label: '雪白',
            swatch: '#e8f2ff',
            gain: 0.95,
            leafDark: 0x2b3f57,
            leafMid: 0xbcd8ee,
            leafLight: 0xffffff,
            leafCool: 0x9fdcff,
            confetti: [0x8fd0ff, 0xffd166, 0xff7ab8, 0xffffff],
            ornaments: [0xffd166, 0x2f8bff, 0xff2d3a, 0xffffff],
            ground: 0x9fc8e8,
            light: 0xfff0c0,
        },
        red: {
            label: '圣诞红',
            swatch: '#d42633',
            gain: 1.55,
            leafDark: 0x4a0509,
            leafMid: 0xe0303f,
            leafLight: 0xff9a9a,
            leafCool: 0xffb070,
            confetti: [0xffd166, 0xffffff, 0x2f9b47, 0xffe9a8],
            ornaments: [0xffd166, 0xffffff, 0x2f9b47, 0xffe9a8],
            ground: 0xd85a5a,
            light: 0xffd166,
        },
        gold: {
            label: '香槟金',
            swatch: '#e0b64a',
            gain: 1.32,
            leafDark: 0x4a3208,
            leafMid: 0xe8c05a,
            leafLight: 0xfff4c8,
            leafCool: 0xffd166,
            confetti: [0xffffff, 0xff2d3a, 0x2f9b47, 0xffb347],
            ornaments: [0xff2d3a, 0x2f9b47, 0xffffff, 0x2f8bff],
            ground: 0xd4af37,
            light: 0xfff0b0,
        },
        blue: {
            label: '冰蓝',
            swatch: '#3f8fdd',
            gain: 1.5,
            leafDark: 0x07203f,
            leafMid: 0x4a9ee8,
            leafLight: 0xc8f0ff,
            leafCool: 0x8fe8ff,
            confetti: [0xffffff, 0xffd166, 0xff7ab8, 0x8fd0ff],
            ornaments: [0xffd166, 0xffffff, 0xff7ab8, 0x8fd0ff],
            ground: 0x5aa8e8,
            light: 0xbfe8ff,
        },
        pink: {
            label: '樱花粉',
            swatch: '#e86aa8',
            gain: 1.32,
            leafDark: 0x5a0f35,
            leafMid: 0xf07ab8,
            leafLight: 0xffe0f0,
            leafCool: 0xffa8d8,
            confetti: [0xff8fc0, 0xffd166, 0x2f8bff, 0xffb8d8],
            ornaments: [0xffd166, 0xffffff, 0x2f8bff, 0xffb8d8],
            ground: 0xe88ab8,
            light: 0xffd0e8,
        },
    },

    activeTheme: 'green',

    /**
     * 画质档位。
     *
     * 填充率优化后重新标定（粒子 42px→22px、Bloom 半分辨率、
     * 片元去掉十字星芒），所以现在能放更多粒子而更流畅。
     */
    /**
     * 画质档位。
     *
     * 参考「拾光圣诞」：它只有 4800 颗粒子，形状清晰不过曝。
     * 我们之前 87,000 颗导致：
     *  - 树身过曝（白成一片）
     *  - 花环/爱心 直接糊成白条
     *  - GPU 负担重
     *
     * 现在大幅下调到「少而精」：粒子少 → 每颗可以更亮更大 → 形状锐利。
     */
    quality: {
        high:   { foliage: 14000, lights: 8000, ornaments: 160, glow: 200, dust: 1200, stars: 3600, meteors: 90, pixelRatio: 2,    bloom: true },
        medium: { foliage: 9000,  lights: 5200,  ornaments: 120, glow: 140, dust: 800,  stars: 2400, meteors: 60, pixelRatio: 1.75, bloom: true },
        low:    { foliage: 5500,  lights: 3000,  ornaments: 80,  glow: 100, dust: 500,  stars: 1500, meteors: 35, pixelRatio: 1.25, bloom: false },
    },
    particles: {
        // 各层数量由 applyQuality() 在启动时按设备填入
        treeHeight: 24,
        treeRadius: 8,
        leafSize: 0.22,          // 着色器里再乘 620/dist，实际屏幕上是 1.6~4px
        lightSize: 0.46,         // 螺旋灯带要看得见金色光带
        spiralTurns: 11,         // 金色螺旋绕 11 圈，从树底到树顶
        spiralTopT: 0.92,        // 螺旋终点（占树高比例），留出树尖到星星的空隙
    },

    render: {
        maxPixelRatio: 2,
    },

    bloom: {
        /**
         * Bloom 参数。
         *
         * 视频实测整体亮度只有 12~18（满值 255），画面太暗。
         * 之前为了压过曝把 strength 砍到 0.28、threshold 提到 0.86，
         * 结果几乎不泛光，整棵树失去「发光」感，还会越看越暗。
         *
         * 现在重新平衡：strength 0.55 / threshold 0.62 / radius 0.55，
         * 中高亮度粒子都能泛光，画面亮起来。
         * 过曝靠降低粒子 alpha 控制，不再靠砍 Bloom。
         */
        strength: 0.55,
        radius: 0.55,
        threshold: 0.62,
    },

    camera: {
        z: 50,
        minDistance: 15,
        maxDistance: 120,
        fitWidth: 26,
        fitHeight: 38,
        minFov: 30,
        maxFov: 64,
    },

    photos: {
        maxCount: 120,
        ringRadius: 13,
        ringTurns: 2.5,
        bobAmplitude: 0.55,
        bobSpeed: 0.7,
        orbitSpeed: 0.06,
        focusFill: 0.55,
        autoIntervalMs: 4000,
        placeholderCount: 6,
        bubble: {
            detailLimit: 40,
        },
        /**
         * 捏合放大时的相框样式。
         * 参考手机「新年快乐」照片边框：金色描边 + 节日纹样 + 角标。
         * 用 Canvas 程序化绘制，不依赖任何图片文件。
         */
        frames: {
            active: 'gold',      // 当前相框，见 FRAME_STYLES
            padding: 0.13,       // 相框相对照片的留白比例
        },
    },

    gestures: {
        fistExtensionRatio: 1.5,
        openExtensionRatio: 1.75,
        pinchRatio: 0.35,
        pointExtension: 1.45,
        minHandSize: 0.04,
        /** 形态切换防抖：连续这么多次识别结果一致才真正切换（30fps 下 5 帧 ≈ 0.17 秒，兼顾灵敏与稳定） */
        confirmFrames: 5,
        /** 手的横向 / 纵向位置平滑系数（越小越稳、越慢，0.18 约 0.2 秒跟上） */
        posSmooth: 0.18,
        /** 左右手标签是否互换（摄像头镜像导致，用户可切换） */
        swapHands: false,
        detectFps: 30,

        /**
         * 捏合速度 → 旋转速度（本次的核心交互）。
         *
         * 不把「是否捏合」当开关，而是取拇指食指间距 d(t) 的变化率：
         *     spinSpeed = clamp(|d'(t)| * gain, 0, maxSpin)
         * 捏得越快转得越快，松手后按 inertia 衰减。
         *
         * 标定参考（pinchRatio 是相对手掌长的比值，范围 0~1）：
         *  - 慢慢捏：每秒变化约 0.05 → 0.05 × 6 = 0.3 rad/s（慢转）
         *  - 正常捏：每秒变化约 0.3  → 0.3 × 6 = 1.8 rad/s（正常）
         *  - 快速捏：每秒变化约 0.8  → 0.8 × 6 = 4.8 → 被 max 钳到 3.4（快转）
         */
        pinchSpinGain: 6,        // 灵敏度：距离变化率 × 这个系数
        pinchSpinMax: 3.4,       // 最大角速度（rad/s）
        pinchSpinIdle: 0.15,     // 捏住不动时的基础转速（避免完全停死）
        pinchSpinSmooth: 0.18,   // 平滑滤波系数（越小越顺滑、越迟滞）
        pinchInertia: 1.9,       // 松手后角速度衰减系数（越大停得越快）
        pinchDeadZone: 0.008,    // 小于这个变化率视为手抖（0.008 ≈ 每秒 0.8% 掌长）
    },

    perf: {
        targetFps: 55,
        downgradeBelow: 45,
        sampleMs: 2000,
        maxDowngrades: 3,
    },

    music: {
        volume: 0.22,
        folder: './audio/',
        tracks: [
            { id: 'jingle', name: 'Jingle Bells', file: 'jingle-bells.mp3' },
            { id: 'silent', name: 'Silent Night', file: 'silent-night.mp3' },
            { id: 'wewish', name: 'We Wish You a Merry Christmas', file: 'we-wish-you.mp3' },
        ],
    },

    preload: {
        manifest: './images/manifest.json',
        /**
         * 占位图策略：默认**不加载任何外部示例照片**。
         *
         * 之前这里放了 3 张 Unsplash 风景照，导致用户没上传照片时
         * 全屏播放的是别人的机场图/风景图 —— 完全不是用户自己的照片。
         * 现在改成：没有照片就只显示程序化生成的占位雪花图，
         * 全屏播放会明确提示「先上传照片」。
         *
         * 想预置自己的照片：放进 images/ 并创建 manifest.json。
         */
        fallbackImages: [],
    },
};

/**
 * 运行时状态，模块之间共享读写。
 * mode: TREE 聚成树 | SCATTER 单手炸开 | BURST 双手满天 | FOCUS 看照片
 */
export const STATE = {
    mode: 'TREE',
    /** 形态：0=树 1=星光云 2=花环 3=爱心（参考拾光圣诞） */
    shape: 0,
    modeVersion: 0,
    focusTarget: null,
    hand: { detected: false, x: 0, y: 0, hands: 0 },
    rotation: { x: 0, y: 0 },
    /** 由捏合速度驱动的额外自转（rad/s），松手后按惯性衰减 */
    spin: { velocity: 0, pinching: false, lastDist: 0 },
    userControllingCamera: false,
    started: false,
    statusLocked: false,
    theme: 'green',
};

/** 取当前主题对象（找不到就退回经典绿）。 */
export function currentTheme() {
    return CONFIG.themes[STATE.theme] || CONFIG.themes.green;
}

/** 主题名列表，给 UI 生成按钮用。 */
export function themeNames() {
    return Object.keys(CONFIG.themes);
}

/** 切换形态的唯一入口。 */
export function setStateMode(mode) {
    if (STATE.mode === mode) return false;
    STATE.mode = mode;
    STATE.modeVersion++;
    return true;
}

/**
 * 按设备能力挑一档画质，并把结果写回 CONFIG.particles。
 * 想强制某一档可以加 URL 参数：?quality=high|medium|low
 */
export function applyQuality(forcedTier) {
    const forced = forcedTier ?? new URLSearchParams(location.search).get('quality');
    const valid = forced !== null && Object.prototype.hasOwnProperty.call(CONFIG.quality, forced);
    const tier = valid ? forced : detectTier();

    const q = CONFIG.quality[tier];
    Object.assign(CONFIG.particles, {
        foliage: q.foliage,
        lights: q.lights,
        ornaments: q.ornaments,
        glow: q.glow,
        dust: q.dust,
        stars: q.stars,
        meteors: q.meteors,
    });
    Object.assign(CONFIG.render, { pixelRatio: q.pixelRatio, bloom: q.bloom });
    CONFIG.activeQuality = tier;

    return tier;
}

function detectTier() {
    const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
    const cores = navigator.hardwareConcurrency || 4;
    const narrow = Math.min(window.innerWidth, window.innerHeight) < 500;

    if (isTouch && (narrow || cores <= 4)) return 'low';
    if (isTouch || cores <= 4) return 'medium';
    return 'high';
}

/** 运行时降档：perf.js 调它（只降不升，避免反复抖动）。 */
export function downgradeQuality() {
    const order = ['high', 'medium', 'low'];
    const idx = order.indexOf(CONFIG.activeQuality);
    if (idx < 0 || idx >= order.length - 1) return null;
    const next = order[idx + 1];
    const q = CONFIG.quality[next];
    Object.assign(CONFIG.particles, {
        foliage: q.foliage,
        lights: q.lights,
        ornaments: q.ornaments,
        glow: q.glow,
        dust: q.dust,
        stars: q.stars,
        meteors: q.meteors,
    });
    Object.assign(CONFIG.render, { pixelRatio: q.pixelRatio, bloom: q.bloom });
    CONFIG.activeQuality = next;
    return next;
}
/**
 * 运行时升档：帧率恢复后把画质提回来。
 *
 * 之前只有 downgradeQuality，降了就回不去 ——
 * 用户反馈「点进去很好看，过一会变暗」，这就是原因之一。
 */
export function upgradeQuality() {
    const order = ['low', 'medium', 'high'];
    const idx = order.indexOf(CONFIG.activeQuality);
    if (idx < 0 || idx >= order.length - 1) return null;

    const next = order[idx + 1];
    const q = CONFIG.quality[next];
    Object.assign(CONFIG.particles, {
        foliage: q.foliage,
        lights: q.lights,
        ornaments: q.ornaments,
        glow: q.glow,
        dust: q.dust,
        stars: q.stars,
        meteors: q.meteors,
    });
    Object.assign(CONFIG.render, { pixelRatio: q.pixelRatio, bloom: q.bloom });
    CONFIG.activeQuality = next;
    return next;
}
