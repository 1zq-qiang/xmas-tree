/**
 * 界面：开始页、加载遮罩、上传、自动播放、音乐控件、快捷键、状态条。
 */
import { STATE, CONFIG, setStateMode } from './config.js';
import { handleImageUpload, sortedPhotoParticles, photoCount, clearAllPhotos } from './photos.js';
import { saveImage } from './capture.js';
import { isDemoMode } from './demo.js';
import { getMusicState, toggleMusic, nextTrack, setVolume, startMusic } from './music.js';
import { bindAutoplayStop } from './gestures.js';
import { togglePreview, isPreviewHidden, initPreviewVisibility } from './gestures.js';
import { toggleHandOverlay, isHandOverlayVisible } from './hand-overlay.js';
import { applyTheme, cycleTheme } from './tree.js';
import { initTitle, setTitle, resetTitle, getTitleConfig } from './title.js';
import { toggleSceneFullscreen, onSceneFullscreenChange } from './scene-fullscreen.js';
import { bindShapeSink } from './gestures.js';
import { FRAME_STYLES, frameStyleNames } from './frames.js';
import { stopIntro } from './intro.js';

const SEEN_KEY = 'grand-luxury-tree:onboarded';
const PANEL_KEY = 'grand-luxury-tree:panel-collapsed';
const THEME_KEY = 'grand-luxury-tree:theme';

let statusEl = null;
let debugEl = null;
let onboardingEl = null;
let startScreenEl = null;

/* 自动播放状态 */
const AUTO = { on: false, timer: null, order: 'seq', index: 0 };

export function initUI() {
    statusEl = document.getElementById('status-info');
    debugEl = document.getElementById('debug-info');
    onboardingEl = document.getElementById('onboarding');
    startScreenEl = document.getElementById('start-screen');

    /**
     * 上传后显示「已载入 N 张照片」。
     * 用户反馈「上传18张只看到3张」——给一个明确的数量反馈便于确认。
     */
    const onUpload = (e) => {
        /**
         * 先快照文件列表：handleImageUpload 会把 e.target.value 清空。
         * HEIC 现在由 photos.js 自动转 JPG（heic2any），
         * 这里的提示文案交给 photos.js 的 photo-note 去写。
         */
        const all = Array.from(e.target.files || []);
        const heicCount = all.filter((f) => /\.(heic|heif)$/i.test(f.name)).length;

        handleImageUpload(e);
        setTimeout(() => {
            const n = photoCount();
            setStatus(`已载入 ${n} 张照片（上限 ${CONFIG.photos.maxCount}）`);
            const noteEl = document.getElementById('photo-note');
            if (noteEl && !heicCount) noteEl.textContent = '';
        }, 1200);
    };
    document.getElementById('file-input').addEventListener('change', onUpload);
    document.getElementById('folder-input').addEventListener('change', onUpload);

    /**
     * 退出/离开页面时自动清理照片资源（用户要求「退出来的时候自动清理缓存」）。
     *
     *  - pagehide：关闭标签页、刷新、前进后退时触发
     *  - beforeunload：兜底
     * 清理 = 释放贴图（GPU）、材质、blob URL，避免下次打开还堆着内存/卡顿。
     */
    window.addEventListener('pagehide', () => { try { clearAllPhotos(); } catch { /* 忽略 */ } });
    window.addEventListener('beforeunload', () => { try { clearAllPhotos(); } catch { /* 忽略 */ } });

    document.getElementById('save-btn').addEventListener('click', onSave);
    document.getElementById('help-btn').addEventListener('click', () => toggleOnboarding(true));
    document.getElementById('onboarding-close').addEventListener('click', () => toggleOnboarding(false));

    // 触摸设备（平板没有 T/S 键）的形态按钮
    document.getElementById('mode-tree').addEventListener('click', () => setMode('TREE'));
    document.getElementById('mode-scatter').addEventListener('click', () => setMode('SCATTER'));
    document.getElementById('mode-focus').addEventListener('click', () => setMode('FOCUS'));

    // 自动循环看图
    // 自动播放已移除（用户要求去掉）

    // 场景全屏（圣诞树占满屏幕，照片功能不受影响）
    initSceneFullscreenUI();

    // 摄像头画面显示/隐藏
    initCameraPreviewUI();

    // 相框选择器
    // 形态切换栏（4 形态：树/星光云/花环/爱心）
    initShapeDock();

    buildFrameRow();

    // 标题编辑
    initTitleEditor();

    // 树色主题
    buildThemeRow();

    // 音乐
    document.getElementById('music-btn').addEventListener('click', onMusicToggle);
    document.getElementById('music-next').addEventListener('click', onMusicNext);
    const vol = document.getElementById('music-vol');
    vol.value = String(CONFIG.music.volume);
    vol.addEventListener('input', () => setVolume(Number(vol.value)));
    updateMusicUI();

    // 开始按钮：一次性解锁音频 + 摄像头
    document.getElementById('start-btn').addEventListener('click', onStart);

    // 手势主动切形态时，自动播放让位
    bindAutoplayStop(() => {
        if (AUTO.on) toggleAuto(false);
    });

    // 面板收起/展开（按键 U 或点右上角小箭头）
    const panelToggle = document.getElementById('panel-toggle');
    if (panelToggle) panelToggle.addEventListener('click', () => togglePanel());

    // 记住上次的面板状态
    if (readFlag(PANEL_KEY)) setPanelCollapsed(true);

    // 恢复上次的树色
    try {
        const saved = localStorage.getItem(THEME_KEY);
        if (saved && CONFIG.themes[saved]) selectTheme(saved);
    } catch {
        /* 忽略 */
    }

    window.addEventListener('keydown', onKeyDown);

    // 已看过引导就直接显示开始页（开始页每次都要点，用于解锁音频）
    if (isDemoMode()) hideStartScreen();
}

