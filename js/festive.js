/**
 * 节日氛围：飘雪 + 圣诞老人雪橇（含驯鹿与金色尾迹）。
 *
 *  - 飘雪：GPU 粒子（顶点着色器里算下落 / 左右摆动 / 环绕），CPU 零开销
 *  - 圣诞老人：纯几何体拼的雪橇 + 老人 + 两只驯鹿，每隔约 26 秒从夜空横穿一次
 *  - 尾迹：一小组金色光点，跟在雪橇后面慢慢淡出
 *
 * 挂在 scene 上（不跟 mainGroup 旋转），照片放大（FOCUS）时隐藏。
 */
import * as THREE from 'three';

const SNOW_COUNT = 950;
const SNOW_HEIGHT = 36;
const TRAIL_COUNT = 120;

const SANTA_CYCLE = 25;   // 秒：每隔多久飞一次
const SANTA_FLY = 14;     // 秒：一次横穿用多久

let snowMat = null;
let santaGroup = null;
let deer = [];
let santaGlow = null;
let trailPoints = null;
let trailMat = null;
const trailPos = new Float32Array(TRAIL_COUNT * 3);
const trailLife = new Float32Array(TRAIL_COUNT);
let trailHead = 0;
let trailAcc = 0;
let santaVisible = false;
let festiveShow = false;
let santaDropHandler = null;
let lastDropPhase = -1;
let lastFlightKey = -1;

/** 灯光秀期间圣诞老人持续飞行、雪下得更欢快。 */
export function setFestiveShow(active) {
    festiveShow = Boolean(active);
}

/** 雪橇经过三个空投点时，把当前世界坐标交给礼物系统。 */
export function setSantaDropHandler(handler) {
    santaDropHandler = typeof handler === 'function' ? handler : null;
}

/* ============================================================
 * 飘雪
 * ============================================================ */

const snowVertex = /* glsl */ `
    attribute float aSize;
    attribute float aPhase;
    attribute float aSpeed;

    uniform float uTime;
    uniform float uPixelRatio;
    uniform float uHeight;
    uniform float uOpacity;

    varying float vAlpha;

    void main() {
        vec3 p = position;
        // 从上往下落，落到底再从顶上回来
        p.y = mod(p.y - uTime * aSpeed, uHeight) - 3.0;
        // 左右、前后轻微飘摆
        p.x += sin(uTime * 0.5 + aPhase) * 1.4;
        p.z += cos(uTime * 0.43 + aPhase * 1.7) * 0.9;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        float tw = 0.72 + 0.28 * sin(uTime * 2.0 + aPhase * 3.0);
        vAlpha = uOpacity * tw;

        gl_PointSize = aSize * uPixelRatio * (300.0 / max(1.0, -mv.z));
        gl_PointSize = clamp(gl_PointSize, 0.8, 11.0);
    }
`;

const snowFragment = /* glsl */ `
    varying float vAlpha;

    void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.15, d) * vAlpha * 0.82;
        gl_FragColor = vec4(1.0, 0.97, 0.92, a);
    }
`;

function buildSnow(parent) {
    const positions = new Float32Array(SNOW_COUNT * 3);
    const sizes = new Float32Array(SNOW_COUNT);
    const phases = new Float32Array(SNOW_COUNT);
    const speeds = new Float32Array(SNOW_COUNT);

    for (let i = 0; i < SNOW_COUNT; i++) {
        const i3 = i * 3;
        positions[i3] = (Math.random() - 0.5) * 56;
        positions[i3 + 1] = Math.random() * SNOW_HEIGHT;
        positions[i3 + 2] = -16 + Math.random() * 44;
        sizes[i] = 0.22 + Math.random() * 0.5;
        phases[i] = Math.random() * Math.PI * 2;
        speeds[i] = 0.9 + Math.random() * 1.5;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 15, 0), 80);

    snowMat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: 1 },
            uHeight: { value: SNOW_HEIGHT },
            uOpacity: { value: 1 },
        },
        vertexShader: snowVertex,
        fragmentShader: snowFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
    });

    const points = new THREE.Points(geo, snowMat);
    points.frustumCulled = false;
    points.renderOrder = 5;
    points.name = 'snow';
    parent.add(points);
}

