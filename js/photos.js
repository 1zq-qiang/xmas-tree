/**
 * 照片气泡：照片包在透明泡泡里，绕树漂浮、上下浮动，捏合时放大到画面中间。
 *
 * 独立管理（不再依赖旧的 CPU 粒子系统），因为树身粒子已经全部搬到 GPU，
 * 照片数量很少（几十张），用普通的 Mesh + 逐帧更新完全够用。
 */
import * as THREE from 'three';
import { CONFIG, STATE } from './config.js';
import { mainGroup, camera, clock, renderer } from './scene.js';
import { createFrameTexture, frameInnerRect, FRAME_STYLES } from './frames.js';

const photoGroup = new THREE.Group();
const textureLoader = new THREE.TextureLoader();
/** 各向异性过滤上限（提高照片清晰度） */
let maxAnisotropy = 4;
textureLoader.setCrossOrigin('anonymous');

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/* 共享几何体 / 材质 */

/**
 * 照片外壳：金色发光球，和螺旋同色系。
 *
 * 视频里照片周围是淡蓝色泡泡，和金色螺旋完全不搭，
 * 看起来像「另外贴上去的」。现在改成金色，和螺旋融为一体。
 */
const BUBBLE_GEO = new THREE.SphereGeometry(1, 24, 18);
const BUBBLE_MAT = new THREE.MeshBasicMaterial({
    color: 0xffc832,
    transparent: true,
    opacity: 0.16,
    side: THREE.BackSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
});

const HIGHLIGHT_GEO = new THREE.SphereGeometry(0.22, 10, 8);
const HIGHLIGHT_MAT = new THREE.MeshBasicMaterial({
    color: 0xfff3c4,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
});

const PHOTO_GEO = new THREE.PlaneGeometry(1, 1);

/** 所有照片气泡（每项带自己的排布参数） */
const bubbles = [];

let layoutQueued = false;

export function initPhotos() {
    mainGroup.add(photoGroup);

    /**
     * 读取 GPU 支持的最大各向异性过滤值。
     * 照片在 3D 空间里倾斜时，各向异性过滤能显著提升清晰度。
     */
    try {
        if (renderer) {
            maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
        }
    } catch {
        /* 拿不到就用默认 4 */
    }
}

export function photoCount() {
    return bubbles.length;
}

/** 给 UI 用的照片列表（按文件名自然排序）。 */
export function sortedPhotoParticles() {
    return bubbles
        .slice()
        .sort((a, b) =>
            String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true })
        );
}

/* ---------------- 清理 ---------------- */

/**
 * 清空所有照片并释放资源（用户要求：换照片 / 退出时自动清理，避免卡）。
 *
 * 释放清单：
 *  - 每张照片的 texture.dispose() → 释放 GPU 显存里的贴图
 *  - photoMat / backing.material / frame.material.dispose() → 释放材质
 *  - URL.revokeObjectURL(url) → 释放浏览器内存里的 Blob 副本
 *  - group.removeFromParent() → 从场景树摘掉
 *  - 相框的 CanvasTexture 也要 dispose（frame.material.map）
 *
 * 注意：共享的 PHOTO_GEO / BUBBLE_GEO 和 BUBBLE_MAT / HIGHLIGHT_MAT
 * 是全局共享的，不能 dispose（否则后面的照片会用坏资源），只清理 per-photo 的。
 */
export function clearAllPhotos() {
    let freed = 0;
    for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i];

        // 相框纹理
        if (b.frame?.material?.map) {
            b.frame.material.map.dispose();
            b.frame.material.map = null;
        }
        // 材质（per-photo，非共享）
        if (b.photoMat) b.photoMat.dispose();
        if (b.backing?.material) b.backing.material.dispose();
        if (b.frame?.material) b.frame.material.dispose();

        // 照片贴图
        if (b.photo?.material?.map) {
            b.photo.material.map.dispose();
            b.photo.material.map = null;
        }

        // blob URL（释放内存中的图片副本）
        if (b.url && b.url.startsWith('blob:')) {
            try { URL.revokeObjectURL(b.url); } catch { /* 忽略 */ }
        }

        // 从场景树摘掉
        if (b.group && b.group.parent) b.group.parent.remove(b.group);

        freed++;
    }
    bubbles.length = 0;
    // 聚焦目标如果指向已删除的照片，清掉
    STATE.focusTarget = null;
    console.info(`[tree] 已清理 ${freed} 张照片（释放贴图 + 材质 + blob URL）`);
    return freed;
}

