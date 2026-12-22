/**
 * 圣诞魔法：圣诞老人空投礼物、许愿流星、音乐灯光秀。
 * 所有模型和粒子均在本地生成，不需要额外下载素材。
 */
import * as THREE from 'three';
import { CONFIG, STATE, setStateMode } from './config.js';
import { sortedPhotoParticles } from './photos.js';
import { startMusic, getMusicState } from './music.js';
import { setSantaDropHandler, setFestiveShow } from './festive.js?v=9';
import { stopIntro } from './intro.js';

let sceneRoot = null;
let cameraRef = null;
let rendererRef = null;
let giftRoot = null;
let wishRoot = null;
let animalRoot = null;
let fireworkPoints = null;
let fireworkGeo = null;

const gifts = [];
const wishes = [];
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDown = null;
let giftSerial = 0;

const BLESSINGS = [
    '愿你所有的小愿望，都在这个冬天慢慢实现。',
    '这颗圣诞树，只为你一个人亮起。',
    '愿新的一年，平安、快乐，还有数不尽的小惊喜。',
    '把今天的快乐收藏好，未来的每一天都要闪闪发光。',
    '圣诞老人说：你一直在被认真地爱着。',
    '愿我们走过四季，也能一起分享每一场雪。',
];

/* ---------------- 小礼物 ---------------- */

function magicMat(color, emissive = color, intensity = 0.45) {
    return new THREE.MeshStandardMaterial({
        color, emissive, emissiveIntensity: intensity,
        roughness: 0.42, metalness: 0.18,
    });
}

function buildGiftMesh(index) {
    const group = new THREE.Group();
    const colors = [0xd83445, 0x1b9a75, 0x4169b1, 0x9b4dac];
    const box = new THREE.Mesh(
        new THREE.BoxGeometry(1.05, 0.85, 0.95),
        magicMat(colors[index % colors.length])
    );
    box.position.y = 0.43;
    group.add(box);

    const gold = magicMat(0xffd76a, 0xe9a928, 0.85);
    const ribbonA = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.9, 0.99), gold);
    ribbonA.position.y = 0.44;
    group.add(ribbonA);
    const ribbonB = new THREE.Mesh(new THREE.BoxGeometry(1.09, 0.9, 0.15), gold);
    ribbonB.position.y = 0.44;
    group.add(ribbonB);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.15, 1.06), gold);
    lid.position.y = 0.91;
    group.add(lid);

    for (const side of [-1, 1]) {
        const bow = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.065, 7, 14, Math.PI * 1.65), gold);
        bow.position.set(side * 0.18, 1.09, 0);
        bow.rotation.set(Math.PI / 2, 0, side * 0.45);
        group.add(bow);
    }

    const halo = new THREE.PointLight(0xffc85a, 2.4, 5, 2);
    halo.position.y = 0.75;
    group.add(halo);
    group.scale.setScalar(1.05);
    return group;
}

function dropGift(position) {
    if (!giftRoot || gifts.filter((g) => !g.opened).length >= 6) return;
    const index = giftSerial++;
    const group = buildGiftMesh(index);
    group.position.copy(position);
    group.position.x += (Math.random() - 0.5) * 1.8;
    group.position.z = 4 + Math.random() * 2;
    giftRoot.add(group);

    const gift = {
        group, index, landed: false, opened: false,
        vy: -0.8, age: 0,
        targetY: -CONFIG.particles.treeHeight / 2 + 0.1,
        targetZ: group.position.z,
    };
    group.traverse((obj) => { obj.userData.gift = gift; });
    gifts.push(gift);
    updateGiftInbox();
    toast('🎁 圣诞老人空投了一份礼物！');
}

