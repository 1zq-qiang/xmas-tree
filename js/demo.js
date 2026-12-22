/**
 * 演示模式（?demo=1）：自动循环 聚成树 → 散开铺满 → 看照片。
 * 投屏、录屏当背景用；会自动隐藏 UI。
 */
import { STATE, setStateMode } from './config.js';

const SEQUENCE = [
    { mode: 'TREE', hold: 8 },
    { mode: 'SCATTER', hold: 8 },
    { mode: 'FOCUS', hold: 6 },
];

let active = false;
let step = 0;
let elapsed = 0;

export function isDemoMode() {
    return active;
}

export function initDemo(pickFocusTarget) {
    active = new URLSearchParams(location.search).get('demo') === '1';
    if (!active) return false;

    document.body.classList.add('ui-hidden-all');
    setStateMode(SEQUENCE[0].mode);
    onEnter(SEQUENCE[0].mode, pickFocusTarget);

    console.info('[tree] 演示模式：自动循环形态，UI 已隐藏。去掉 ?demo=1 恢复。');
    return true;
}

export function updateDemo(dt, pickFocusTarget) {
    if (!active) return;

    elapsed += dt;
    if (elapsed < SEQUENCE[step].hold) return;

    elapsed = 0;
    step = (step + 1) % SEQUENCE.length;
    setStateMode(SEQUENCE[step].mode);
    onEnter(STATE.mode, pickFocusTarget);
}

function onEnter(mode, pickFocusTarget) {
    STATE.focusTarget = mode === 'FOCUS' ? pickFocusTarget() : null;
}