/** 兼容旧接口：返回 [{ mesh, name, url }] */
export function photoList() {
    return sortedPhotoParticles().map((b) => ({ mesh: b.group, name: b.name, url: b.url }));
}

/* ---------------- 加载 ---------------- */

export async function loadInitialPhotos() {
    const local = await readManifest();

    if (local.length) {
        await Promise.all(local.map((name) => loadPhoto(`./images/${name}`, name)));
    } else if (CONFIG.preload.fallbackImages.length) {
        await Promise.all(
            CONFIG.preload.fallbackImages.map((url) => loadPhoto(url, url.split('/').pop() || ''))
        );
    }

    /**
     * 不再生成雪花占位图。
     *
     * 之前没有照片时会塞 6 个程序化雪花占位气泡，
     * 用户看到「雪花照片」会困惑（那是占位图不是他的照片）。
     * 现在一张都没有就什么都不显示，等用户上传。
     */
    if (photoCount() === 0) {
        console.info('[tree] 还没有照片 · 点「照片」上传你自己的');
    }
}

async function readManifest() {
    try {
        const res = await fetch(CONFIG.preload.manifest, { cache: 'no-cache' });
        if (!res.ok) return [];
        const list = await res.json();
        return Array.isArray(list) ? list.filter((n) => typeof n === 'string') : [];
    } catch {
        return [];
    }
}

function loadPhoto(url, name = '') {
    return new Promise((resolve) => {
        textureLoader.load(
            url,
            (texture) => {
                texture.colorSpace = THREE.SRGBColorSpace;
                /**
                 * 纹理质量（用户反馈「照片不够清晰」）：
                 *  - anisotropy 拉到硬件上限（默认 4 太模糊）
                 *  - 开启 mipmap + 三线性过滤
                 */
                texture.anisotropy = Math.min(16, maxAnisotropy);
                texture.minFilter = THREE.LinearMipmapLinearFilter;
                texture.magFilter = THREE.LinearFilter;
                texture.generateMipmaps = true;
                addPhotoToScene(texture, name, url);
                resolve(true);
            },
            undefined,
            () => {
                console.warn(`[tree] 照片加载失败：${url}`);
                resolve(false);
            }
        );
    });
}

/* ---------------- 造一个气泡 ---------------- */