function updateGifts(dt, time) {
    for (const gift of gifts) {
        if (gift.opened) continue;
        gift.age += dt;
        const g = gift.group;
        if (!gift.landed) {
            gift.vy -= 8.5 * dt;
            g.position.y += gift.vy * dt;
            g.rotation.x += dt * 1.7;
            g.rotation.z += dt * 1.15;
            if (g.position.y <= gift.targetY) {
                g.position.y = gift.targetY;
                g.rotation.set(0, Math.random() * Math.PI, 0);
                gift.landed = true;
                spawnFirework(g.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xffd166, 42);
            }
        } else {
            g.rotation.y += dt * 0.42;
            g.position.y = gift.targetY + Math.sin(time * 2.4 + gift.index) * 0.07;
        }
    }
}

function updateGiftInbox() {
    const btn = document.getElementById('gift-inbox');
    if (!btn) return;
    const count = gifts.filter((g) => !g.opened && g.landed).length;
    btn.hidden = count === 0;
    btn.textContent = `🎁 ${count} 份礼物待拆`;
}

function bindGiftPicking() {
    const canvas = rendererRef.domElement;
    canvas.addEventListener('pointerdown', (e) => {
        pointerDown = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointerup', (e) => {
        if (!pointerDown || Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) > 9) return;
        const rect = canvas.getBoundingClientRect();
        pointer.set(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(pointer, cameraRef);
        const roots = gifts.filter((g) => !g.opened && g.landed).map((g) => g.group)
            .concat(animals.map((a) => a.group));
        const hits = raycaster.intersectObjects(roots, true);
        if (!hits.length) return;
        if (hits[0].object.userData.gift) openGift(hits[0].object.userData.gift);
        else if (hits[0].object.userData.animal) playAnimal(hits[0].object.userData.animal);
    });

    document.getElementById('gift-inbox')?.addEventListener('click', () => {
        const gift = gifts.find((g) => !g.opened && g.landed);
        if (gift) openGift(gift);
    });
}

function openGift(gift) {
    if (!gift || gift.opened) return;
    gift.opened = true;
    spawnFirework(gift.group.position.clone().add(new THREE.Vector3(0, 1.3, 0)), 0xff8fba, 105);
    giftRoot.remove(gift.group);
    const giftIndex = gifts.indexOf(gift);
    if (giftIndex >= 0) gifts.splice(giftIndex, 1);
    updateGiftInbox();

    const photos = sortedPhotoParticles();
    const real = photos.filter((p) => p.url);
    const pool = real.length ? real : photos;
    const photo = pool.length ? pool[gift.index % pool.length] : null;
    const modal = document.getElementById('gift-modal');
    const img = document.getElementById('gift-photo');
    const message = document.getElementById('gift-message');
    if (photo) {
        img.src = photo.url;
        img.alt = photo.name || '圣诞回忆';
        img.hidden = false;
    } else {
        img.hidden = true;
        img.removeAttribute('src');
    }
    message.textContent = BLESSINGS[gift.index % BLESSINGS.length];
    modal.hidden = false;
}

/* ---------------- 许愿流星 ---------------- */

function makeWishSprite(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 64px "Microsoft YaHei", sans-serif';
    ctx.shadowColor = '#ffd86b';
    ctx.shadowBlur = 28;
    ctx.fillStyle = '#fff7d2';
    const shown = text.length > 22 ? text.slice(0, 22) + '…' : text;
    ctx.fillText(`✦ ${shown} ✦`, 512, 128, 920);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
        map: texture, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(12, 3, 1);
    return sprite;
}