/* ============================================================
 * 圣诞老人
 * ============================================================ */

function stdMat(color, emissive, intensity = 0.75, extra = {}) {
    return new THREE.MeshStandardMaterial({
        color,
        emissive: emissive ?? color,
        emissiveIntensity: intensity,
        roughness: 0.55,
        metalness: 0.15,
        ...extra,
    });
}

function addBox(parent, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
}

function addBall(parent, r, mat, x, y, z, sx = 1, sy = 1, sz = 1) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    parent.add(m);
    return m;
}

function buildDeer(lead) {
    const g = new THREE.Group();
    const brown = stdMat(0x8a5a2b, 0x5a3512, 0.7);
    const dark = stdMat(0x5d3a1a, 0x3a2210, 0.6);
    const cream = stdMat(0xe8d3b0, 0xb08a55, 0.5);

    // 身体
    addBox(g, 1.15, 0.52, 0.46, brown, 0, 0.55, 0);
    // 脖子（向前上方伸）
    addBox(g, 0.5, 0.24, 0.24, brown, 0.52, 0.82, 0, 0, 0, 0.55);
    // 头
    addBox(g, 0.44, 0.28, 0.26, brown, 0.85, 0.98, 0);
    // 鼻口
    addBox(g, 0.2, 0.16, 0.2, cream, 1.07, 0.92, 0);
    // 耳朵
    addBox(g, 0.1, 0.16, 0.06, dark, 0.78, 1.18, 0.14, 0, 0, 0.4);
    addBox(g, 0.1, 0.16, 0.06, dark, 0.78, 1.18, -0.14, 0, 0, 0.4);
    // 鹿角（每只两叉）
    const antler = stdMat(0x6b4a23, 0x3d2810, 0.5);
    addBox(g, 0.06, 0.5, 0.06, antler, 0.72, 1.36, 0.12, 0.25, 0, 0.22);
    addBox(g, 0.06, 0.34, 0.06, antler, 0.86, 1.5, 0.16, 0.25, 0, -0.55);
    addBox(g, 0.06, 0.5, 0.06, antler, 0.72, 1.36, -0.12, -0.25, 0, 0.22);
    addBox(g, 0.06, 0.34, 0.06, antler, 0.86, 1.5, -0.16, -0.25, 0, -0.55);
    // 四条腿
    const legs = [[0.38, 0.2], [0.38, -0.2], [-0.38, 0.2], [-0.38, -0.2]];
    for (const [lx, lz] of legs) {
        addBox(g, 0.1, 0.56, 0.1, dark, lx, 0.1, lz, 0, 0, lx > 0 ? -0.12 : 0.12);
    }
    // 小尾巴
    addBall(g, 0.11, cream, -0.6, 0.72, 0);
    // 领头鹿的红鼻子
    if (lead) {
        const nose = addBall(g, 0.095, stdMat(0xff2a1a, 0xff1600, 3.2), 1.2, 0.94, 0);
        nose.name = 'nose';
    }
    return g;
}