export function addPhotoToScene(texture, name = '', url = '') {
    /**
     * 去重：同名（去掉扩展名）只收一张。
     *
     * 用户反馈「捏两下会出现两张同样的照片」：
     * 「好看照片」原文件夹（HEIC 自动转）和「好看照片-已转JPG」文件夹
     * 同时传过 → 同一张图有 .heic 和 .jpg 两个条目，
     * 排序后相邻 → 轮换时同一张照片连续出两次。
     */
    const baseName = String(name || '').replace(/\.[^.]+$/, '').toLowerCase();
    if (baseName && bubbles.some((b) => String(b.name || '').replace(/\.[^.]+$/, '').toLowerCase() === baseName)) {
        console.warn(`[tree] 重复照片，已跳过 ${name}`);
        texture.dispose();
        return false;
    }

    if (bubbles.length >= CONFIG.photos.maxCount) {
        texture.dispose();
        return false;
    }

    const group = new THREE.Group();

    // 1. 泡泡外壳（放大看照片时隐藏）
    const shell = new THREE.Mesh(BUBBLE_GEO, BUBBLE_MAT);
    group.add(shell);

    // 2. 高光
    const highlight = new THREE.Mesh(HIGHLIGHT_GEO, HIGHLIGHT_MAT);
    highlight.position.set(0.55, 0.55, 0.62);
    highlight.scale.setScalar(1.6);
    group.add(highlight);

    // 3. 照片（保持原图比例）
    let aspect = 1;
    if (texture.image && texture.image.height) {
        aspect = texture.image.width / texture.image.height;
    }

    /**
     * 照片基础尺寸。
     *
     * 视频里照片太小看不清，几乎被粒子淹没。
     * 从 1.05 加大到 2.2（约 2.1 倍），在树面上清晰可辨。
     */
    const BASE = 2.2;
    const photoW = aspect >= 1 ? BASE : BASE * aspect;
    const photoH = aspect >= 1 ? BASE / aspect : BASE;

    const photoMat = new THREE.MeshBasicMaterial({
        map: texture,
        side: THREE.DoubleSide,
        /**
         * 照片过曝根因（用户反馈「照片发白」）：
         *
         * toneMapped: false 会让照片跳过 ACES 色调映射，
         * 但 Bloom 后处理仍然在它之后叠加 → 高光区直接爆掉。
         *
         * 改成 toneMapped: true，照片正常走色调映射，
         * 亮部会被压回显示范围内，颜色恢复正常。
         */
        toneMapped: true,
        transparent: false,
        depthWrite: true,
        depthTest: true,
        color: new THREE.Color(1.0, 1.0, 1.0),
    });
    const photo = new THREE.Mesh(PHOTO_GEO, photoMat);
    photo.scale.set(photoW, photoH, 1);
    photo.position.z = 0.06;
    /**
     * 照片必须最后渲染，并且不被粒子冲淡。
     *
     * 树身粒子用 AdditiveBlending（renderOrder 默认 0），
     * 会把先画的照片叠加成灰白色。
     * 把照片 renderOrder 提到 20（高于所有粒子层），
     * 保证它在所有粒子之后绘制，颜色不会被污染。
     */
    photo.renderOrder = 20;
    /**
     * 初始状态是「非 FOCUS」→ 照片隐藏，只显示金色小球（shell）。
     * 之前 photo 默认 visible=true，18 张照片会一直平铺在树上
     * （用户看到「白方块」），并且首次 FOCUS 的 toggle 也乱掉。
     */
    photo.visible = false;
    group.add(photo);

    // 4. 衬底（不透明，挡住背后粒子的叠加）
    const backing = new THREE.Mesh(
        PHOTO_GEO,
        new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: false,
            depthWrite: true,
            toneMapped: false,
        })
    );
    backing.scale.set(photoW * 1.04, photoH * 1.04, 1);
    backing.position.z = -0.01;
    backing.renderOrder = 19;
    backing.visible = false;
    group.add(backing);

    /**
     * 5. 节日相框（捏合放大时才显示）
     *
     * 结构：一个比照片大的平面，贴上 Canvas 画的边框纹理。
     * 边框纹理中间是透明的，照片从后面透出来 —— 这样照片本身
     * 不会被拉伸变形，边框也能保持正确的粗细比例。
     *
     * 纹理的「内圈」是按 frameInnerRect() 算出来的，applyFrame()
     * 会把相框平面缩放到让内圈刚好等于照片大小。
     */
    const frame = new THREE.Mesh(
        PHOTO_GEO,
        new THREE.MeshBasicMaterial({
            transparent: true,
            depthWrite: false,
            toneMapped: false,
            opacity: 1,
        })
    );
    frame.position.z = 0.05;
    frame.visible = false;
    // 相框要盖在照片之上（描边压住照片边缘）
    frame.renderOrder = 2;
    group.add(frame);

    group.scale.setScalar(1);
    group.userData.photoName = name;
    group.userData.photoUrl = url;
    group.userData.aspect = aspect;

    photoGroup.add(group);

    const bubble = {
        group,
        shell,
        highlight,
        frame,
        photo,
        backing,
        photoMat,
        name,
        url,
        aspect,
        photoW,
        photoH,
        frameStyle: null,     // 当前已应用的相框样式（避免重复生成纹理）
        ringRadius: 1,
        ringAngle: 0,
        ringY: 0,
        bobPhase: Math.random() * Math.PI * 2,
        scale: 1,
        pinchSpeed: 0,
        spinAngle: 0,
    };
    bubbles.push(bubble);

    queueLayout();
    return true;
}

/* ---------------- 排布 ---------------- */

function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    queueMicrotask(() => {
        layoutQueued = false;
        updatePhotoLayout();
    });
}