/* ---------------- 开始页 ---------------- */

let startHandler = null;

/** main.js 注册：点开始时要做的事（开音乐、开摄像头）。 */
export function onStartClick(fn) {
    startHandler = fn;
}

async function onStart() {
    STATE.started = true;
    hideStartScreen();
    // 音乐必须在这里同步触发（用户手势上下文）
    startMusic().then(updateMusicUI);
    if (startHandler) await startHandler();
}

function hideStartScreen() {
    if (!startScreenEl) return;
    startScreenEl.classList.add('hidden');
    // 立刻取消命中测试：只靠 CSS 过渡的话，0.6 秒内它还会吃掉所有点击
    startScreenEl.style.pointerEvents = 'none';
    setTimeout(() => {
        startScreenEl.style.display = 'none';
    }, 600);
}

/* ---------------- 摄像头预览显隐（保留原功能） ---------------- */

/* ---------------- 摄像头画面显示/隐藏 ---------------- */

let camPreviewBtn = null;

function initCameraPreviewUI() {
    camPreviewBtn = document.getElementById('cam-preview-btn');
    if (!camPreviewBtn) return;

    // 应用上次的设置（默认隐藏）
    initPreviewVisibility();
    updateCamPreviewBtn();

    camPreviewBtn.addEventListener('click', () => {
        togglePreview();
        updateCamPreviewBtn();
    });

    // 手部骨架开关
    const overlayBtn = document.getElementById('hand-overlay-btn');
    if (overlayBtn) {
        updateOverlayBtn();
        overlayBtn.addEventListener('click', () => {
            toggleHandOverlay();
            updateOverlayBtn();
            setStatus(isHandOverlayVisible() ? '手部骨架已显示' : '手部骨架已隐藏');
        });
    }

    /**
     * 左右手互换。
     *
     * MediaPipe 的左右手标签在不同设备/浏览器上可能反，
     * 导致「左手捏合」被当成右手、「右手伸指」被当成左手。
     * 点这个按钮切换，状态存 localStorage。
     */
    const swapBtn = document.getElementById('swap-hands-btn');
    if (swapBtn) {
        const KEY = 'grand-luxury-tree:swap-hands';
        try {
            if (localStorage.getItem(KEY) === '1') CONFIG.gestures.swapHands = true;
        } catch { /* 忽略 */ }
        updateSwapBtn();

        swapBtn.addEventListener('click', () => {
            CONFIG.gestures.swapHands = !CONFIG.gestures.swapHands;
            try {
                localStorage.setItem(KEY, CONFIG.gestures.swapHands ? '1' : '0');
            } catch { /* 忽略 */ }
            updateSwapBtn();
            setStatus(
                CONFIG.gestures.swapHands
                    ? '已互换左右手 · 现在是左手捏合看照片'
                    : '已恢复默认左右手'
            );
        });
    }
}

