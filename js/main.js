/**
 * 入口：搭场景 → 起渲染循环 → 等用户点「开始」再开音乐和摄像头。
 *
 * 渲染管线（每帧，全部在一个 rAF 里）：
 *  1. 形态值 morph 平滑逼近目标（TREE=0 / SCATTER=1）
 *  2. 旋转：捏合速度驱动 + 惯性衰减 + 手位置微调
 *  3. 粒子：只写几个 uniform，位置/闪烁/形态全在 GPU 算
 *  4. 星空/流星：散开模式下数量、频率、亮度提升
 *  5. 星星：始终置顶可见，散开时移到视觉中心偏上
 *  6. 渲染 + 后期
 */
import { CONFIG, STATE, applyQuality } from './config.js';
import { initScene, composer, controls, mainGroup, clock, renderer, camera, bloomPass } from './scene.js';
import {
    createTree, updateStar, updateGifts, updateGroundGlow,
    setStarBoost, updateStarPixelRatio, applyTheme, setStarVisible,
} from './tree.js';
import { initSky, updateSky } from './sky.js';
import { initFestive, updateFestive } from './festive.js?v=9';
import { updateParticleUniforms, MORPH_TARGET } from './particles-gpu.js';
import { initPhotos, loadInitialPhotos, updatePhotoBubbles, sortedPhotoParticles } from './photos.js';
import { initGestures, bindSpinControl, bindPhotoPinch } from './gestures.js?v=9';
import { initUI, hideLoader, setStatus, onStartClick } from './ui.js';
import { initDemo, isDemoMode, updateDemo } from './demo.js';
import { initPerf, tickPerf } from './perf.js';
import { initSceneFullscreen } from './scene-fullscreen.js';
import { initTitle } from './title.js';
import { initMagic, updateMagic, getLightShowState } from './magic.js?v=6';
import { startIntro, updateIntro } from './intro.js';

/* ---- 渲染循环状态（模块级，避免每帧分配） ---- */
let morph = 0;              // 当前形态值 0=树 1=铺满
let spinVelocity = 0;       // 捏合驱动的角速度
let rotateAccum = 0;        // 累计自转角
let starBoostPhase = 0;     // 螺旋到达顶部的相位
let colorCycle = 0;         // 旋转变色的色相进度（0..1 循环）
let photoDim = 1;           // 照片放大时粒子压暗（1=正常 0=隐藏）
let lastShape = 0;          // 上一帧的形态编号（检测切换用）
let prevShape = 0;          // 形态过渡的起点形态
let shapeBlend = 1;         // 形态过渡进度 0→1（约 0.5 秒完成）

function boot() {
    const tier = applyQuality();
    console.info(
        `[tree] 画质 ${tier}：星尘 ${CONFIG.particles.foliage} / 螺旋 ${CONFIG.particles.lights} / ` +
        `装饰球 ${CONFIG.particles.ornaments} / 辉光 ${CONFIG.particles.glow} / 微尘 ${CONFIG.particles.dust} / ` +
        `星空 ${CONFIG.particles.stars} / 流星 ${CONFIG.particles.meteors}`
    );

    initDemo(pickRandomPhoto);

    initScene();
    createTree();
    initSky(mainGroup.parent || mainGroup);   // 星空挂在 scene 上，不随树转
    initFestive(mainGroup.parent || mainGroup); // 飘雪 + 圣诞老人雪橇（同样挂在 scene 上）
    initMagic({ parent: mainGroup.parent || mainGroup, camera, renderer });
    initPhotos();
    initSceneFullscreen();     // 场景全屏（圣诞树占满屏幕）
    initTitle();
    initUI();
    initPerf();

    // 捏合速度 → 旋转
    bindSpinControl((velocity) => {
        spinVelocity = velocity;
    });

    // 捏合速度 → 照片放大/旋转（照片交互）
    bindPhotoPinch((speed) => {
        applyPhotoPinch(speed);
    });

    animate();
    hideLoader();

    loadInitialPhotos();

    if (isDemoMode()) return;

    onStartClick(async () => {
        // 已关闭进场自动演示：点开始后直接由手势/按钮控制
        setStatus('正在加载手势模型…');
        const ok = await initGestures();
        if (!ok) console.info('[tree] 手势不可用：鼠标拖拽/双指缩放/按钮都能玩');
    });
}

function pickRandomPhoto() {
    const photos = sortedPhotoParticles();
    return photos.length ? photos[Math.floor(Math.random() * photos.length)].group : null;
}