function launchWish(text) {
    if (!wishRoot) return;
    const group = new THREE.Group();
    const sprite = makeWishSprite(text);
    group.add(sprite);

    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36 * 3), 3));
    const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({
        color: 0xffd780, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    wishRoot.add(trail);
    wishRoot.add(group);

    const wish = {
        group, sprite, trail, text, age: 0,
        start: new THREE.Vector3(-25, 20, -4),
        end: new THREE.Vector3(17, 10, 0),
        home: new THREE.Vector3((Math.random() - 0.5) * 13, 7 + Math.random() * 5, 2),
    };
    wishes.push(wish);
    if (wishes.length > 6) removeWish(wishes.shift());
    spawnFirework(wish.start, 0xffe19a, 55);
    toast('🌠 你的愿望已经变成流星啦');
}

function removeWish(wish) {
    if (!wish) return;
    wishRoot.remove(wish.group, wish.trail);
    wish.sprite.material.map?.dispose();
    wish.sprite.material.dispose();
    wish.trail.geometry.dispose();
    wish.trail.material.dispose();
}

function updateWishes(dt, time) {
    for (const wish of wishes) {
        wish.age += dt;
        if (wish.age < 3.4) {
            const k = Math.min(1, wish.age / 3.4);
            const ease = 1 - Math.pow(1 - k, 2);
            wish.group.position.lerpVectors(wish.start, wish.end, ease);
            wish.group.position.y += Math.sin(k * Math.PI) * 3;
            wish.sprite.material.opacity = Math.min(1, wish.age * 2) * Math.min(1, (3.4 - wish.age) * 2);
            wish.sprite.scale.set(12, 3, 1);

            const arr = wish.trail.geometry.attributes.position.array;
            for (let i = 0; i < 36; i++) {
                const back = Math.max(0, ease - i * 0.012);
                const p = new THREE.Vector3().lerpVectors(wish.start, wish.end, back);
                p.y += Math.sin(back * Math.PI) * 3;
                arr[i * 3] = p.x;
                arr[i * 3 + 1] = p.y;
                arr[i * 3 + 2] = p.z;
            }
            wish.trail.geometry.attributes.position.needsUpdate = true;
            wish.trail.material.opacity = Math.min(1, (3.4 - wish.age) * 1.5);
        } else {
            const k = Math.min(1, (wish.age - 3.4) / 1.8);
            wish.group.position.lerpVectors(wish.end, wish.home, k);
            wish.trail.visible = false;
            const pulse = 1 + Math.sin(time * 2 + wish.home.x) * 0.06;
            wish.sprite.scale.set(7.2 * pulse, 1.8 * pulse, 1);
            wish.sprite.material.opacity = 0.78;
        }
    }
}

/* ---------------- 会互动的圣诞小伙伴 ---------------- */

const animals = [];

function animalBall(parent, radius, material, x, y, z, sx = 1, sy = 1, sz = 1) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
}

function animalBox(parent, w, h, d, material, x, y, z, rz = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.rotation.z = rz;
    parent.add(mesh);
    return mesh;
}

function buildSnowman() {
    const g = new THREE.Group();
    const white = magicMat(0xf5fbff, 0xbad8e8, 0.32);
    const black = magicMat(0x171c25, 0x080b10, 0.2);
    const red = magicMat(0xc92f3c, 0x8e1825, 0.45);
    const carrot = magicMat(0xf08a28, 0xb95712, 0.35);
    animalBall(g, 0.72, white, 0, 0.7, 0);
    animalBall(g, 0.54, white, 0, 1.75, 0);
    animalBall(g, 0.42, white, 0, 2.55, 0);
    for (const x of [-0.15, 0.15]) animalBall(g, 0.045, black, x, 2.66, 0.38);
    animalBall(g, 0.04, black, -0.13, 2.42, 0.39);
    animalBall(g, 0.04, black, 0, 2.37, 0.41);
    animalBall(g, 0.04, black, 0.13, 2.42, 0.39);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.48, 10), carrot);
    nose.position.set(0, 2.54, 0.58);
    nose.rotation.x = Math.PI / 2;
    g.add(nose);
    animalBox(g, 1.02, 0.13, 0.85, black, 0, 2.91, 0);
    animalBox(g, 0.62, 0.55, 0.58, black, 0, 3.18, 0);
    animalBox(g, 0.65, 0.12, 0.61, red, 0, 3.02, 0);
    animalBox(g, 0.86, 0.18, 0.65, red, 0, 2.05, 0);
    animalBox(g, 0.18, 0.7, 0.12, red, 0.3, 1.76, 0.44, -0.15);
    for (const y of [0.55, 0.92, 1.3]) animalBall(g, 0.055, black, 0, y, 0.66);
    return g;
}