function updateSwapBtn() {
    const btn = document.getElementById('swap-hands-btn');
    if (!btn) return;
    const on = CONFIG.gestures.swapHands === true;
    const textEl = btn.querySelector('.btn-text');
    if (textEl) textEl.textContent = on ? '已互换' : '左右互换';
    btn.classList.toggle('active', on);
}

function updateOverlayBtn() {
    const btn = document.getElementById('hand-overlay-btn');
    if (!btn) return;
    const on = isHandOverlayVisible();
    const textEl = btn.querySelector('.btn-text');
    const iconEl = btn.querySelector('.btn-icon');
    if (textEl) textEl.textContent = on ? '骨架开' : '骨架关';
    if (iconEl) iconEl.textContent = on ? '🦴' : '🚫';
    btn.classList.toggle('active', on);
}

function updateCamPreviewBtn() {
    if (!camPreviewBtn) return;
    const hidden = isPreviewHidden();
    const textEl = camPreviewBtn.querySelector('.btn-text');
    const iconEl = camPreviewBtn.querySelector('.btn-icon');

    // 隐藏中 → 按钮提示「显示画面」；显示中 → 提示「隐藏画面」
    if (textEl) textEl.textContent = hidden ? '显示画面' : '隐藏画面';
    if (iconEl) iconEl.textContent = hidden ? '👁' : '🚫';
    camPreviewBtn.classList.toggle('active', !hidden);
}

/* ---------------- 形态切换栏 ---------------- */

/**
 * 4 形态切换（参考「拾光圣诞」）：
 *  0 = 圣诞树   1 = 星光云   2 = 圣诞花环   3 = 爱心
 *
 * 实现：改 STATE.shape，着色器按它选 aTree/aScatter/aRing/aHeart 位置。
 */
function initShapeDock() {
    const dock = document.getElementById('shape-dock');
    if (!dock) return;

    dock.querySelectorAll('button[data-shape]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const shape = Number(btn.dataset.shape);
            setShape(shape);
        });
    });

    /**
     * 手势切形态时，只更新按钮高亮，不重复调用 setShape
     * （gestures.js 已经改了 STATE.shape 和 STATE.mode）。
     */
    bindShapeSink((shape) => {
        const names = ['圣诞树', '星光云', '圣诞花环', '爱心'];
        dock.querySelectorAll('button[data-shape]').forEach((b) => {
            b.classList.toggle('selected', Number(b.dataset.shape) === shape);
        });
        setStatus('手势切换 → ' + names[shape]);
    });
}

/**
 * 切换形态。
 *
 * 0 = 圣诞树  1 = 星光云  2 = 圣诞花环  3 = 爱心  4 = 散开
 *
 * 散开（4）和星光云（1）是两个不同形态：
 *  - 星光云：粒子聚成中心密集的云团
 *  - 散开：粒子均匀铺满整个屏幕
 */
export function setShape(shape) {
    stopIntro();
    const s = Math.max(0, Math.min(4, Number(shape) || 0));
    STATE.shape = s;
    STATE.focusTarget = null;

    setStateMode(s === 0 ? 'TREE' : 'SCATTER');

    // 更新按钮高亮（散开没有对应按钮，全部取消高亮）
    const dock = document.getElementById('shape-dock');
    if (dock) {
        dock.querySelectorAll('button[data-shape]').forEach((btn) => {
            btn.classList.toggle('selected', Number(btn.dataset.shape) === s);
        });
    }

    const names = ['圣诞树', '星光云', '圣诞花环', '爱心', '散开'];
    setStatus('形态：' + names[s]);
    return s;
}

/* ---------------- 相框选择 ---------------- */



const FRAME_KEY = 'grand-luxury-tree:frame';

