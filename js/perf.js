/**
 * 性能守护：只采样帧率用于状态栏提示，不再改动粒子数。
 *
 * 之前的问题（用户反馈「点进去很好看，慢慢就变暗、漩涡也没了」）：
 *  - 只要有一次采样掉到 45fps 以下就降档，且**只降不升**
 *  - 第 1 次降：少画 30% 粒子 → 螺旋变稀疏
 *  - 第 2 次降：降像素比 → 画面变模糊变暗
 *  - 第 3 次降：关 Bloom → 发光消失，整棵树暗淡
 * 开头的 2.5 秒里只要抖一下（加载模型、编译着色器），就永久降档。
 *
 * 现在的策略：
 *  - 判定阈值降到 30fps（真正卡才降，不是稍微掉帧就降）
 *  - 需要「连续 2 个采样周期都低」才降，避免瞬时抖动误判
 *  - 降档只降粒子数量（最不影响观感），不轻易关 Bloom
 *  - 帧率恢复后自动升档回来
 *  - 保留 3 秒暖机
 */
import { CONFIG, downgradeQuality, upgradeQuality } from './config.js';
import { applyPixelRatio, setBloomEnabled } from './scene.js';


const state = {
    frames: 0,
    elapsed: 0,
    ratio: 1,
    warmup: 3,          // 前 3 秒不判定
    lowStreak: 0,       // 连续低帧次数
    highStreak: 0,      // 连续高帧次数
    lastReport: '',
    minRatio: 0.5,      // 最低只降到 50%，不降到 70%/49%/34%
    maxRatio: 1,
};

export function initPerf() {
    state.frames = 0;
    state.elapsed = 0;
    state.lowStreak = 0;
    state.highStreak = 0;
}

/** 每帧调用（dt 秒）。 */
export function tickPerf(dt, onDowngrade) {
    if (document.hidden) {
        state.frames = 0;
        state.elapsed = 0;
        return;
    }

    state.elapsed += dt;
    state.frames++;

    if (state.elapsed < CONFIG.perf.sampleMs / 1000) return;

    const fps = state.frames / state.elapsed;
    state.frames = 0;
    state.elapsed = 0;

    if (state.warmup > 0) {
        state.warmup -= CONFIG.perf.sampleMs / 1000;
        return;
    }

    /**
     * 阈值：只有真正卡（<30fps）才算低。
     * 之前是 45fps，稍微掉一点就降档，太激进。
     */
    const LOW = 30;
    const HIGH = 55;

    if (fps < LOW) {
        state.lowStreak++;
        state.highStreak = 0;
    } else if (fps > HIGH) {
        state.highStreak++;
        state.lowStreak = 0;
    } else {
        // 中间区间：都不算，重置连续计数
        state.lowStreak = 0;
        state.highStreak = 0;
    }

    /**
     * 降档：必须连续 2 个周期都低才动。
     * 而且只降粒子数量（少画一些），不关 Bloom、不降像素比 ——
     * 那两个才是「变暗、变模糊」的原因。
     */
    // 不再自动降粒子数（用户反馈「漩涡粒子有时候会减少」）。
    // 之前：连续 2 个采样周期 <30fps 就 setParticleRatio 降 15%，
    // 恢复要连续 3 个周期 >55fps —— 切形态/捏合/编译着色器这些瞬间
    // 掉帧都会触发，漩涡（lights 层）粒子被悄悄砍掉。
    // 现在粒子数固定为画质档位配置值，采样只记录日志。
    state.ratio = 1;
    state.lowStreak = 0;
    state.highStreak = 0;
}

export function perfInfo() {
    return { ...state };
}