function buildPenguin() {
    const g = new THREE.Group();
    const black = magicMat(0x182333, 0x0a1420, 0.4);
    const white = magicMat(0xf7f6ed, 0xc8d8dc, 0.3);
    const orange = magicMat(0xf2a139, 0xc76b17, 0.4);
    animalBall(g, 0.65, black, 0, 0.92, 0, 0.9, 1.3, 0.85);
    animalBall(g, 0.47, white, 0, 0.9, 0.43, 0.78, 1.15, 0.35);
    animalBall(g, 0.48, black, 0, 1.88, 0);
    animalBall(g, 0.3, white, 0, 1.8, 0.35, 0.9, 0.75, 0.35);
    for (const x of [-0.15, 0.15]) animalBall(g, 0.045, black, x, 1.98, 0.44);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.36, 10), orange);
    beak.position.set(0, 1.78, 0.61);
    beak.rotation.x = Math.PI / 2;
    g.add(beak);
    animalBall(g, 0.22, orange, -0.25, 0.12, 0.18, 1.35, 0.35, 1);
    animalBall(g, 0.22, orange, 0.25, 0.12, 0.18, 1.35, 0.35, 1);
    animalBall(g, 0.24, black, -0.57, 1.05, 0, 0.45, 1.6, 0.65);
    animalBall(g, 0.24, black, 0.57, 1.05, 0, 0.45, 1.6, 0.65);
    const scarf = magicMat(0xd73748, 0x971c2a, 0.45);
    animalBox(g, 0.85, 0.17, 0.68, scarf, 0, 1.47, 0);
    animalBox(g, 0.17, 0.65, 0.12, scarf, 0.3, 1.18, 0.46, -0.15);
    return g;
}

function buildFox() {
    const g = new THREE.Group();
    const orange = magicMat(0xd97432, 0x9e431b, 0.48);
    const cream = magicMat(0xffe5bd, 0xd9b384, 0.3);
    const dark = magicMat(0x30211e, 0x160d0c, 0.25);
    animalBall(g, 0.55, orange, 0, 0.72, 0, 1.15, 0.9, 0.8);
    animalBall(g, 0.48, orange, 0, 1.55, 0.1, 1, 0.95, 0.9);
    animalBall(g, 0.32, cream, 0, 1.39, 0.43, 0.85, 0.6, 0.55);
    animalBall(g, 0.085, dark, 0, 1.48, 0.69);
    for (const x of [-0.17, 0.17]) animalBall(g, 0.045, dark, x, 1.68, 0.48);
    for (const x of [-0.28, 0.28]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.55, 8), orange);
        ear.position.set(x, 2.0, 0.05);
        ear.rotation.z = x > 0 ? -0.18 : 0.18;
        g.add(ear);
    }
    for (const x of [-0.35, 0.35]) animalBox(g, 0.18, 0.6, 0.2, dark, x, 0.25, 0.05);
    const tail = animalBall(g, 0.42, orange, -0.65, 0.82, -0.12, 1.55, 0.65, 0.65);
    tail.rotation.z = -0.65;
    const tip = animalBall(g, 0.27, cream, -1.03, 1.15, -0.1, 1.1, 0.65, 0.65);
    tip.rotation.z = -0.65;
    return g;
}

function initAnimals() {
    const baseY = -CONFIG.particles.treeHeight / 2;
    const specs = [
        { kind: 'snowman', name: '雪人', build: buildSnowman, x: -7.3, z: 4.5 },
        { kind: 'penguin', name: '企鹅', build: buildPenguin, x: 7.0, z: 5.2 },
        { kind: 'fox', name: '小狐狸', build: buildFox, x: 4.6, z: 7.0 },
    ];
    for (const spec of specs) {
        const group = spec.build();
        group.position.set(spec.x, baseY, spec.z);
        group.scale.setScalar(0.78);
        animalRoot.add(group);
        const animal = { ...spec, group, home: group.position.clone(), age: 99 };
        group.traverse((obj) => { obj.userData.animal = animal; });
        animals.push(animal);
    }
}

