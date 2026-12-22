/**
 * 圣诞轻音乐：优先播放 ./audio/ 下的 mp3；没有就用 WebAudio 现场合成。
 *
 * 为什么合成：mp3 需要你准备文件，而外链音频基本都失效/被拦。
 * 合成版是纯音乐（正弦/三角波 + 柔和包络 + 混响），三首轮播，不刺耳。
 *
 * 浏览器禁止自动播放：必须由用户点「开始」按钮触发（unlock）。
 */
import { CONFIG } from './config.js';

const NOTE = {
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0,
    A3: 220.0, B3: 246.94, G3: 196.0, F3: 174.61, E3: 164.81, D3: 146.83, C3: 130.81,
};

/**
 * 三首曲子（简化的主旋律 + 低音，纯音乐）。
 * 每个音符：[音名, 拍数]
 */
const TRACKS = {
    jingle: {
        name: 'Jingle Bells',
        bpm: 132,
        melody: [
            ['E4', 1], ['E4', 1], ['E4', 2],
            ['E4', 1], ['E4', 1], ['E4', 2],
            ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', 0.5], ['E4', 4],
            ['F4', 1], ['F4', 1], ['F4', 1.5], ['F4', 0.5],
            ['F4', 1], ['E4', 1], ['E4', 1], ['E4', 0.5], ['E4', 0.5],
            ['E4', 1], ['D4', 1], ['D4', 1], ['E4', 1], ['D4', 2], ['G4', 2],
        ],
        bass: ['C3', 'C3', 'C3', 'C3', 'G3', 'G3', 'G3', 'C3'],
    },
    silent: {
        name: 'Silent Night',
        bpm: 76,
        melody: [
            ['G4', 1.5], ['A4', 0.5], ['G4', 1], ['E4', 3],
            ['G4', 1.5], ['A4', 0.5], ['G4', 1], ['E4', 3],
            ['D5', 2], ['D5', 1], ['B4', 3],
            ['C5', 2], ['C5', 1], ['G4', 3],
            ['A4', 2], ['A4', 1], ['C5', 1.5], ['B4', 0.5], ['A4', 1],
            ['G4', 2], ['A4', 1], ['G4', 1.5], ['E4', 0.5], ['D4', 2],
        ],
        bass: ['C3', 'C3', 'G3', 'C3', 'F3', 'C3', 'G3', 'C3'],
    },
    wewish: {
        name: 'We Wish You a Merry Christmas',
        bpm: 120,
        melody: [
            ['C5', 1], ['F5', 1], ['F5', 0.5], ['G5', 0.5], ['F5', 0.5], ['E5', 0.5], ['D5', 1], ['C5', 1],
            ['C5', 1], ['F5', 1], ['F5', 0.5], ['G5', 0.5], ['F5', 0.5], ['E5', 0.5], ['D5', 1], ['C5', 1],
            ['C5', 1], ['F5', 1], ['F5', 0.5], ['G5', 0.5], ['F5', 0.5], ['E5', 0.5], ['D5', 1], ['C5', 1],
            ['G4', 1], ['A4', 1], ['B4', 1], ['C5', 2],
        ],
        bass: ['F3', 'C3', 'F3', 'C3', 'F3', 'C3', 'C3', 'F3'],
    },
};

const TRACK_ORDER = ['jingle', 'silent', 'wewish'];

/* ---------------- 状态 ---------------- */

let ctx = null;
let masterGain = null;
let convolver = null;
let audioEl = null;
let started = false;
let trackIndex = 0;
let playing = false;
let scheduledNodes = [];
let stopAt = 0;
let loopTimer = null;
let usingFile = false;
let currentVolume = CONFIG.music.volume;

/* ---------------- 对外 API ---------------- */

export function getMusicState() {
    return {
        playing,
        trackIndex,
        trackName: TRACKS[TRACK_ORDER[trackIndex]]?.name ?? '',
        volume: currentVolume,
        usingFile,
    };
}

/**
 * 用户点了「开始」之后调用：解锁音频上下文并开始播放。
 * 必须在用户手势（click/touch）里同步调用，否则 iOS/Chrome 会拒绝。
 */
export async function startMusic() {
    if (started && playing) return getMusicState();
    started = true;
    playing = true; // 先置位：playSynth 会检查它

    // 先试试 mp3（有就用，音质更好）
    const fileOk = await tryFileTrack(trackIndex);
    if (fileOk) return getMusicState();

    ensureContext();
    if (!ctx) return getMusicState();
    if (ctx.state === 'suspended') await ctx.resume();
    playSynth(trackIndex);
    return getMusicState();
}

export function toggleMusic() {
    if (!started) return startMusic();
    if (playing) return pauseMusic();
    return resumeMusic();
}

export function pauseMusic() {
    playing = false;
    if (audioEl) audioEl.pause();
    if (ctx) ctx.suspend();
    clearLoopTimer();
    return getMusicState();
}