/**
 * 照片排布：藏在金色螺旋里，变成一颗颗小球，跟着漩涡一起转。
 *
 * 用户要求（原话）：
 *  「照片要藏在旋转漩涡那里变成一颗小球，散开，不要固定在树那里，
 *    都变成一颗小球，一颗粒子是看不到的，随着旋转」
 *
 * 实现：
 *  - 照片小球放在「螺旋光带」的半径上（和螺旋同一个锥面）
 *  - 沿螺旋角度分布 → 视觉上就是「藏在漩涡里的球」
 *  - 小球尺寸足够小，融入粒子流，不突兀
 *  - 因为它们挂在 mainGroup 上，所以随树一起旋转
 */
export function updatePhotoLayout() {
    const n = bubbles.length;
    if (!n) return;

    const fullH = CONFIG.particles.treeHeight;
    const treeR = CONFIG.particles.treeRadius;
    const turns = CONFIG.particles.spiralTurns;

    bubbles.forEach((b, i) => {
        /**
         * 高度：沿树高均匀分布，避开最底部礼物区和最顶部星星。
         */
        /**
         * 高度：沿树高分布。
         *
         * 顶部上限从 0.86 收到 0.70 → y=4.8。
         * 因为星星光晕（starHalo scale 15）的底边约在 y=7.1，
         * 0.86 时最上面那张会挤进光晕里「跟星星卡在一起」。
         */
        const t = n === 1
            ? 0.55
            : 0.14 + (0.56 * i) / (n - 1);

        const y = t * fullH - fullH / 2;

        /**
         * 半径：**和螺旋完全一致**。
         * 这样照片小球就嵌在金色光带里，看起来是漩涡的一部分。
         */
        const r = Math.max(treeR * (1.0 - t) * 1.02, 0.7);

        /**
         * 角度：也用螺旋公式。
         * 多加一个偏移，避免所有照片挤在同一圈。
         */
        const spiralAngle = t * turns * Math.PI * 2;
        const angle = spiralAngle + i * 0.35;

        b.ringRadius = r;
        b.ringAngle = angle;
        b.ringY = y;
        b.tNorm = t;
        // 记录螺旋基准角，供每帧跟随旋转用
        b.spiralBaseAngle = spiralAngle;

        b.group.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    });
}

/**
 * 每帧更新气泡：绕树漂浮 + 放大/缩回 + 捏合速度驱动的动态效果。
 *
 * 捏合速度（target.userData.pinchSpeed）决定：
 *  - 放大倍率上限（捏得越快，能推到越大）
 *  - 自转速度
 *  - 颜色变化速度
 *  - 周围粒子的爆发强度
 */
