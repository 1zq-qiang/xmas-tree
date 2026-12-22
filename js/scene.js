/**
 * Three.js 场景：渲染器、相机、灯光、Bloom 后期、轨道控制。
 *
 * 灯光设计成「有明暗层次」：顶部星光打亮树梢，正面补光让近处亮，
 * 背后冷蓝光把远景压暗 —— 避免整屏一片平。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { CONFIG, STATE } from './config.js';

export let scene;
export let camera;
export let renderer;
export let composer;
export let controls;
export let mainGroup;
export let bloomPass = null;

export const clock = new THREE.Clock();

export function initScene() {
    const container = document.getElementById('canvas-container');

    scene = new THREE.Scene();
    scene.background = new THREE.Color(CONFIG.colors.bg);
    scene.fog = new THREE.FogExp2(CONFIG.colors.fog, 0.012);

    camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 2, CONFIG.camera.z);
    applyFraming();

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    applyPixelRatio();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    mainGroup = new THREE.Group();
    scene.add(mainGroup);

    setupEnvironment();
    setupLights();
    setupControls();
    setupPostProcessing();

    window.addEventListener('resize', onResize);
    // 手机旋转屏幕时 resize 有时晚一帧，补一次
    window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
}

function setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
}

function setupLights() {
    // 树叶已经改成自发光材质，不再依赖灯光照亮；
    // 这里只保留极弱的层次光，主要给礼物盒/挂球一点点体积感。
    scene.add(new THREE.AmbientLight(0x8899cc, 0.18));

    // 树内部暖光：从树心往外透
    const innerLight = new THREE.PointLight(0xffb14d, 12, 22, 2);
    innerLight.position.set(0, 1.5, 0);
    mainGroup.add(innerLight);

    // 树顶星光（压低：它会把树尖粒子照白）
    const starLight = new THREE.PointLight(0xfff0b0, 6, 18, 2);
    starLight.position.set(0, CONFIG.particles.treeHeight / 2 + 1.5, 0);
    mainGroup.add(starLight);

    // 主光：右上前方
    const key = new THREE.SpotLight(0xffe2b0, 220, 120, 0.72, 0.55, 1.6);
    key.position.set(26, 34, 30);
    scene.add(key);

    // 冷蓝背光：把远处压暗，制造纵深
    const rim = new THREE.SpotLight(0x4a7bff, 120, 140, 0.9, 0.7, 1.4);
    rim.position.set(-28, 14, -34);
    scene.add(rim);

    // 正面极弱补光
    const fill = new THREE.DirectionalLight(0xbcd0ff, 0.15);
    fill.position.set(0, 6, 40);
    scene.add(fill);
}

function setupControls() {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = CONFIG.camera.minDistance;
    controls.maxDistance = CONFIG.camera.maxDistance;
    controls.minPolarAngle = Math.PI * 0.16;
    controls.maxPolarAngle = Math.PI * 0.62;
    // 竖屏时底部有按钮栏，把注视点抬高一点，树就不会被压在按钮下面
    controls.target.set(0, isPortraitNarrow() ? 4.5 : 2, 0);
    controls.rotateSpeed = 0.75;

    controls.addEventListener('start', () => { STATE.userControllingCamera = true; });
    controls.addEventListener('end', () => { STATE.userControllingCamera = false; });

    controls.update();
}

function isPortraitNarrow() {
    return window.innerWidth <= 820 && window.innerHeight > window.innerWidth;
}

function setupPostProcessing() {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));

    if (CONFIG.render.bloom === false) {
        bloomPass = null;
        return;
    }

    /**
     * Bloom 用半分辨率。
     *
     * UnrealBloomPass 内部有 5 级降采样 + 5 级升采样，
     * 全分辨率下是最大的 GPU 开销（实测占 40% 以上）。
     * 用半分辨率：泛光本来就是模糊的，视觉上几乎看不出差别，
     * 但填充量降到 1/4。
     */
    const w = Math.max(1, Math.floor(window.innerWidth * 0.5));
    const h = Math.max(1, Math.floor(window.innerHeight * 0.5));

    bloomPass = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        CONFIG.bloom.strength,
        CONFIG.bloom.radius,
        CONFIG.bloom.threshold
    );
    composer.addPass(bloomPass);
}