/** 照片捏合速度 → 传给 photos.js */
function applyPhotoPinch(speed) {
    if (STATE.mode !== 'FOCUS') return;
    const target = STATE.focusTarget;
    if (!target || !target.userData) return;
    // photos.js 会在 updatePhotoBubbles 里读取这个值
    target.userData.pinchSpeed = speed;
}

/* ============================================================
 * 主循环
 * ============================================================ */

function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.1);
    const time = clock.elapsedTime;
    const pr = renderer.getPixelRatio();
    const lightShow = getLightShowState();

    updateIntro(dt);
    updateDemo(dt, pickRandomPhoto);

    // ---------- 形态平滑逼近（帧率无关） ----------
    /**
     * 形态值。
     *
     * 关键修正（用户反馈「捏合放照片，圣诞树缩回去了」）：
     * 之前 MORPH_TARGET.FOCUS = 0，所以一进 FOCUS 粒子就聚回成树。
     *
     * 现在 FOCUS 状态下**保持进入前的形态**：
     * 如果是散开状态看的照片，背景就一直是散开的。
     */
    /**
     * 形态值（0=树 1=铺满）。
     *
     * 只有 shape=0（圣诞树）才需要 morph=0；
     * 其他形态（云/花环/爱心/散开）以及 FOCUS 都用 morph=1。
     */
    const targetMorph = STATE.shape === 0 && STATE.mode !== 'FOCUS' ? 0 : 1;
    morph += (targetMorph - morph) * (1 - Math.exp(-3.4 * dt));

    // ---------- 形态切换过渡（粒子从旧形态平滑飞到新形态） ----------
    if (STATE.shape !== lastShape) {
        prevShape = lastShape;
        lastShape = STATE.shape;
        shapeBlend = 0;
    }
    if (shapeBlend < 1) {
        shapeBlend += (1 - shapeBlend) * (1 - Math.exp(-7.0 * dt));
        if (shapeBlend > 0.995) shapeBlend = 1;
    }

    // ---------- 旋转 ----------
    updateRotation(dt);

    /**
     * ---------- 螺旋与星星的联动 ----------
     *
     * 金色螺旋绕 11 圈，每转完一圈就是一次「经过树顶」的脉冲。
     * 用 sin 提取周期，让星星在这个瞬间增强发光 —— 这样螺旋和星星
     * 产生连续的视觉联系，而不是两个孤立的东西。
     */
    const spiralPhase = (rotateAccum * CONFIG.particles.spiralTurns) / (Math.PI * 2);
    const pulse = Math.max(0, Math.sin(spiralPhase * Math.PI * 2));
    starBoostPhase = Math.pow(pulse, 6);
    setStarBoost(Math.max(starBoostPhase * (1 - morph * 0.7), lightShow.pulse));
    if (bloomPass) bloomPass.strength = CONFIG.bloom.strength + lightShow.pulse * 0.5;

    /**
     * ---------- 旋转变色 ----------
     *
     * 参考视频：旋转时整个画面的颜色在循环变化（红→蓝→金→绿）。
     * 色相进度跟着累计自转角走，所以「转得越快，变色越快」，
     * 而且停止旋转后颜色就停住，不会有莫名的自动变色。
     *
     * 只在散开状态生效（聚成树时要保持圣诞树本来的绿色）。
     */
    const cycleTarget = morph > 0.15 ? (rotateAccum / (Math.PI * 2)) % 1 : colorCycle;
    colorCycle += (cycleTarget - colorCycle) * (1 - Math.exp(-3 * dt));
    // 处理 1→0 的跳变（用最短路径插值）
    if (Math.abs(cycleTarget - colorCycle) > 0.5) {
        colorCycle = cycleTarget;
    }

    // ---------- 粒子：只更新 uniform ----------
    mainGroup.updateMatrixWorld(true);
    /**
     * 照片放大（FOCUS）时，粒子树 / 螺旋 / 装饰球也一起压暗隐藏。
     * 用户要求「放照片的时候不要有星、流星雨在里面，照片要完整干净」。
     * photoDim 从 1 平滑过渡到 0，避免瞬间黑屏。
     */
    const photoDimTarget = STATE.mode === 'FOCUS' ? 0 : 1;
    photoDim += (photoDimTarget - photoDim) * (1 - Math.exp(-9 * dt));

    updateParticleUniforms({
        time,
        morph,
        rotate: rotateAccum,
        pixelRatio: pr,
        starBoost: starBoostPhase,
        colorCycle,
        shape: STATE.shape,
        shapePrev: prevShape,
        shapeBlend,
        photoDim,
        showPulse: lightShow.pulse,
    });

    // ---------- 其它系统 ----------
    updatePhotoBubbles(dt, STATE.mode);
    updateStar(dt, morph);
    updateStarPixelRatio(pr);
    // FOCUS 放大照片时隐藏树顶星星，避免星星从照片框后面露出来
    setStarVisible(STATE.mode !== 'FOCUS');
    updateGifts(morph);
    updateGroundGlow(morph);
    /**
     * 照片放大（FOCUS）时：背景星空 / 流星 / 微尘 全部隐藏，
     * 保证照片里没有星点、没有流星，画面干净。
     */
    updateSky(time, dt, pr, morph, STATE.mode === 'FOCUS' || lightShow.fireworks);
    // 飘雪常驻；圣诞老人每约 26 秒横穿夜空一次
    updateFestive(time, dt, pr, STATE.mode === 'FOCUS');
    updateMagic(time, dt, pr, STATE.mode === 'FOCUS');

    controls.update();
    composer.render();

    tickPerf(dt, (msg) => setStatus(msg));
}