export function updatePhotoBubbles(dt, mode) {
    if (!bubbles.length) return;

    const t = clock.elapsedTime;
    const focusTarget = STATE.focusTarget;

    for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        const isFocused = mode === 'FOCUS' && b.group === focusTarget;

        // ---- 捏合速度：平滑衰减，松手后自然回落 ----
        const rawSpeed = b.group.userData.pinchSpeed || 0;
        b.pinchSpeed = (b.pinchSpeed || 0) * Math.exp(-2.6 * dt) + rawSpeed * (1 - Math.exp(-8 * dt));
        // 归一化到 0..1（rate 实际范围约 0..1.5）
        const sp = Math.min(1, b.pinchSpeed / 1.2);

        /**
         * ---- 目标缩放 ----
         *
         * 用户要求：「照片藏在漩涡里变成一颗小球」「一颗粒子是看不到的」。
         * 所以非 FOCUS 状态下照片要足够小，融进粒子流里。
         *
         *  - 树/散开状态：0.22（小球的直径 ≈ 0.5，比粒子稍大一点，
         *    看起来是「漩涡里一颗稍亮的球」，不突兀）
         *  - FOCUS：放大到能看清照片
         */
        let want;
        if (isFocused) {
            const hasFrame = !!FRAME_STYLES[CONFIG.photos.frames.active]?.main;
            // 放大倍率：足够大才能看清照片细节
            const base = hasFrame ? 6.0 : 5.0;
            want = base + sp * 2.0;
        } else {
            // 小状态：藏进漩涡
            want = 0.22;
        }

        b.scale += (want - b.scale) * (1 - Math.exp(-7 * dt));
        b.scale = Math.min(b.scale, 9.5);
        b.group.scale.setScalar(b.scale);

        // ---- 小状态：藏起照片，只显示发光小球 ----
        // ---- FOCUS：显示照片和相框，藏起小球外壳 ----
        if (b.shell.visible === isFocused) {
            b.shell.visible = !isFocused;
            b.highlight.visible = !isFocused;
            if (b.photo) b.photo.visible = isFocused;
            if (b.backing) b.backing.visible = isFocused;
        }

        // ---- 相框：只在 FOCUS 时显示 ----
        if (isFocused) {
            applyFrame(b);
            /**
             * 关键：只有「有边框样式」才显示相框。
             *
             * 之前这里无条件写 b.frame.visible = true，
             * 覆盖了 applyFrame 里「无边框 → 隐藏」的结果，
             * 所以选「无边框」时依然有边框（用户反馈的 bug）。
             */
            const frameStyle = FRAME_STYLES[CONFIG.photos.frames.active];
            b.frame.visible = !!(frameStyle && frameStyle.main);
        } else if (b.frame.visible) {
            b.frame.visible = false;
        }

        // ---- 位置 ----
        if (isFocused) {
            /**
             * 放大后移到相机前方，**保持正立不旋转**。
             *
             * 用户反馈：「照片不要旋转」。
             * 之前加了 rotateZ(spinAngle) 让它转，看起来是歪的、看不清。
             * 现在只用 lookAt 让照片正对相机，不做任何额外旋转。
             */
            const dist = 15 + b.scale * 1.9;
            const target = new THREE.Vector3();
            camera.getWorldDirection(target);
            target.multiplyScalar(dist).add(camera.position);
            b.group.position.copy(mainGroup.worldToLocal(target.clone()));

            // 正对相机，不旋转
            b.group.lookAt(camera.position);

            const hasFrame = !!FRAME_STYLES[CONFIG.photos.frames.active]?.main;
            if (b.photoMat) {
                if (hasFrame) {
                    b.photoMat.color.setRGB(1, 1, 1);
                } else {
                    const hueShift = Math.sin(t * (1 + sp * 5)) * sp * 0.5;
                    b.photoMat.color.setHSL(
                        (0.5 + hueShift * 0.35 + 1) % 1,
                        sp * 0.55,
                        0.5 + sp * 0.12
                    );
                }
            }

            // 相框随捏合速度微微发光
            if (b.frame && b.frame.material && b.frame.visible) {
                const glow = 0.85 + sp * 0.15;
                b.frame.material.opacity = glow;
            }

            /**
             * FOCUS 时压低照片亮度，避免 Bloom 把亮部糊成白。
             *
             * 注意：必须用固定值 setRGB，不能 multiplyScalar ——
             * 每帧累乘会让照片越来越暗。
             */
            if (b.photoMat && !hasFrame) {
                b.photoMat.color.setRGB(0.78, 0.78, 0.78);
            }
        } else if (mode === 'TREE' || mode === 'FOCUS') {
            b.ringAngle += CONFIG.photos.orbitSpeed * dt;
            const bob = Math.sin(t * CONFIG.photos.bobSpeed + b.bobPhase) * CONFIG.photos.bobAmplitude;
            b.group.position.set(
                Math.cos(b.ringAngle) * b.ringRadius,
                b.ringY + bob,
                Math.sin(b.ringAngle) * b.ringRadius
            );
            b.group.lookAt(camera.position);

            // 非放大状态：恢复原色
            if (b.photoMat) b.photoMat.color.setRGB(1, 1, 1);
            b.group.rotation.z = 0;
        } else {
            // 散开状态：照片留在原地缩小，跟着星云一起漂
            b.ringAngle += CONFIG.photos.orbitSpeed * 0.6 * dt;
            const bob = Math.sin(t * CONFIG.photos.bobSpeed * 0.7 + b.bobPhase) * CONFIG.photos.bobAmplitude * 1.6;
            b.group.position.set(
                Math.cos(b.ringAngle) * b.ringRadius * 1.35,
                b.ringY + bob,
                Math.sin(b.ringAngle) * b.ringRadius * 1.35
            );
            b.group.lookAt(camera.position);
            if (b.photoMat) b.photoMat.color.setRGB(1, 1, 1);
            b.group.rotation.z = 0;
        }
    }
}

/**
 * 给气泡套上当前相框样式。
 * 只在样式变化时重新生成纹理（Canvas 绘制 + 上传 GPU 有成本）。
 */