function playAnimal(animal) {
    if (!animal) return;
    animal.age = 0;
    const lines = {
        snowman: '☃️ 雪人摘帽向你鞠躬：圣诞快乐！',
        penguin: '🐧 企鹅摇摇摆摆地滑出去啦！',
        fox: '🦊 小狐狸开心地跳起来转了一圈！',
    };
    toast(lines[animal.kind]);
    spawnFirework(animal.group.position.clone().add(new THREE.Vector3(0, 2.2, 0)), 0xffd166, 36);
}

function updateAnimals(dt, time) {
    for (const a of animals) {
        a.age += dt;
        a.group.position.copy(a.home);
        a.group.rotation.set(0, 0, 0);
        // 没点的时候也有一点呼吸和摇摆，让树下不显得死板
        a.group.rotation.y = Math.sin(time * 0.8 + a.home.x) * 0.06;
        if (a.kind === 'snowman') {
            if (a.age < 1.8) {
                const k = a.age / 1.8;
                a.group.rotation.x = Math.sin(k * Math.PI) * 0.48;
                a.group.rotation.z = Math.sin(k * Math.PI * 2) * 0.1;
            }
        } else if (a.kind === 'penguin') {
            if (a.age < 2.6) {
                const k = a.age / 2.6;
                a.group.position.x += Math.sin(k * Math.PI) * 4.2;
                a.group.position.y += Math.abs(Math.sin(a.age * 10)) * 0.12;
                a.group.rotation.z = Math.sin(a.age * 10) * 0.16;
            }
        } else if (a.kind === 'fox' && a.age < 2.0) {
            const k = a.age / 2.0;
            a.group.position.y += Math.abs(Math.sin(a.age * 7)) * (1 - k) * 1.2;
            a.group.rotation.y += k * Math.PI * 2;
            a.group.rotation.z = Math.sin(k * Math.PI) * 0.18;
        }
    }
}

/* ---------------- 烟花与灯光秀 ---------------- */

const FW_MAX = 1100;
const fwPos = new Float32Array(FW_MAX * 3);
const fwColor = new Float32Array(FW_MAX * 3);
const fwAlpha = new Float32Array(FW_MAX);
const fwSize = new Float32Array(FW_MAX);
const fwParticles = Array.from({ length: FW_MAX }, () => ({
    active: false, age: 0, life: 0,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
}));
let fwCursor = 0;