function buildFrameRow() {
    const row = document.getElementById('frame-row');
    if (!row) return;

    // 恢复上次选择
    try {
        const saved = localStorage.getItem(FRAME_KEY);
        if (saved && FRAME_STYLES[saved]) CONFIG.photos.frames.active = saved;
    } catch {
        /* 忽略 */
    }

    row.innerHTML = '';

    for (const name of frameStyleNames()) {
        const style = FRAME_STYLES[name];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'frame-swatch';
        btn.dataset.frame = name;
        btn.title = style.label;

        if (style.main) {
            // 用样式主色做一个渐变预览
            btn.style.setProperty('--frame-a', style.main);
            btn.style.setProperty('--frame-b', style.bg || '#101010');
            btn.innerHTML = `<span class="frame-dot"></span><span class="frame-name">${style.label}</span>`;
        } else {
            btn.classList.add('frame-none');
            btn.innerHTML = `<span class="frame-dot"></span><span class="frame-name">${style.label}</span>`;
        }

        if (CONFIG.photos.frames.active === name) btn.classList.add('active');
        btn.addEventListener('click', () => selectFrame(name));
        row.appendChild(btn);
    }
}

export function selectFrame(name) {
    if (!FRAME_STYLES[name]) return;
    CONFIG.photos.frames.active = name;

    const row = document.getElementById('frame-row');
    if (row) {
        row.querySelectorAll('.frame-swatch').forEach((el) => {
            el.classList.toggle('active', el.dataset.frame === name);
        });
    }

    try {
        localStorage.setItem(FRAME_KEY, name);
    } catch {
        /* 忽略 */
    }

    setStatus('相框：' + FRAME_STYLES[name].label);
}

/** 循环切换相框（F 键） */
export function nextFrame() {
    const names = frameStyleNames();
    const i = names.indexOf(CONFIG.photos.frames.active);
    selectFrame(names[(i + 1) % names.length]);
}

/* ---------------- 场景全屏 ---------------- */

function initSceneFullscreenUI() {
    const btn = document.getElementById('scene-fs-btn');
    if (!btn) return;

    btn.addEventListener('click', async () => {
        await toggleSceneFullscreen();
    });

    // 全屏状态变化时更新按钮文字
    onSceneFullscreenChange((isFull) => {
        const textEl = btn.querySelector('.btn-text');
        const iconEl = btn.querySelector('.btn-icon');
        if (textEl) textEl.textContent = isFull ? '退出全屏' : '全屏看树';
        if (iconEl) iconEl.textContent = isFull ? '⤢' : '⛶';
        btn.classList.toggle('active', isFull);
        setStatus(isFull ? '已进入场景全屏 · 按 G 或 ESC 退出' : '已退出全屏');
    });
}

/* ---------------- 标题编辑 ---------------- */

let titleEditorEl = null;