/**
 * 旋转与摆动逻辑：
 *  - 捏合速度直接叠加到角速度（绕 Y 轴自转）
 *  - 手的横向位置 → 左右摆动（Y 轴偏移）
 *  - 手的纵向位置 → 上下俯仰（X 轴倾斜）
 *  - 松手后指数衰减（惯性）
 *  - 无手时慢速自动旋转，画面不死
 */
function updateRotation(dt) {
    /**
     * 自动旋转：逆时针（从观众视角看，树面向左转）。
     *
     * 视频里画面完全静止（实测质心 0.478→0.476，几乎不动），
     * 看起来像「死了」。这里加回缓慢自转。
     *
     * 方向说明：
     *   mainGroup.rotation.y 增大 = 从上方看逆时针
     *   从观众视角看，树正面会向左移动 → 视觉上是「向左旋转」
     *   这是圣诞树展示的常规方向
     *
     * 速度 0.18 rad/s ≈ 每 35 秒转一圈，慢到不打扰，但画面是活的。
     */
    const baseSpin = getLightShowState().active ? 0.68 : STATE.mode === 'TREE' ? 0.18 : 0.12;

    // 惯性衰减
    spinVelocity *= Math.exp(-CONFIG.gestures.pinchInertia * dt);

    if (STATE.hand.detected && STATE.mode !== 'FOCUS') {
        /**
         * 手摆动 → 画面跟着摆动。
         *
         * STATE.hand.x 是手的横向位置（-1..1，已翻转成"手往右→画面往左"），
         * STATE.hand.y 是纵向位置（-1..1）。
         */
        const targetY = STATE.hand.x * Math.PI * 0.55;
        const targetX = STATE.hand.y * Math.PI * 0.18;

        STATE.rotation.y += (targetY - STATE.rotation.y) * 3.2 * dt;
        STATE.rotation.x += (targetX - STATE.rotation.x) * 2.4 * dt;
    } else {
        // 没有手：缓慢回正
        STATE.rotation.y += (0 - STATE.rotation.y) * 1.0 * dt;
        STATE.rotation.x += (0 - STATE.rotation.x) * 1.0 * dt;
    }

    const autoSpin = STATE.userControllingCamera ? 0 : baseSpin;
    rotateAccum += (autoSpin + spinVelocity) * dt;

    /**
     * 关键：mainGroup 的自转 = 手摆动的偏移 + 累加自转。
     *
     * 之前的 bug：只赋了 STATE.rotation.y（手摆动量，没手时恒为 0），
     * rotateAccum 算了却没用上 → 画面完全不动。
     */
    /**
     * 自转：所有形态都转（用户反馈「散开不旋转」）。
     *
     * 之前只让树形态转，因为花环/爱心是平面图形，转了会变形。
     * 但用户明确要求「散开也要旋转」。
     *
     * 折中方案：
     *  - 树 / 散开 / 云：正常自转
     *  - 花环 / 爱心：也自转，但速度降一半
     *    （它们是平面图形，慢转不影响识别，还能看到立体感）
     */
    /**
     * 花环/爱心是「正面朝向相机的平面图形」→ 不旋转。
     *
     * 之前给它们半速旋转，结果转 4 秒就转向侧面变成一条竖线
     * （用户要「有形体」的效果，必须一直正面）。
     * 树/云/散开正常旋转。
     */
    const isFlatShape = STATE.shape === 2 || STATE.shape === 3;
    const spinScale = isFlatShape ? 0 : 1.0;

    mainGroup.rotation.y = (rotateAccum + STATE.rotation.y) * spinScale;
    mainGroup.rotation.x = STATE.rotation.x;
}

boot();