function initFireworks() {
    fireworkGeo = new THREE.BufferGeometry();
    fireworkGeo.setAttribute('position', new THREE.BufferAttribute(fwPos, 3));
    fireworkGeo.setAttribute('aColor', new THREE.BufferAttribute(fwColor, 3));
    fireworkGeo.setAttribute('aAlpha', new THREE.BufferAttribute(fwAlpha, 1));
    fireworkGeo.setAttribute('aSize', new THREE.BufferAttribute(fwSize, 1));
    fireworkGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 120);
    const mat = new THREE.ShaderMaterial({
        uniforms: { uPixelRatio: { value: 1 } },
        vertexShader: `
            attribute vec3 aColor; attribute float aAlpha; attribute float aSize;
            uniform float uPixelRatio;
            varying vec3 vColor; varying float vAlpha;
            void main() {
                vColor = aColor; vAlpha = aAlpha;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = clamp(aSize * uPixelRatio * (75.0 / max(1.0, -mv.z)), 0.0, 14.0);
            }
        `,
        fragmentShader: `
            varying vec3 vColor; varying float vAlpha;
            void main() {
                float d = length(gl_PointCoord - vec2(0.5));
                if (d > 0.5 || vAlpha <= 0.0) discard;
                float a = smoothstep(0.5, 0.03, d) * vAlpha;
                gl_FragColor = vec4(vColor * (1.0 + a), a);
            }
        `,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    fireworkPoints = new THREE.Points(fireworkGeo, mat);
    fireworkPoints.frustumCulled = false;
    sceneRoot.add(fireworkPoints);
}

function spawnFirework(position, colorHex = 0xffd166, count = 85) {
    if (!fireworkGeo) return;
    const color = new THREE.Color(colorHex);
    for (let n = 0; n < count; n++) {
        const i = fwCursor;
        fwCursor = (fwCursor + 1) % FW_MAX;
        const p = fwParticles[i];
        p.active = true;
        p.age = 0;
        p.life = 1.3 + Math.random() * 1.25;
        p.pos.copy(position);
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 2.8 + Math.random() * 5.8;
        p.vel.set(
            Math.sin(phi) * Math.cos(theta),
            Math.cos(phi),
            Math.sin(phi) * Math.sin(theta) * 0.55
        ).multiplyScalar(speed);
        fwColor[i * 3] = Math.min(1, color.r + Math.random() * 0.22);
        fwColor[i * 3 + 1] = Math.min(1, color.g + Math.random() * 0.18);
        fwColor[i * 3 + 2] = Math.min(1, color.b + Math.random() * 0.18);
        fwSize[i] = 1.3 + Math.random() * 2.3;
    }
    fireworkGeo.attributes.aColor.needsUpdate = true;
    fireworkGeo.attributes.aSize.needsUpdate = true;
}

/* 造型烟花：粒子沿爱心或五角星轮廓飞出去，而不是普通圆球爆炸。 */
function spawnPatternFirework(shape, position, colorHex) {
    if (!fireworkGeo) return;
    const count = shape === 'heart' ? 190 : 250;
    const color = new THREE.Color(colorHex);
    for (let n = 0; n < count; n++) {
        let x = 0, y = 0;
        if (shape === 'heart') {
            const t = (n / count) * Math.PI * 2;
            x = 16 * Math.pow(Math.sin(t), 3) * 0.27;
            y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 0.27;
        } else {
            const f = (n / count) * 10;
            const seg = Math.floor(f);
            const mix = f - seg;
            const point = (idx) => {
                const angle = Math.PI / 2 + idx * Math.PI / 5;
                const radius = idx % 2 === 0 ? 4.8 : 2.15;
                return [Math.cos(angle) * radius, Math.sin(angle) * radius];
            };
            const a = point(seg);
            const b = point((seg + 1) % 10);
            x = a[0] + (b[0] - a[0]) * mix;
            y = a[1] + (b[1] - a[1]) * mix;
        }
        const i = fwCursor;
        fwCursor = (fwCursor + 1) % FW_MAX;
        const p = fwParticles[i];
        p.active = true;
        p.age = 0;
        p.life = 2.1 + Math.random() * 0.55;
        p.pos.copy(position);
        p.vel.set(x * 1.45, y * 1.45, (Math.random() - 0.5) * 0.65);
        fwColor[i * 3] = color.r;
        fwColor[i * 3 + 1] = color.g;
        fwColor[i * 3 + 2] = color.b;
        fwSize[i] = 1.8 + Math.random() * 1.4;
    }
    fireworkGeo.attributes.aColor.needsUpdate = true;
    fireworkGeo.attributes.aSize.needsUpdate = true;
}

let fireworkShowActive = false;
let fireworkShowElapsed = 0;
let fireworkShowStage = 0;
let nextStandaloneBurst = 0;
let showTextSprite = null;
let showTextAge = 0;

function startFireworkShow() {
    stopIntro();
    if (fireworkShowActive) {
        stopFireworkShow();
        toast('烟花秀已提前结束');
        return;
    }
    fireworkShowActive = true;
    fireworkShowElapsed = 0;
    fireworkShowStage = 0;
    nextStandaloneBurst = 0;
    updateFireworksButton();
    toast('🎆 圣诞烟花秀开始，注意看爱心和星星！');
}

function stopFireworkShow() {
    fireworkShowActive = false;
    updateFireworksButton();
}

function updateFireworksButton() {
    const btn = document.getElementById('fireworks-btn');
    if (!btn) return;
    btn.classList.toggle('active', fireworkShowActive);
    btn.querySelector('.btn-text').textContent = fireworkShowActive ? '结束烟花秀' : '烟花秀';
}

function updateStandaloneShow(dt) {
    if (showTextSprite) {
        showTextAge += dt;
        showTextSprite.material.opacity = Math.min(1, showTextAge * 2) * Math.max(0, 1 - Math.max(0, showTextAge - 3.2) / 1.2);
        const s = 1 + Math.sin(showTextAge * 2.4) * 0.04;
        showTextSprite.scale.set(14 * s, 3.5 * s, 1);
        if (showTextAge > 4.4) {
            wishRoot.remove(showTextSprite);
            showTextSprite.material.map?.dispose();
            showTextSprite.material.dispose();
            showTextSprite = null;
        }
    }
    if (!fireworkShowActive) return;
    fireworkShowElapsed += dt;
    nextStandaloneBurst -= dt;
    if (nextStandaloneBurst <= 0) {
        const colors = [0xffd166, 0x8fd8ff, 0xff7f9f, 0xbfa0ff];
        spawnFirework(new THREE.Vector3((Math.random() - 0.5) * 30, 9 + Math.random() * 10, -3), colors[fireworkShowStage % colors.length], 70);
        nextStandaloneBurst = fireworkShowElapsed > 9 ? 0.3 : 0.62;
    }
    if (fireworkShowStage === 0 && fireworkShowElapsed >= 2.4) {
        fireworkShowStage = 1;
        spawnPatternFirework('heart', new THREE.Vector3(0, 13, 1), 0xff6f9d);
    }
    if (fireworkShowStage === 1 && fireworkShowElapsed >= 5.0) {
        fireworkShowStage = 2;
        spawnPatternFirework('star', new THREE.Vector3(-7, 14, 0), 0xffd166);
        showTextSprite = makeWishSprite('Merry Christmas');
        showTextSprite.position.set(0, 17, 6);
        showTextSprite.scale.set(14, 3.5, 1);
        wishRoot.add(showTextSprite);
        showTextAge = 0;
    }
    if (fireworkShowStage === 2 && fireworkShowElapsed >= 8.0) {
        fireworkShowStage = 3;
        spawnPatternFirework('heart', new THREE.Vector3(7, 13, 1), 0xff8fc8);
        spawnPatternFirework('star', new THREE.Vector3(-7, 12, 0), 0x9fdcff);
    }
    if (fireworkShowElapsed >= 12) {
        stopFireworkShow();
        toast('🎆 烟花落幕，但你的圣诞愿望会继续发光');
    }
}

function updateFireworks(dt, pixelRatio) {
    if (!fireworkGeo) return;
    for (let i = 0; i < FW_MAX; i++) {
        const p = fwParticles[i];
        if (p.active) {
            p.age += dt;
            if (p.age >= p.life) p.active = false;
        }
        if (p.active) {
            p.vel.y -= 2.4 * dt;
            p.vel.multiplyScalar(Math.exp(-0.38 * dt));
            p.pos.addScaledVector(p.vel, dt);
            fwPos[i * 3] = p.pos.x;
            fwPos[i * 3 + 1] = p.pos.y;
            fwPos[i * 3 + 2] = p.pos.z;
            fwAlpha[i] = Math.pow(1 - p.age / p.life, 1.5);
        } else {
            fwAlpha[i] = 0;
        }
    }
    fireworkGeo.attributes.position.needsUpdate = true;
    fireworkGeo.attributes.aAlpha.needsUpdate = true;
    fireworkPoints.material.uniforms.uPixelRatio.value = pixelRatio;
}

let showActive = false;
let showElapsed = 0;
let showPulse = 0;
let nextBurst = 0;
const SHOW_DURATION = 32;

export async function startLightShow() {
    stopIntro();
    if (showActive) {
        stopLightShow();
        toast('灯光秀已结束');
        return false;
    }
    showActive = true;
    showElapsed = 0;
    nextBurst = 0;
    STATE.shape = 0;
    STATE.focusTarget = null;
    setStateMode('TREE');
    document.querySelectorAll('#shape-dock button[data-shape]').forEach((btn) => {
        btn.classList.toggle('selected', btn.dataset.shape === '0');
    });
    setFestiveShow(true);
    if (!getMusicState().playing) await startMusic();
    const musicBtn = document.getElementById('music-btn');
    if (musicBtn) {
        musicBtn.classList.add('active');
        musicBtn.textContent = '♪ 音乐开';
    }
    updateShowButton();
    toast('✨ 圣诞音乐灯光秀开始！');
    return true;
}

function stopLightShow() {
    showActive = false;
    showPulse = 0;
    setFestiveShow(false);
    updateShowButton();
}

function updateShowButton() {
    const btn = document.getElementById('show-btn');
    if (!btn) return;
    btn.classList.toggle('active', showActive);
    btn.querySelector('.btn-text').textContent = showActive ? '结束灯光秀' : '音乐灯光秀';
}

export function getLightShowState() {
    return { active: showActive, pulse: showPulse, elapsed: showElapsed, fireworks: fireworkShowActive };
}

function updateShow(dt) {
    updateStandaloneShow(dt);
    if (!showActive) {
        showPulse += (0 - showPulse) * Math.min(1, dt * 5);
        return;
    }
    showElapsed += dt;
    const beat = Math.max(0, Math.sin(showElapsed * Math.PI * 4.4));
    showPulse = 0.2 + Math.pow(beat, 5) * 0.8;
    nextBurst -= dt;
    if (nextBurst <= 0) {
        const colors = [0xffd166, 0xff6f91, 0x8fd8ff, 0xb59cff, 0x8fffc1];
        spawnFirework(new THREE.Vector3(
            (Math.random() - 0.5) * 28,
            8 + Math.random() * 12,
            -4 + Math.random() * 5
        ), colors[(Math.random() * colors.length) | 0]);
        nextBurst = showElapsed > SHOW_DURATION - 6 ? 0.28 : 0.72;
    }
    if (showElapsed >= SHOW_DURATION) {
        stopLightShow();
        toast('🎄 表演结束，圣诞快乐！');
    }
}

/* ---------------- UI 与主接口 ---------------- */

let toastTimer = null;
function toast(text) {
    const el = document.getElementById('magic-toast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function bindUI() {
    const wishDialog = document.getElementById('wish-dialog');
    document.getElementById('wish-btn')?.addEventListener('click', () => {
        wishDialog.hidden = false;
        setTimeout(() => document.getElementById('wish-input')?.focus(), 50);
    });
    document.getElementById('wish-cancel')?.addEventListener('click', () => { wishDialog.hidden = true; });
    document.getElementById('wish-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('wish-input');
        const text = input.value.trim();
        if (!text) return;
        launchWish(text);
        input.value = '';
        wishDialog.hidden = true;
    });
    document.getElementById('show-btn')?.addEventListener('click', startLightShow);
    document.getElementById('fireworks-btn')?.addEventListener('click', startFireworkShow);
    document.getElementById('gift-close')?.addEventListener('click', () => {
        document.getElementById('gift-modal').hidden = true;
    });
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            wishDialog.hidden = true;
            document.getElementById('gift-modal').hidden = true;
        }
    });
}

export function initMagic({ parent, camera, renderer }) {
    sceneRoot = parent;
    cameraRef = camera;
    rendererRef = renderer;
    giftRoot = new THREE.Group();
    wishRoot = new THREE.Group();
    animalRoot = new THREE.Group();
    sceneRoot.add(giftRoot, wishRoot, animalRoot);
    initAnimals();
    initFireworks();
    setSantaDropHandler(dropGift);
    bindGiftPicking();
    bindUI();
}

export function updateMagic(time, dt, pixelRatio, hidden = false) {
    updateGifts(dt, time);
    updateWishes(dt, time);
    updateAnimals(dt, time);
    updateFireworks(dt, pixelRatio);
    updateShow(dt);
    if (giftRoot) giftRoot.visible = !hidden && STATE.started;
    if (wishRoot) wishRoot.visible = !hidden;
    if (animalRoot) animalRoot.visible = !hidden && STATE.started;
    if (fireworkPoints) fireworkPoints.visible = !hidden;
}
