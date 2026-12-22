/**
 * 场景全屏：让圣诞树交互画面占满整个屏幕。
 *
 * 和 fullscreen.js（照片播放器）是两套独立的东西：
 *  - 这个：把「圣诞树场景 + 控制面板」放大到全屏，照片功能完全不变
 *  - 那个：进入后只显示照片，隐藏整个场景
 *
 * 全屏时：
 *  - 地址栏 / 标签栏 / 任务栏全部隐藏
 *  - 鼠标静止后自动隐藏指针（动一下回来）
 *  - 控制面板依然可用，按键依然有效
 *  - 窗口尺寸变化时自动重排相机与渲染器
 *
 * 实现要点：不单纯依赖 fullscreenchange 事件。
 * 某些环境（如软件渲染）下该事件可能延迟数秒才触发，
 * 所以 requestFullscreen() 成功后立刻同步一次 UI 状态，
 * 事件只作为「外部变化（用户按 ESC / F11）」的兜底。
 */
import { resizeRenderer } from './scene.js';

let active = false;
let cursorTimer = null;
const CURSOR_HIDE_MS = 2200;

/** 全屏状态变化回调（UI 用来更新按钮文字） */
let changeCb = null;

export function onSceneFullscreenChange(fn) {
    changeCb = fn;
}

export function isSceneFullscreen() {
    return active;
}

/**
 * 切换场景全屏。
 * 必须在用户点击/按键的同一个调用栈里调用 requestFullscreen。
 *
 * 关键：判断「现在是不是全屏」要用 document.fullscreenElement，
 * 而不是内部 active 变量 —— 用户按 ESC 时浏览器会立刻退出全屏，
 * 但 fullscreenchange 事件在某些环境下会延迟数秒，
 * 那时 active 还是 true，会导致点按钮行为反转。
 */
export async function toggleSceneFullscreen(force) {
    const realNow = !!document.fullscreenElement;
    const want = typeof force === 'boolean' ? force : !realNow;

    try {
        if (want && !realNow) {
            await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
            applyState(true);
        } else if (!want && realNow) {
            await document.exitFullscreen().catch(() => {});
            applyState(false);
        } else {
            // 目标状态与真实状态一致，只同步一次 UI
            applyState(realNow);
        }
    } catch (err) {
        console.warn('[tree] 全屏请求失败', err);
        // 失败时按真实状态兜底
        applyState(!!document.fullscreenElement);
    }

    return active;
}

/** 同步内部状态 + body class + 回调 */
function applyState(isFull) {
    if (active === isFull) {
        // 状态没变也要确保 body class 正确（事件可能没触发）
        document.body.classList.toggle('scene-fullscreen', isFull);
        return;
    }

    active = isFull;
    document.body.classList.toggle('scene-fullscreen', isFull);

    if (isFull) {
        armCursorHide();
    } else {
        clearTimeout(cursorTimer);
        document.body.classList.remove('cursor-idle');
    }

    /**
     * 全屏切换后只需重排渲染尺寸，绝不动相机。
     *
     * 关键教训：之前调 onResize() 会连带重置 controls.target，
     * 导致全屏后构图突变（树变小、螺旋挤到底部），看起来像「变淡」。
     * 现在只调 resizeRenderer()，纯粹改画布尺寸。
     */
    const relayout = () => {
        try {
            resizeRenderer();
        } catch {
            /* scene 还没准备好时忽略 */
        }
    };
    setTimeout(relayout, 60);
    requestAnimationFrame(() => requestAnimationFrame(relayout));

    if (changeCb) changeCb(isFull);
}

/** 初始化：监听外部全屏变化（用户按 ESC / F11 等） */
export function initSceneFullscreen() {
    document.addEventListener('fullscreenchange', () => {
        /**
         * 这个事件既可能是我们自己触发的（applyState 已处理过），
         * 也可能是用户按 ESC / F11 触发的。用当前真实状态覆盖内部状态，
         * 保证两者一致。
         */
        const real = !!document.fullscreenElement;
        if (real !== active) applyState(real);
        else document.body.classList.toggle('scene-fullscreen', real);
    });

    // 鼠标活动 → 恢复指针并重新计时
    window.addEventListener('mousemove', () => {
        if (!active) return;
        document.body.classList.remove('cursor-idle');
        armCursorHide();
    });

    window.addEventListener(
        'touchstart',
        () => {
            if (!active) return;
            document.body.classList.remove('cursor-idle');
            armCursorHide();
        },
        { passive: true }
    );

    /**
     * ESC 兜底。
     * 真实浏览器里 ESC 会被浏览器自己处理（原生退出全屏），
     * 但某些环境（无头模式、内嵌 WebView）不会，所以这里补一手。
     * 如果浏览器已经处理了，document.fullscreenElement 已是 null，
     * 这个处理不会产生副作用。
     */
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (!active) return;
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
        }
        applyState(false);
    });
}

function armCursorHide() {
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(() => {
        if (active) document.body.classList.add('cursor-idle');
    }, CURSOR_HIDE_MS);
}