function applyFrame(b) {
    const styleName = CONFIG.photos.frames.active;
    const style = FRAME_STYLES[styleName];

    // 无边框：隐藏
    if (!style || !style.main) {
        b.frame.visible = false;
        return;
    }

    // 已经是对的样式，不用重做
    if (b.frameStyle === styleName && b.frame.material.map) return;

    const tex = createFrameTexture(styleName, b.aspect);
    if (!tex) {
        b.frame.visible = false;
        return;
    }

    b.frame.material.map = tex;
    b.frame.material.needsUpdate = true;
    b.frameStyle = styleName;

    /**
     * 尺寸对齐：让相框的内圈刚好套住照片。
     *
     * frameInnerRect 返回照片应占纹理的比例，所以：
     *   相框宽 = 照片宽 / 内圈宽占比
     *   相框高 = 照片高 / 内圈高占比
     * 这样内圈边缘正好压在照片四边上。
     */
    const inner = frameInnerRect(b.aspect);
    const innerRatioW = Math.max(0.05, inner.u1 - inner.u0);
    const innerRatioH = Math.max(0.05, inner.v1 - inner.v0);

    const frameW = b.photoW / innerRatioW;
    const frameH = b.photoH / innerRatioH;

    b.frame.scale.set(frameW, frameH, 1);

    /**
     * 关键修复（用户反馈「相框文字卡住了」）：
     *
     * frameInnerRect 的内圈是「上留顶带空间」的，所以内圈中心
     * 不在画布中心，而是偏下。之前只缩放了 frame，没做偏移 →
     * 照片就压到顶部彩带上，Merry Christmas 被切掉一半。
     *
     * 把 frame 平面沿 Y 轴挪一点，让内圈中心正好对齐照片中心。
     */
    b.frame.position.x = (0.5 - (inner.u0 + inner.u1) / 2) * frameW;
    b.frame.position.y = (0.5 - (inner.v0 + inner.v1) / 2) * frameH;

    /**
     * 照片适配内圈：
     *
     * 内圈的实际宽高比 = (frameW * innerRatioW) / (frameH * innerRatioH)
     * 照片原始比例 = b.aspect
     *
     * 两者可能不一致（因为框的内圈是按照片比例算的，理论一致，
     * 但 canvas 取整会带来微小偏差）。为了绝不拉伸照片，
     * 这里按 cover 方式微调照片尺寸：取两者中更"满"的那个方向。
     */
    const innerAspect = (frameW * innerRatioW) / (frameH * innerRatioH);
    const photoAspect = b.photoW / b.photoH;

    if (Math.abs(innerAspect - photoAspect) > 0.02) {
        // 内圈比照片更宽 → 照片按高度撑满，两侧留一点
        if (innerAspect > photoAspect) {
            const newH = b.photoH;
            const newW = newH * innerAspect;
            b.photo.scale.set(newW, newH, 1);
        } else {
            const newW = b.photoW;
            const newH = newW / innerAspect;
            b.photo.scale.set(newW, newH, 1);
        }
    } else {
        b.photo.scale.set(b.photoW, b.photoH, 1);
    }
}

/* ---------------- 上传 ---------------- */

const HEIC_RE = /\.(heic|heif)$/i;

/**
 * 浏览器端 HEIC → JPEG 转换。
 *
 * 用户要求「设置里直接转，导入什么格式都可以」。
 * Chrome 的 <img> 解不了 HEIC（File.type 还是空字符串），
 * 所以这里用 heic2any（本地 vendor，WASM 解码，不联网）自动转成 JPEG。
 */
async function convertHeicToJpeg(file) {
    if (typeof window.heic2any !== 'function') {
        throw new Error('heic2any 未加载');
    }
    /**
     * 质量 0.92 保持不变（用户要求「定要保证质量」），
     * 提速靠「并发 2 张 + 进度显示」而不是压质量。
     */
    const out = await window.heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 });
    return Array.isArray(out) ? out[0] : out;
}

/**
 * 限定并发的批量转换器。
 *
 * 用户一次传 50 张 HEIC：之前用 Promise.all 同时起 50 个 WASM 解码，
 * 浏览器主线程/CPU 直接被压满，反而更慢还卡界面。
 * 现在一次只跑 2 个（并发 = 2），转完一个补一个，
 * 既不会卡死，吞吐也比串行高。
 *
 * 每张约 2.5~6 秒（取决于手机原图大小和 CPU），
 * 50 张并发 2：约 60~150 秒。
 */
