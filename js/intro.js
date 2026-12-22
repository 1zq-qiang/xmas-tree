/**
 * 首次进入的自动形态演示：树 → 满天星 → 爱心 → 花环 → 星光云 → 树。
 * 只播放一轮；用户主动点形态/模式按钮时立即交还控制。
 */
import { STATE, setStateMode } from './config.js';

const STEPS = [
    { shape: 0, seconds: 1.6, name: '圣诞树', icon: '🎄' },
    { shape: 4, seconds: 3.8, name: '散开铺满 · 满天星', icon: '🌌' },
    { shape: 3, seconds: 4.0, name: '爱心', icon: '💖' },
    { shape: 2, seconds: 4.0, name: '圣诞花环', icon: '❋' },
    { shape: 1, seconds: 4.0, name: '星光云', icon: '✨' },
    { shape: 0, seconds: 2.0, name: '聚成圣诞树', icon: '🎄' },
];

let active = false;
let elapsed = 0;
let stepIndex = -1;

function applyStep(step) {
    STATE.shape = step.shape;
    STATE.focusTarget = null;
    setStateMode(step.shape === 0 ? 'TREE' : 'SCATTER');

    document.querySelectorAll('#shape-dock button[data-shape]').forEach((btn) => {
        btn.classList.toggle('selected', Number(btn.dataset.shape) === step.shape);
    });
    const badge = document.getElementById('hand-badge');
    if (badge) {
        badge.textContent = `${step.icon} 自动演示 · ${step.name}`;
        badge.className = 'active';
    }
    const status = document.getElementById('status-info');
    if (status) status.textContent = `进场变形秀 ${stepIndex + 1}/${STEPS.length} · ${step.name}`;
}

export function startIntro() {
    active = true;
    elapsed = 0;
    stepIndex = -1;
}

export function stopIntro() {
    active = false;
}

export function isIntroActive() {
    return active;
}

export function updateIntro(dt) {
    if (!active) return;
    elapsed += dt;

    if (stepIndex < 0 || elapsed >= STEPS[stepIndex].seconds) {
        elapsed = 0;
        stepIndex++;
        if (stepIndex >= STEPS.length) {
            active = false;
            const badge = document.getElementById('hand-badge');
            if (badge) {
                badge.textContent = '✨ 演示完成 · 手势已开启';
                badge.className = 'active';
            }
            const status = document.getElementById('status-info');
            if (status) status.textContent = '自动变形秀结束 · 现在可以用手势控制啦';
            return;
        }
        applyStep(STEPS[stepIndex]);
    }
}
