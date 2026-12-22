/**
 * 标题自定义：用户可以改英文/中文标题、字号、字距、颜色、位置。
 *
 * 设计要点：
 *  - 直接改 DOM（`.page-title` 的 textContent + style），实时生效，不用刷新
 *  - 所有设置存 localStorage，下次打开保留
 *  - 自动避让：标题底部留出足够空间给五角星，且星星在 3D 场景里始终在最上层
 *  - 中英文都支持：中文走系统字体，英文走本地 Cinzel
 */
const STORE_KEY = 'grand-luxury-tree:title';

const DEFAULTS = {
    text: 'Merry Christmas',
    size: 0,          // 0 = 用 CSS 的响应式 clamp
    letterSpacing: 0, // 0 = 用默认
    color: '',        // 空 = 用渐变
    offsetY: 0,       // 相对默认位置的偏移（px）
};

let el = null;
let current = { ...DEFAULTS };
let onChangeCb = null;

/** 判断是否包含中文（决定用哪套字体） */
function hasCJK(s) {
    return /[\u4e00-\u9fff\u3040-\u30ff]/.test(s);
}

export function initTitle() {
    el = document.querySelector('.page-title');
    if (!el) return;

    // 恢复上次设置
    try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) current = { ...DEFAULTS, ...JSON.parse(raw) };
    } catch {
        /* 忽略 */
    }

    apply();
}

export function getTitleConfig() {
    return { ...current };
}

/**
 * 更新标题。
 * @param {Partial<typeof DEFAULTS>} patch
 */
export function setTitle(patch = {}) {
    current = { ...current, ...patch };
    apply();
    persist();
    if (onChangeCb) onChangeCb(current);
    return { ...current };
}

export function resetTitle() {
    current = { ...DEFAULTS };
    apply();
    persist();
    if (onChangeCb) onChangeCb(current);
    return { ...current };
}

export function onTitleChange(fn) {
    onChangeCb = fn;
}

function apply() {
    if (!el) return;

    const text = (current.text || DEFAULTS.text).trim() || DEFAULTS.text;
    el.textContent = text;

    // 字体：含中文用系统字体（Cinzel 没有中文字形）
    if (hasCJK(text)) {
        el.style.fontFamily =
            "'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif";
        el.style.fontWeight = '600';
    } else {
        el.style.fontFamily = "'Cinzel', serif";
        el.style.fontWeight = '400';
    }

    // 字号
    if (current.size > 0) {
        el.style.fontSize = current.size + 'px';
    } else {
        el.style.fontSize = '';
    }

    // 字距
    if (current.letterSpacing > 0) {
        el.style.letterSpacing = current.letterSpacing + 'px';
    } else {
        el.style.letterSpacing = '';
    }

    // 颜色：空则用原来的金色渐变（必须清掉内联样式，否则 CSS 的渐变被覆盖）
    if (current.color) {
        el.style.background = 'none';
        el.style.webkitBackgroundClip = 'initial';
        el.style.backgroundClip = 'initial';
        el.style.webkitTextFillColor = current.color;
        el.style.color = current.color;
    } else {
        el.style.removeProperty('background');
        el.style.removeProperty('-webkit-background-clip');
        el.style.removeProperty('background-clip');
        el.style.removeProperty('-webkit-text-fill-color');
        el.style.removeProperty('color');
    }

    // 位置偏移
    el.style.transform = current.offsetY ? `translateY(${current.offsetY}px)` : '';

    // 长标题自动缩小，避免换行或超出屏幕
    const len = text.length;
    if (!current.size && len > 16) {
        const shrink = Math.max(0.45, 16 / len);
        el.style.transform += ` scale(${shrink.toFixed(2)})`;
        el.style.transformOrigin = 'top center';
    }
}

function persist() {
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(current));
    } catch {
        /* 隐身模式忽略 */
    }
}

/** 供 UI 生成控件用的字段定义 */
export const TITLE_FIELDS = [
    { key: 'text', label: '标题文字', type: 'text', placeholder: 'Merry Christmas / 我的圣诞树' },
    { key: 'size', label: '字号 (px，0=自动)', type: 'range', min: 0, max: 96, step: 2 },
    { key: 'letterSpacing', label: '字距 (px)', type: 'range', min: 0, max: 24, step: 1 },
    { key: 'color', label: '颜色', type: 'color' },
    { key: 'offsetY', label: '上下位置 (px)', type: 'range', min: -80, max: 120, step: 2 },
];