function initTitleEditor() {
    titleEditorEl = document.getElementById('title-editor');
    const btn = document.getElementById('title-btn');
    if (!titleEditorEl || !btn) return;

    const textInput = document.getElementById('title-text');
    const sizeInput = document.getElementById('title-size');
    const spacingInput = document.getElementById('title-spacing');
    const colorInput = document.getElementById('title-color');
    const offsetInput = document.getElementById('title-offset');
    const preview = document.getElementById('title-preview-text');

    const sizeVal = document.getElementById('title-size-val');
    const spacingVal = document.getElementById('title-spacing-val');
    const colorVal = document.getElementById('title-color-val');
    const offsetVal = document.getElementById('title-offset-val');

    /** 把当前配置同步到控件 */
    const syncFromConfig = () => {
        const c = getTitleConfig();
        textInput.value = c.text || '';
        sizeInput.value = c.size || 0;
        spacingInput.value = c.letterSpacing || 0;
        offsetInput.value = c.offsetY || 0;
        if (c.color) colorInput.value = c.color;
        updateLabels();
        updatePreview();
    };

    const updateLabels = () => {
        sizeVal.textContent = +sizeInput.value > 0 ? sizeInput.value + 'px' : '自动';
        spacingVal.textContent = +spacingInput.value > 0 ? spacingInput.value + 'px' : '默认';
        offsetVal.textContent = offsetInput.value;
        colorVal.textContent = colorInput.dataset.useGradient === '1' ? '金色渐变' : colorInput.value;
    };

    const updatePreview = () => {
        const text = textInput.value.trim() || 'Merry Christmas';
        preview.textContent = text;
        const c = getTitleConfig();
        preview.style.fontSize = (+sizeInput.value > 0 ? +sizeInput.value : 34) * 0.62 + 'px';
        preview.style.letterSpacing = +spacingInput.value > 0 ? spacingInput.value * 0.7 + 'px' : '';
        if (colorInput.dataset.useGradient === '1') {
            preview.style.background = 'linear-gradient(to bottom, #ffffff, #eebb66)';
            preview.style.webkitBackgroundClip = 'text';
            preview.style.backgroundClip = 'text';
            preview.style.webkitTextFillColor = 'transparent';
            preview.style.color = 'transparent';
        } else {
            preview.style.background = 'none';
            preview.style.webkitBackgroundClip = 'initial';
            preview.style.backgroundClip = 'initial';
            preview.style.webkitTextFillColor = colorInput.value;
            preview.style.color = colorInput.value;
        }
    };

    /** 任何改动都立刻应用到真实标题（实时预览） */
    const commit = () => {
        setTitle({
            text: textInput.value,
            size: +sizeInput.value,
            letterSpacing: +spacingInput.value,
            color: colorInput.dataset.useGradient === '1' ? '' : colorInput.value,
            offsetY: +offsetInput.value,
        });
        updateLabels();
        updatePreview();
    };

    // 打开时同步一次
    btn.addEventListener('click', () => {
        syncFromConfig();
        titleEditorEl.hidden = false;
    });

    textInput.addEventListener('input', commit);
    sizeInput.addEventListener('input', commit);
    spacingInput.addEventListener('input', commit);
    offsetInput.addEventListener('input', commit);

    colorInput.addEventListener('input', () => {
        colorInput.dataset.useGradient = '0';
        commit();
    });

    document.getElementById('title-color-reset').addEventListener('click', () => {
        colorInput.dataset.useGradient = '1';
        commit();
    });

    document.getElementById('title-close').addEventListener('click', () => {
        titleEditorEl.hidden = true;
    });

    document.getElementById('title-reset').addEventListener('click', () => {
        resetTitle();
        syncFromConfig();
    });

    // 初始化：默认用渐变
    if (!getTitleConfig().color) colorInput.dataset.useGradient = '1';
    syncFromConfig();
}

function toggleTitleEditor(force) {
    if (!titleEditorEl) return;
    const show = typeof force === 'boolean' ? force : titleEditorEl.hidden;
    titleEditorEl.hidden = !show;
}

/* ---------------- 树色主题 ---------------- */

/**
 * 按 CONFIG.themes 生成色块按钮。
 * 色块本身用主题的 swatch 色，点一下即时换色（只重刷 instanceColor）。
 */
function buildThemeRow() {
    const row = document.getElementById('theme-row');
    if (!row) return;
    row.innerHTML = '';

    Object.keys(CONFIG.themes).forEach((name) => {
        const theme = CONFIG.themes[name];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'theme-swatch';
        btn.dataset.theme = name;
        btn.title = theme.label;
        btn.setAttribute('aria-label', '树色：' + theme.label);
        btn.style.setProperty('--swatch', theme.swatch);
        if (name === STATE.theme) btn.classList.add('active');

        btn.addEventListener('click', () => selectTheme(name));
        row.appendChild(btn);
    });
}

/** 选中某个主题并同步高亮。 */
export function selectTheme(name) {
    const applied = applyTheme(name);
    document.querySelectorAll('.theme-swatch').forEach((el) => {
        el.classList.toggle('active', el.dataset.theme === applied);
    });
    const theme = CONFIG.themes[applied];
    if (theme) setStatus('树色：' + theme.label);
    try {
        localStorage.setItem(THEME_KEY, applied);
    } catch {
        /* 隐身模式忽略 */
    }
    return applied;
}

/** 循环切下一个树色（按键 C）。 */
export function nextTheme() {
    const name = cycleTheme();
    document.querySelectorAll('.theme-swatch').forEach((el) => {
        el.classList.toggle('active', el.dataset.theme === name);
    });
    const theme = CONFIG.themes[name];
    if (theme) setStatus('树色：' + theme.label);
    try {
        localStorage.setItem(THEME_KEY, name);
    } catch {
        /* 忽略 */
    }
    return name;
}

/* ---------------- 控制面板收起 / 展开 ---------------- */