export async function resumeMusic() {
    if (audioEl && usingFile) {
        playing = true;
        try {
            await audioEl.play();
        } catch {
            playing = false;
        }
        return getMusicState();
    }
    ensureContext();
    if (!ctx) return getMusicState();
    if (ctx.state === 'suspended') await ctx.resume();
    // 必须在 playSynth 之前置位：playSynth 开头会检查 playing
    playing = true;
    playSynth(trackIndex);
    return getMusicState();
}

export async function nextTrack() {
    trackIndex = (trackIndex + 1) % TRACK_ORDER.length;
    if (!started) return getMusicState();
    if (audioEl) {
        audioEl.pause();
        audioEl = null;
    }
    usingFile = false;
    stopSynth();
    // 先置位再 playSynth：playSynth 开头会检查 playing，否则切歌后静音
    playing = true;
    const fileOk = await tryFileTrack(trackIndex);
    if (!fileOk) {
        ensureContext();
        if (ctx && ctx.state === 'suspended') await ctx.resume();
        playSynth(trackIndex);
    }
    return getMusicState();
}

export function setVolume(v) {
    currentVolume = Math.min(1, Math.max(0, v));
    CONFIG.music.volume = currentVolume;
    if (masterGain) masterGain.gain.value = currentVolume;
    if (audioEl) audioEl.volume = currentVolume;
    return currentVolume;
}

/* ---------------- mp3 优先 ---------------- */

async function tryFileTrack(index) {
    const track = TRACKS[TRACK_ORDER[index]];
    const url = `${CONFIG.music.folder}${CONFIG.music.tracks.find((t) => t.id === TRACK_ORDER[index])?.file ?? ''}`;
    if (!track) return false;

    try {
        // 先 HEAD 一下，避免 404 时播放器报错刷控制台
        const res = await fetch(url, { method: 'HEAD' });
        if (!res.ok) return false;
    } catch {
        return false;
    }

    audioEl = new Audio(url);
    audioEl.loop = false;
    audioEl.volume = currentVolume;
    audioEl.addEventListener('ended', () => {
        // 一曲结束自动切下一首，循环播放
        nextTrack();
    });
    try {
        await audioEl.play();
    } catch {
        return false;
    }
    usingFile = true;
    playing = true;
    return true;
}

/* ---------------- WebAudio 合成 ---------------- */

function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();

    masterGain = ctx.createGain();
    masterGain.gain.value = currentVolume;

    // 简易混响：合成一段短脉冲响应，让声音不干
    convolver = ctx.createConvolver();
    convolver.buffer = makeImpulse(ctx, 1.6, 2.2);

    const dry = ctx.createGain();
    dry.gain.value = 0.82;
    const wet = ctx.createGain();
    wet.gain.value = 0.28;

    masterGain.connect(dry);
    dry.connect(ctx.destination);
    masterGain.connect(convolver);
    convolver.connect(wet);
    wet.connect(ctx.destination);

    return ctx;
}

function makeImpulse(context, seconds, decay) {
    const rate = context.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = context.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
        }
    }
    return buf;
}

function clearLoopTimer() {
    if (loopTimer) {
        clearTimeout(loopTimer);
        loopTimer = null;
    }
}

function stopSynth() {
    clearLoopTimer();
    const now = ctx ? ctx.currentTime : 0;
    for (const node of scheduledNodes) {
        try {
            node.stop(now);
        } catch {
            /* 已经停了 */
        }
    }
    scheduledNodes = [];
}

/** 排一首曲子的音符，排完等到播完再切下一首。 */
function playSynth(index) {
    ensureContext();
    if (!ctx || !playing) return;
    stopSynth();

    const key = TRACK_ORDER[index];
    const track = TRACKS[key];
    const beat = 60 / track.bpm;
    const start = ctx.currentTime + 0.12;

    let t = start;
    for (const [note, beats] of track.melody) {
        scheduleNote(NOTE[note], t, beats * beat * 0.92, 0.16);
        t += beats * beat;
    }

    // 低音铺底：每 2 拍一个
    let bt = start;
    const bar = beat * 2;
    for (let i = 0; bt < t; i++, bt += bar) {
        const bassNote = track.bass[i % track.bass.length];
        scheduleNote(NOTE[bassNote], bt, bar * 0.85, 0.09, 'triangle');
    }

    const totalMs = (t - start) * 1000;
    stopAt = t;

    // 播完自动下一首（循环）
    loopTimer = setTimeout(() => {
        if (!playing) return;
        nextTrack();
    }, totalMs + 600);
}

function scheduleNote(freq, when, dur, gainValue, type = 'sine') {
    if (!freq || !ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.value = freq;

    // 柔和包络：快起慢收，像八音盒
    const peak = Math.max(0.0001, gainValue);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(when);
    osc.stop(when + dur + 0.05);
    scheduledNodes.push(osc);

    // 播完清理，避免数组无限增长
    osc.onended = () => {
        const i = scheduledNodes.indexOf(osc);
        if (i >= 0) scheduledNodes.splice(i, 1);
        try {
            gain.disconnect();
        } catch {
            /* 忽略 */
        }
    };
}

/** 页面隐藏时暂停，回来继续（省电、防发烫）。 */
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (playing) pauseMusic();
    }
});