async function convertInBatches(files, onEach, onProgress, concurrency = 2) {
    let next = 0;
    let done = 0;

    const worker = async () => {
        while (true) {
            const i = next++;
            if (i >= files.length) return;
            let blob = null;
            try {
                blob = await convertHeicToJpeg(files[i]);
            } catch (err) {
                console.warn(`[tree] HEIC 转换失败 ${files[i].name}`, err);
            }
            // 转完一张就立刻交出去加载（onEach 里会创建 blob URL 并把 blob 引用丢掉）
            if (onEach) onEach(blob, i);
            done++;
            if (onProgress) onProgress(done, files.length);
        }
    };

    const workers = [];
    for (let k = 0; k < Math.min(concurrency, files.length); k++) workers.push(worker());
    await Promise.all(workers);
}

export function handleImageUpload(event) {
    const all = Array.from(event.target.files || []);
    // 必须在任何早退之前清空，否则再选同一批文件 change 不会触发
    event.target.value = '';

    const heicFiles = all.filter((f) => HEIC_RE.test(f.name));
    const directFiles = all.filter((f) => f.type.startsWith('image/') && !HEIC_RE.test(f.name));
    const total = directFiles.length + heicFiles.length;
    if (!total) return;

    /**
     * 重新上传时先清掉旧照片。
     *
     * 用户要求：「上传照片的时候……生成好照片后，旧的必须及时的清理掉」。
     * 旧实现只是往 bubbles 里追加，旧的贴图 / Blob URL 一直占着内存，
     * 反复换照片就越用越卡。
     * 这里先调用 clearAllPhotos() 释放旧资源再加载新的。
     */
    if (bubbles.length) {
        clearAllPhotos();
    }

    const room = CONFIG.photos.maxCount - photoCount();
    if (room <= 0) {
        console.warn(`[tree] 已达 ${CONFIG.photos.maxCount} 张上限`);
        return;
    }
    if (total > room) {
        console.warn(`[tree] 选中 ${total} 张，只加载前 ${room} 张`);
    }

    const loadFromBlob = (blob, name) => {
        const url = URL.createObjectURL(blob);
        textureLoader.load(
            url,
            (texture) => {
                texture.colorSpace = THREE.SRGBColorSpace;
                texture.anisotropy = 4;
                // 全屏播放需要能重新拿到这张图，所以保留 blob URL（不 revoke）
                addPhotoToScene(texture, name, url);
            },
            undefined,
            () => {
                console.warn(`[tree] 无法读取 ${name}`);
                URL.revokeObjectURL(url);
            }
        );
    };

    directFiles.slice(0, room).forEach((file) => loadFromBlob(file, file.name));

    // HEIC：自动转 JPEG 后再加载（并发 2 + 进度）
    const heicToLoad = heicFiles.slice(0, Math.max(0, room - directFiles.length));
    if (heicToLoad.length) {
        const note = document.getElementById('photo-note');
        if (note) note.textContent = `正在转换 HEIC → JPG：0/${heicToLoad.length}`;
        /**
         * 边转边加载（不再等 50 张全转完再一起创建 blob URL）。
         * 每转完一张立刻 loadFromBlob 并丢掉 ref → 内存里不会同时堆 50 张大图。
         */
        let ok = 0;
        convertInBatches(
            heicToLoad,
            (blob, i) => {
                if (!blob) return;
                loadFromBlob(blob, heicToLoad[i].name);
                ok++;
            },
            (done, total) => {
                if (note) note.textContent = `正在转换 HEIC → JPG：${done}/${total}`;
            },
            2
        ).then(() => {
            console.info(`[tree] HEIC 转换完成 ${ok}/${heicToLoad.length}`);
            if (note) note.textContent = ok ? `已自动转换 ${ok} 张 HEIC → JPG` : '';
            import('./ui.js')
                .then((m) => m.setStatus(`已载入 ${photoCount()} 张照片（上限 ${CONFIG.photos.maxCount}）`))
                .catch(() => {});
        });
    }
}