let panelCollapsed = false;

/**
 * 收起面板：只留右上角一个小箭头，画面几乎全给树。
 * 状态存 localStorage，下次打开保持。
 */
export function setPanelCollapsed(collapsed) {
    panelCollapsed = collapsed;
    document.body.classList.toggle('panel-collapsed', collapsed);

    const toggle = document.getElementById('panel-toggle');
    if (toggle) {
        toggle.classList.toggle('collapsed', collapsed);
        const icon = toggle.querySelector('.panel-toggle-icon');
        if (icon) icon.textContent = collapsed ? '▴' : '▾';
        toggle.title = collapsed ? '显示控制面板（U）' : '隐藏控制面板（U）';
    }

    try {
        localStorage.setItem(PANEL_KEY, collapsed ? '1' : '0');
    } catch {
        /* 隐身模式忽略 */
    }
    return collapsed;
}

export function togglePanel(force) {
    return setPanelCollapsed(typeof force === 'boolean' ? force : !panelCollapsed);
}

export function isPanelCollapsed() {
    return panelCollapsed;
}

function readFlag(key) {
    try {
        return localStorage.getItem(key) === '1';
    } catch {
        return false;
    }
}

/* ---------------- 首次引导 ---------------- */

function toggleOnboarding(show) {
    if (!onboardingEl) return;
    onboardingEl.hidden = !show;
    if (show) return;
    try {
        localStorage.setItem(SEEN_KEY, '1');
    } catch {
        /* 隐身模式忽略 */
    }
}

/* ---------------- 保存图片 ---------------- */

async function onSave(e) {
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Saving…';

    try {
        const ok = await saveImage();
        btn.textContent = ok ? 'Saved' : 'Failed';
    } catch (err) {
        console.error('[tree] 保存图片失败', err);
        btn.textContent = 'Failed';
    }

    setTimeout(() => {
        btn.textContent = label;
        btn.disabled = false;
    }, 1600);
}

/* ---------------- 快捷键 ---------------- */

function onKeyDown(e) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isDemoMode()) return;

    if (e.key === 'Escape') {
        toggleOnboarding(false);
        return;
    }

    switch (e.key.toLowerCase()) {
        case 'u':
            // 收起 / 展开控制面板
            togglePanel();
            break;
        case 'c':
            // 循环切换树色
            nextTheme();
            break;
        case 'f':
            // 循环切换相框
            nextFrame();
            break;
        case 'g':
            // 场景全屏（圣诞树占满屏幕）
            toggleSceneFullscreen();
            break;
        case 'p':
            // 标题编辑
            toggleTitleEditor();
            break;
        case 'v':
            // 显示/隐藏摄像头画面
            togglePreview();
            updateCamPreviewBtn();
            break;
        case 'b':
            // 显示/隐藏手部骨架
            toggleHandOverlay();
            updateOverlayBtn();
            setStatus(isHandOverlayVisible() ? '手部骨架已显示' : '手部骨架已隐藏');
            break;
        case 'h':
            document.body.classList.toggle('ui-hidden-all');
            break;
        case 'd':
            document.body.classList.toggle('debug-visible');
            break;
        case 't':
            setMode('TREE');
            break;
        case 's':
            setMode('SCATTER');
            break;
        case 'b':
            setMode('BURST');
            break;
        case 'a':
            toggleAuto();
            break;
        case 'm':
            onMusicToggle();
            break;
        case 'n':
            onMusicNext();
            break;
    }
}

/* ---------------- 形态切换（统一入口） ---------------- */

/**
 * TREE / SCATTER / BURST / FOCUS 的唯一入口：按钮、键盘、手势都走这里。
 * FOCUS 需要照片，没有就提示，不进入空状态。
 */
/** 捏合看照片的游标：每次捏合按顺序看下一张 */
let focusCursor = 0;