function buildSanta(parent) {
    santaGroup = new THREE.Group();
    santaGroup.name = 'santa';

    const red = stdMat(0xd42323, 0xd01414, 0.85);
    const white = stdMat(0xf6f2ea, 0xb9b2a3, 0.45);
    const gold = stdMat(0xe9b949, 0xc98f1a, 0.9, { metalness: 0.6, roughness: 0.3 });
    const skin = stdMat(0xffd2a6, 0xd98a55, 0.5);
    const sackMat = stdMat(0x7a5230, 0x4a2f17, 0.6);

    // ---------- 雪橇 ----------
    addBox(santaGroup, 2.5, 0.75, 1.05, red, -0.1, 0.62, 0);              // 车厢
    addBox(santaGroup, 0.14, 0.85, 1.05, red, -1.32, 1.0, 0);             // 靠背
    addBox(santaGroup, 0.55, 0.2, 1.05, red, 1.25, 0.32, 0, 0, 0, -0.35); // 车头翘起
    addBox(santaGroup, 2.9, 0.1, 0.12, gold, 0, -0.02, 0.5);              // 滑轨
    addBox(santaGroup, 2.9, 0.1, 0.12, gold, 0, -0.02, -0.5);
    addBox(santaGroup, 0.16, 0.2, 0.12, gold, 1.42, 0.2, 0.5, 0, 0, -0.6);
    addBox(santaGroup, 0.16, 0.2, 0.12, gold, 1.42, 0.2, -0.5, 0, 0, -0.6);
    addBox(santaGroup, 0.12, 0.28, 0.12, gold, 0.7, 0.2, 0.5);            // 支架
    addBox(santaGroup, 0.12, 0.28, 0.12, gold, 0.7, 0.2, -0.5);
    addBox(santaGroup, 0.12, 0.28, 0.12, gold, -0.8, 0.2, 0.5);
    addBox(santaGroup, 0.12, 0.28, 0.12, gold, -0.8, 0.2, -0.5);

    // 礼物袋
    addBall(santaGroup, 0.62, sackMat, -0.85, 1.32, 0, 1, 1.05, 0.95);

    // ---------- 圣诞老人（三分之四侧身，让脸朝向镜头） ----------
    const person = new THREE.Group();
    person.position.set(-0.08, 0.02, 0.08);
    person.rotation.y = -0.42;
    santaGroup.add(person);

    const black = stdMat(0x17151a, 0x08070a, 0.25);
    const cheek = stdMat(0xf48f86, 0xd85f55, 0.55);
    const beardWhite = stdMat(0xfffcf4, 0xd8d0bd, 0.65);
    const eyeWhite = stdMat(0xffffff, 0xffffff, 0.8);

    // 圆润身体、腰带和金色带扣
    addBall(person, 0.54, red, 0, 1.25, 0, 1, 1.08, 0.95);
    addBox(person, 0.58, 0.15, 1.0, black, 0, 1.18, 0);
    addBox(person, 0.1, 0.23, 0.28, gold, 0.5, 1.18, 0);

    // 两只手臂：一只扶着雪橇，一只向外打招呼
    addBall(person, 0.2, red, 0.02, 1.45, 0.48, 0.85, 1.35, 0.85);
    addBall(person, 0.16, beardWhite, 0.08, 1.13, 0.51);
    addBall(person, 0.14, red, 0.12, 0.98, 0.52);
    addBall(person, 0.19, red, 0.03, 1.62, -0.43, 0.85, 1.35, 0.85);
    addBall(person, 0.15, beardWhite, 0.1, 1.9, -0.46);
    addBall(person, 0.14, red, 0.15, 2.05, -0.47);

    // 头部与耳朵
    addBall(person, 0.34, skin, 0.04, 2.02, 0, 0.96, 1.04, 0.96);
    addBall(person, 0.09, skin, 0.02, 2.02, 0.32);
    addBall(person, 0.09, skin, 0.02, 2.02, -0.32);

    // 蓬松白胡子：三层圆球，中间露出笑脸
    addBall(person, 0.24, beardWhite, 0.19, 1.82, 0, 0.9, 1.25, 1.15);
    addBall(person, 0.17, beardWhite, 0.25, 1.67, 0.13, 0.9, 1.15, 1);
    addBall(person, 0.17, beardWhite, 0.25, 1.67, -0.13, 0.9, 1.15, 1);
    addBall(person, 0.13, beardWhite, 0.3, 1.52, 0, 0.8, 1.25, 0.9);
    addBall(person, 0.075, stdMat(0x8e332c, 0x5b1815, 0.35), 0.325, 1.86, 0, 0.35, 0.55, 1);

    // 两撇小胡子、圆鼻子和粉红脸颊
    addBall(person, 0.12, beardWhite, 0.32, 1.96, 0.1, 0.7, 0.55, 1.15);
    addBall(person, 0.12, beardWhite, 0.32, 1.96, -0.1, 0.7, 0.55, 1.15);
    addBall(person, 0.105, skin, 0.39, 2.02, 0, 1.05, 0.9, 0.95);
    addBall(person, 0.075, cheek, 0.29, 1.98, 0.22, 0.45, 0.75, 1);
    addBall(person, 0.075, cheek, 0.29, 1.98, -0.22, 0.45, 0.75, 1);

    // 眼睛、白色高光和眉毛，保证小尺寸下也有表情
    for (const z of [-0.135, 0.135]) {
        addBall(person, 0.065, eyeWhite, 0.315, 2.14, z, 0.5, 1, 1);
        addBall(person, 0.042, black, 0.35, 2.14, z, 0.5, 1, 1);
        addBall(person, 0.013, eyeWhite, 0.372, 2.158, z + 0.012);
        addBox(person, 0.045, 0.035, 0.14, beardWhite, 0.31, 2.245, z, 0, 0, z > 0 ? -0.12 : 0.12);
    }

    // 帽子：白绒帽檐、弯曲红帽尖和绒球
    addBall(person, 0.35, beardWhite, 0.02, 2.31, 0, 1.02, 0.42, 1.02);
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.65, 20), red);
    hat.position.set(-0.02, 2.61, 0);
    hat.rotation.z = -0.28;
    person.add(hat);
    addBall(person, 0.16, red, -0.18, 2.87, 0, 1.25, 0.7, 1);
    addBall(person, 0.13, beardWhite, -0.31, 2.89, 0);

    // 礼物袋补一个扎口和绳结
    addBall(santaGroup, 0.24, sackMat, -0.9, 1.88, 0, 0.75, 0.7, 0.75);
    addBox(santaGroup, 0.38, 0.07, 0.07, gold, -0.9, 1.83, 0.18, 0, 0, 0.2);

    // 缰绳：从雪橇头拉向驯鹿（细金线）
    const reinMat = stdMat(0xe9b949, 0xc98f1a, 1.1);
    addBox(santaGroup, 3.2, 0.035, 0.035, reinMat, 2.1, 1.0, 0.28, 0, 0, -0.08);
    addBox(santaGroup, 3.2, 0.035, 0.035, reinMat, 2.1, 1.0, -0.28, 0, 0, -0.08);

    // ---------- 两只驯鹿 ----------
    const d1 = buildDeer(true);
    d1.position.set(3.4, 0.38, 0);
    santaGroup.add(d1);
    const d2 = buildDeer(false);
    d2.position.set(5.5, 0.38, 0.15);
    santaGroup.add(d2);
    deer = [d1, d2];

    // 雪橇车灯暖晕（一枚加色光点）
    const glowMat = new THREE.PointsMaterial({
        color: 0xffc766, size: 2.4, sizeAttenuation: true,
        transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([1.45, 0.55, 0]), 3));
    santaGlow = new THREE.Points(glowGeo, glowMat);
    santaGroup.add(santaGlow);

    santaGroup.scale.setScalar(1.75);
    santaGroup.visible = false;
    parent.add(santaGroup);

    // ---------- 金色尾迹 ----------
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
    trailGeo.setAttribute('aLife', new THREE.BufferAttribute(trailLife, 1));
    trailGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, -17), 60);
    trailMat = new THREE.ShaderMaterial({
        uniforms: { uPixelRatio: { value: 1 }, uColor: { value: new THREE.Color(0xffd98a) } },
        vertexShader: /* glsl */ `
            attribute float aLife;
            uniform float uPixelRatio;
            varying float vLife;
            void main() {
                vLife = aLife;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = (1.0 + aLife * 9.0) * uPixelRatio * (70.0 / max(1.0, -mv.z));
                gl_PointSize = clamp(gl_PointSize, 0.0, 16.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            varying float vLife;
            void main() {
                vec2 uv = gl_PointCoord - vec2(0.5);
                float d = length(uv);
                if (d > 0.5 || vLife <= 0.0) discard;
                float a = smoothstep(0.5, 0.05, d) * vLife;
                gl_FragColor = vec4(uColor, a);
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    trailPoints = new THREE.Points(trailGeo, trailMat);
    trailPoints.frustumCulled = false;
    trailPoints.visible = false;
    parent.add(trailPoints);
}

/* ============================================================
 * 对外接口
 * ============================================================ */

export function initFestive(parent) {
    buildSnow(parent);
    buildSanta(parent);
}

/**
 * @param {number} time  经过的秒数
 * @param {number} dt    帧间隔
 * @param {number} pixelRatio
 * @param {boolean} hidden FOCUS 看照片时隐藏
 */
export function updateFestive(time, dt, pixelRatio, hidden) {
    // ---------- 飘雪 ----------
    if (snowMat) {
        snowMat.uniforms.uTime.value = time * (festiveShow ? 1.55 : 1);
        snowMat.uniforms.uPixelRatio.value = pixelRatio;
        const target = hidden ? 0 : 1;
        const cur = snowMat.uniforms.uOpacity.value;
        snowMat.uniforms.uOpacity.value = cur + (target - cur) * Math.min(1, dt * 6);
    }

    if (!santaGroup) return;

    // ---------- 圣诞老人 ----------
    // 地址栏加 ?santa=1 可让圣诞老人停在画面中，方便拍照/检查效果
    const hold = typeof location !== 'undefined' && /[?&]santa=1/.test(location.search);
    const cycle = hold ? SANTA_FLY * 0.5 : time % (festiveShow ? SANTA_FLY : SANTA_CYCLE);
    const flying = !hidden && (festiveShow || cycle < SANTA_FLY);

    if (flying) {
        const k = hold ? 0.5 : cycle / SANTA_FLY;
        const x = hold ? 11 : -38 + k * 76;
        const y = 17.2 + Math.sin(time * 1.8) * 0.4 + Math.sin(k * Math.PI) * 1.2;
        const z = -10;
        santaGroup.visible = true;
        santaGroup.position.set(x, y, z);
        santaGroup.rotation.z = Math.sin(time * 2.4) * 0.05;
        santaGroup.rotation.x = Math.sin(time * 1.3) * 0.04;
        // 雪橇跟着上下起伏，驯鹿各自再跳一点
        santaGroup.position.y += Math.sin(time * 5.5) * 0.12;
        for (let i = 0; i < deer.length; i++) {
            deer[i].position.y = 0.38 + Math.sin(time * 7.5 + i * 1.7) * 0.1;
        }
        if (santaGlow) {
            santaGlow.material.opacity = 0.65 + Math.sin(time * 6) * 0.25;
        }
        santaVisible = true;

        // 每次飞行空投三次；同一次飞行不会重复掉落
        if (!hold && santaDropHandler) {
            const flightKey = Math.floor(time / (festiveShow ? SANTA_FLY : SANTA_CYCLE));
            if (flightKey !== lastFlightKey) {
                lastFlightKey = flightKey;
                lastDropPhase = -1;
            }
            const phase = k >= 0.66 ? 2 : k >= 0.47 ? 1 : k >= 0.28 ? 0 : -1;
            while (lastDropPhase < phase) {
                lastDropPhase++;
                santaDropHandler(santaGroup.position.clone());
            }
        }
    } else {
        santaGroup.visible = false;
        santaVisible = false;
    }

    // ---------- 金色尾迹 ----------
    if (!trailPoints) return;

    // 衰减
    for (let i = 0; i < TRAIL_COUNT; i++) {
        if (trailLife[i] > 0) trailLife[i] = Math.max(0, trailLife[i] - dt * 0.85);
    }

    // 飞行中不断在雪橇尾部撒新光点
    if (flying) {
        trailAcc += dt;
        while (trailAcc > 0.035) {
            trailAcc -= 0.035;
            const i = trailHead;
            trailHead = (trailHead + 1) % TRAIL_COUNT;
            const px = santaGroup.position.x - 1.9 + (Math.random() - 0.5) * 0.7;
            const py = santaGroup.position.y + 0.7 + (Math.random() - 0.5) * 0.6;
            const pz = santaGroup.position.z + (Math.random() - 0.5) * 0.6;
            trailPos[i * 3] = px;
            trailPos[i * 3 + 1] = py;
            trailPos[i * 3 + 2] = pz;
            trailLife[i] = 1;
        }
    }

    const geo = trailPoints.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aLife.needsUpdate = true;
    trailMat.uniforms.uPixelRatio.value = pixelRatio;
    trailPoints.visible = santaVisible || trailLife.some((v) => v > 0.02);

    }