/** 低配设备可以运行时关掉 Bloom（perf.js 会调）。 */
export function setBloomEnabled(enabled) {
    if (enabled && !bloomPass) {
        bloomPass = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            CONFIG.bloom.strength,
            CONFIG.bloom.radius,
            CONFIG.bloom.threshold
        );
        composer.addPass(bloomPass);
    } else if (!enabled && bloomPass) {
        composer.removePass(bloomPass);
        bloomPass.dispose();
        bloomPass = null;
    }
    CONFIG.render.bloom = enabled;
}

/** devicePixelRatio 设上限，手机别拉满（性能杀手）。 */
export function applyPixelRatio() {
    const dpr = Math.min(window.devicePixelRatio || 1, CONFIG.render.pixelRatio || 1, CONFIG.render.maxPixelRatio);
    renderer.setPixelRatio(dpr);
    if (composer) composer.setPixelRatio(dpr);
}

/**
 * 只重排渲染尺寸，不动相机、不动 controls。
 *
 * 全屏切换时用它：画布要跟着新尺寸变，但相机取景必须保持不变。
 *
 * 关键：composer 的 renderTarget 必须和 renderer 同尺寸，
 * 否则 Bloom 采样错位 → 画面整体变暗变淡（这就是「全屏变淡」的原因）。
 */
export function resizeRenderer() {
    if (!renderer) return;

    const container = document.getElementById('canvas-container');
    let w = window.innerWidth;
    let h = window.innerHeight;
    if (container) {
        const r = container.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
            w = Math.round(r.width);
            h = Math.round(r.height);
        }
    }

    // 宽高比变了才更新相机
    const newAspect = w / h;
    if (camera && Math.abs(camera.aspect - newAspect) > 0.001) {
        camera.aspect = newAspect;
        applyFraming();
    }

    renderer.setSize(w, h);

    /**
     * composer 尺寸必须重新设，且 setPixelRatio 也要重设一次。
     * 只调 bloomPass.setSize() 不够 —— EffectComposer 内部有
     * 两个 renderTarget（read/write），它们的尺寸不会自动跟着变。
     */
    if (composer) {
        composer.setPixelRatio(renderer.getPixelRatio());
        composer.setSize(w, h);
    }
    if (bloomPass) bloomPass.setSize(w, h);
}

export function onResize() {
    if (!camera) return;

    /**
     * 尺寸来源优先级：
     *  1. canvas 容器（全屏时它才是真实可视区域）
     *  2. window.innerWidth/innerHeight
     */
    const container = document.getElementById('canvas-container');
    let w = window.innerWidth;
    let h = window.innerHeight;
    if (container) {
        const r = container.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
            w = Math.round(r.width);
            h = Math.round(r.height);
        }
    }

    camera.aspect = w / h;
    applyFraming();
    renderer.setSize(w, h);
    if (composer) composer.setSize(w, h);
    if (bloomPass) bloomPass.setSize(w, h);

    /**
     * 注视点只在「竖屏窄屏」时抬高。
     *
     * 关键修正：原来无条件执行 controls.target.set(...)，
     * 全屏切换时窗口尺寸变化也会触发它，
     * 导致注视点被重置 → 树的构图突然改变（看起来像「变淡/缩小」）。
     *
     * 现在只在竖屏时才动 target，横屏/全屏完全不动相机。
     */
    if (controls && isPortraitNarrow()) {
        controls.target.set(0, 4.5, 0);
        controls.update();
    }
}

/**
 * 取景适配：竖屏按宽度算、横屏按高度算，取更"退"的那个。
 * 只改 FOV 不动相机位置，OrbitControls 的缩放/旋转行为完全不变。
 */
function applyFraming() {
    const { fitWidth, fitHeight, minFov, maxFov, z } = CONFIG.camera;
    const aspect = camera.aspect;

    // 竖屏手机上底部有一排按钮（约占 32% 高度），取景要额外让出这部分空间，
    // 否则树根和礼物盒会被按钮压住。
    const bottomReserve = isPortraitNarrow() ? 1.42 : 1;
    const byHeight = 2 * Math.atan((fitHeight * bottomReserve) / 2 / z);
    const byWidth = 2 * Math.atan(fitWidth / 2 / (z * aspect));
    const deg = THREE.MathUtils.radToDeg(Math.max(byHeight, byWidth));
    camera.fov = THREE.MathUtils.clamp(deg, minFov, maxFov);
    camera.updateProjectionMatrix();
}