export function setMode(mode) {
    stopIntro();
    // BURST 已合并进 SCATTER（散开和满天是同一个效果）
    if (mode === 'BURST') mode = 'SCATTER';

    if (mode === 'FOCUS') {
        /**
         * 用「顺序轮换」而不是随机抽。
         *
         * 用户反馈：「怎么来来回回还是那几张照片」。
         * 之前用 Math.random() 抽，随机有重复 → 老看到同几张。
         * 现在用游标顺序轮换：每次捏合看下一张，转完一圈再回来。
         */
        const target = pickNextPhoto();
        if (!target) {
            setStatus('先选几张照片，再点「看照片」');
            return false;
        }
        STATE.focusTarget = target;
        setStateMode('FOCUS');
        return true;
    }

    if (AUTO.on) toggleAuto(false);
    STATE.focusTarget = null;
    setStateMode(mode);
    return true;
}

/**
 * 顺序取下一张照片（循环）。
 * 只取「用户真正上传的照片」（有 url 的），跳过占位图。
 */
function pickNextPhoto() {
    const photos = sortedPhotoParticles();
    if (!photos.length) return null;
    const real = photos.filter((p) => p.url);
    const pool = real.length ? real : photos;

    const target = pool[focusCursor % pool.length];
    focusCursor = (focusCursor + 1) % pool.length;
    return target.group;
}

/** 随机（保留给 demo 用） */
function pickRandomPhoto() {
    const photos = sortedPhotoParticles();
    if (!photos.length) return null;
    const real = photos.filter((p) => p.url);
    const pool = real.length ? real : photos;
    return pool[Math.floor(Math.random() * pool.length)].group;
}

/* ---------------- 自动播放 ---------------- */

function autoStep() {
    const list = sortedPhotoParticles();
    if (!list.length) {
        setStatus('还没有照片 · 先点 SELECT FILES');
        toggleAuto(false);
        return;
    }

    if (AUTO.order === 'random') {
        let i = Math.floor(Math.random() * list.length);
        if (list.length > 1 && list[i].mesh === STATE.focusTarget) i = (i + 1) % list.length;
        AUTO.index = i;
    } else {
        AUTO.index = (AUTO.index + 1) % list.length;
    }

    STATE.focusTarget = list[AUTO.index].mesh;
    setStateMode('FOCUS');
    const label = AUTO.order === 'random' ? '随机' : '顺序';
    setStatus(`自动播放（${label}）${AUTO.index + 1}/${list.length} · 再点「停止播放」退出`);
}

export function toggleAuto(force) {
    AUTO.on = typeof force === 'boolean' ? force : !AUTO.on;
    clearInterval(AUTO.timer);
    AUTO.timer = null;

    if (AUTO.on) {
        autoStep();
        AUTO.timer = setInterval(autoStep, CONFIG.photos.autoIntervalMs);
    }

    // 自动播放期间锁住状态条，别被手势的「未检测到手」覆盖
    STATE.statusLocked = AUTO.on;

    const btn = document.getElementById('auto-btn');
    if (btn) {
        btn.textContent = AUTO.on ? '停止播放' : '自动播放';
        btn.classList.toggle('active', AUTO.on);
    }
    if (!AUTO.on) setStatus('已停止自动播放');
    return AUTO.on;
}

export function toggleOrder() {
    AUTO.order = AUTO.order === 'seq' ? 'random' : 'seq';
    const btn = document.getElementById('order-btn');
    if (btn) btn.textContent = AUTO.order === 'seq' ? '顺序播放' : '随机播放';
    if (AUTO.on) autoStep();
    else setStatus(`自动播放顺序：${AUTO.order === 'seq' ? '按文件名顺序' : '随机'}`);
    return AUTO.order;
}

/* ---------------- 音乐 UI ---------------- */

async function onMusicToggle() {
    await toggleMusic();
    updateMusicUI();
}

async function onMusicNext() {
    await nextTrack();
    updateMusicUI();
}

function updateMusicUI() {
    const s = getMusicState();
    const btn = document.getElementById('music-btn');
    if (btn) {
        btn.textContent = s.playing ? '♪ 音乐开' : '♪ 音乐关';
        btn.classList.toggle('active', s.playing);
    }
    const nameEl = document.getElementById('music-name');
    if (nameEl) nameEl.textContent = s.trackName || '';
}

/* ---------------- 状态显示 ---------------- */

export function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
}

export function setDebug(text) {
    if (debugEl) debugEl.textContent = text;
}

export function hideLoader() {
    const loader = document.getElementById('loader');
    if (!loader) return;
    loader.style.opacity = '0';
    setTimeout(() => loader.remove(), 800);
}
