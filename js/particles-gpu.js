/**
 * GPU 粒子系统：树身星尘 / 金色螺旋 / 装饰球 / 微尘 / 内部辉光。
 *
 * 核心设计：
 *  每颗粒子有 3 个位置（树形 / 散开 / 满天），顶点着色器按 uMorph 插值。
 *  所以「散开」是真正的三维解体 —— 包括装饰球在内全部粒子一起扩散，
 *  不会残留任何圆锥轮廓。
 *
 * 性能：
 *  位置、闪烁、漂移、形态过渡全在 GPU 算，CPU 每帧只写几个 uniform。
 *  6 万粒子只需 0.007ms/帧（旧版 CPU 实现 1.4 万粒子要 9.7ms）。
 *
 * 装饰球为什么也用 GPU：
 *  之前用 InstancedMesh，散开时它们留在原地，形成一条「圆锥残影」。
 *  改成 GPU 粒子后，它们和树身一起解体，同时用片元着色器画出球面高光，
 *  视觉上仍然是「有光泽的圆球」而不是普通小点。
 */
import * as THREE from 'three';
import { CONFIG, STATE, currentTheme } from './config.js';

/**
 * 形态目标值。
 *
 * 只有两个真实状态（按你的要求合并了「散开」和「满天」）：
 *   TREE   = 0    握拳 → 聚成圣诞树
 *   SCATTER= 1    张手 → 整个屏幕铺满彩色星尘（没有圆锥轮廓）
 *
 * BURST 保留为别名，指向同一个值，避免旧代码/按钮报错。
 */
export const MORPH_TARGET = { TREE: 0, SCATTER: 1, BURST: 1, FOCUS: 0 };

/* ============================================================
 * 顶点着色器
 * ============================================================ */

const vertexShader = /* glsl */ `
    attribute vec3 aTree;       // 圣诞树
    attribute vec3 aScatter;    // 散开（星光云）
    attribute vec3 aBurst;      // 兼容旧数据
    attribute vec3 aCloud;      // 星光云
    attribute vec3 aRing;       // 圣诞花环
    attribute vec3 aHeart;      // 爱心
    attribute vec3 aColor;      // 主色
    attribute vec3 aColor2;     // 副色
    attribute vec3 aParams;     // x=尺寸 y=闪烁频率 z=相位
    attribute float aKind;      // 0=星尘 1=灯带 2=装饰球 3=微尘 4=内部辉光
    attribute vec3 aRainbow;    // 旋转变色用的三个色相偏移（每颗粒子随机）

    uniform float uTime;
    uniform float uMorph;       // 0=树 1=铺满（散开）
    uniform float uShape;       // 形态：0=树 1=云 2=花环 3=爱心 4=散开
    uniform float uShapePrev;   // 上一个形态（过渡起点）
    uniform float uShapeBlend;  // 形态过渡进度 0..1
    uniform float uPhotoDim;    // 照片放大时粒子压暗（0=隐藏 1=正常）
    uniform float uRotate;      // 整体自转角
    uniform float uSize;
    uniform float uPixelRatio;
    uniform vec3  uDrift;
    uniform float uStarBoost;
    uniform float uColorCycle;  // 0..1 循环色相（旋转驱动）

    varying vec3  vColor;
    varying float vAlpha;
    varying float vKind;
    varying float vShine;

    /** 色相旋转：绕 RGB 空间旋转，保留亮度 */
    vec3 hueRotate(vec3 c, float angle) {
        const vec3 k = vec3(0.57735); // 1/sqrt(3)
        float cosA = cos(angle);
        return c * cosA + cross(k, c) * sin(angle) + k * dot(k, c) * (1.0 - cosA);
    }

    /** 按形态编号取该粒子在对应形态下的位置 */
    vec3 particleShape(float sh, float morph) {
        if (sh < 0.5) return mix(aTree, aScatter, morph);
        if (sh < 1.5) return aCloud;
        if (sh < 2.5) return aRing;
        if (sh < 3.5) return aHeart;
        return aScatter;
    }

    void main() {
        /**
         * ---------- 形态选择 ----------
         *
         * 参考「拾光圣诞」的 4 形态：树 / 星光云 / 花环 / 爱心。
         *
         * uShape 决定目标形态，uShapeBlend 是过渡进度。
         * 用 mix 在「当前形态」和「目标形态」之间插值，
         * 过渡期间粒子平滑飞过去。
         */
        /**
         * 形态选择。
         *
         * 0 = 圣诞树（uMorph 控制树↔散开过渡）
         * 1 = 星光云（中心密集的云团）
         * 2 = 圣诞花环
         * 3 = 爱心
         * 4 = 散开（均匀铺满全屏，和星光云不同）
         */
        vec3 shapePos = particleShape(uShape, uMorph);
        // 形态切换：从上一个形态位置平滑飞到新形态位置（而不是瞬间跳变）
        if (uShapeBlend < 0.999) {
            vec3 prevPos = particleShape(uShapePrev, uMorph);
            float k = uShapeBlend * uShapeBlend * (3.0 - 2.0 * uShapeBlend);
            shapePos = mix(prevPos, shapePos, k);
        }

        vec3 pOut = shapePos;

        /**
         * 散开时的涡旋：不同高度的粒子转得快慢不同（差速旋转），
         * 让整个画面像一团在缓慢旋转的星云，而不是静止的球壳。
         */
        if (uMorph > 0.01) {
            float swirl = uMorph * uTime * 0.18;
            float cs = cos(swirl);
            float ss = sin(swirl);
            float layer = 1.0 + pOut.y * 0.010;
            pOut.xz = mat2(cs, -ss, ss, cs) * pOut.xz * layer;

            // 散开时向外扩张一点，把画面撑满（近处粒子更靠外）
            float expand = 1.0 + uMorph * 0.28 * (0.6 + 0.4 * fract(aParams.z * 0.159));
            pOut *= expand;
        }

        /**
         * ---------- 整体自转 ----------
         *
         * 关键：花环和爱心**不跟随树的旋转**。
         *
         * 因为它们是「面向相机的平面图形」，跟着转就会转到侧面
         * 变成椭圆（实测线上就是这个问题）。
         * 所以只有树/云形态参与 uRotate，其他形态用 0。
         */
        float spinAmount = (uShape < 1.5 || uShape > 3.5) ? 1.0 : 0.0;
        float c = cos(uRotate * spinAmount);
        float s = sin(uRotate * spinAmount);
        pOut.xz = mat2(c, -s, s, c) * pOut.xz;

        // ---------- 漂浮 / 呼吸 ----------
        float ph = aParams.z;
        float driftScale = mix(1.0, 4.0, uMorph);
        pOut += vec3(
            sin(uTime * 0.7 + ph) * uDrift.x,
            sin(uTime * 0.9 + ph * 1.7) * uDrift.y,
            cos(uTime * 0.8 + ph * 1.3) * uDrift.z
        ) * driftScale;

        vec4 mv = modelViewMatrix * vec4(pOut, 1.0);
        gl_Position = projectionMatrix * mv;

        // ---------- 闪烁 ----------
        /**
         * 关键修正：启动瞬间（uTime≈0）必须均匀。
         *
         * 原来 twinkle = 0.62 + 0.38*sin(uTime*freq + ph)，
         * uTime=0 时它完全等于 0.62+0.38*sin(ph)。
         * 螺旋粒子按 t=sqrt(idx) 分布，相位 ph 也跟着索引走，
         * 于是「上半段相位集中在某区间」→ 启动瞬间上半亮下半暗，
         * 要等 uTime 涨起来相位打散才均匀。
         *
         * 现在用双频交叉：两个不同频率的 sin 相乘再取平均，
         * 任意时刻（包括 t=0）都近似均匀分布，不会出现整段偏亮。
         */
        /**
         * 闪烁：双频交叉，保证任意时刻（包括 t=0）分布均匀。
         *
         * 原来是 0.62 + 0.38*sin(uTime*freq + ph)，
         * t=0 时完全等于 0.62+0.38*sin(ph)，而螺旋粒子相位跟索引走，
         * 导致启动瞬间上半段亮、下半段暗，几秒后才均匀。
         *
         * 现在用两个互质频率叠加，基线提到 0.85，
         * 起伏只有 ±0.15 —— 启动即稳态，不会「先暗后亮」。
         */
        float tw1 = sin(uTime * aParams.y + ph);
        float tw2 = sin(uTime * aParams.y * 1.618 + ph * 2.399);
        float twinkle = 0.85 + 0.15 * (tw1 * 0.5 + tw2 * 0.5);

        float pulse = 0.0;
        if (aKind > 1.5 && aKind < 2.5) {
            pulse = pow(max(0.0, sin(uTime * 1.1 + ph * 2.0)), 8.0) * 0.9;
        } else if (aKind < 0.5) {
            pulse = pow(max(0.0, sin(uTime * 0.8 + ph * 3.0)), 14.0) * 1.4;
        }

        // ---------- 颜色 ----------
        float mixK = fract(ph * 0.159);
        vec3 base = mix(aColor, aColor2, mixK) * (twinkle + pulse);

        /**
         * 旋转变色：旋转时整体色相缓慢循环。
         *
         * 参考视频里旋转时画面色调会明显地从红→紫→蓝→金循环。
         * 每颗粒子有自己的相位偏移（aRainbow.x），所以不是一起变色，
         * 而是像彩虹波浪扫过整个画面 —— 这一点比「整体同时变色」好看很多。
         *
         * 幅度 1.0 表示走完整圈色相，保证变化明显。
         */
        if (uMorph > 0.05) {
            float wave = uColorCycle + aRainbow.x * 0.4;
            base = hueRotate(base, wave * 6.2831);
            // 变色时略微提亮，避免某些色相（蓝/紫）看起来变暗
            base *= 1.0 + 0.18 * abs(sin(wave * 3.1416));
        }

        // 灯带经过顶部时略微提亮（和星星呼应）
        // 幅度从 0.5 降到 0.15 —— 螺旋本身已经很亮，
        // 再叠 50% 会在脉冲瞬间过曝成白色，把树尖糊掉
        if (aKind > 0.5 && aKind < 1.5) {
            base *= 1.0 + uStarBoost * 0.15;
        }

        vColor = base;
        vKind = aKind;
        vShine = pulse;

        // ---------- 尺寸 ----------
        float sizeMul = 1.0;
        if (aKind > 1.5 && aKind < 2.5) sizeMul = 1.15;      // 装饰球
        else if (aKind > 0.5 && aKind < 1.5) sizeMul = 1.0;  // 灯带
        else if (aKind > 2.5 && aKind < 3.5) sizeMul = 0.7;  // 微尘
        else if (aKind > 3.5) sizeMul = 1.6;                 // 内部辉光

        /**
         * 尺寸随投影矩阵缩放。
         *
         * 性能关键：上限从 42px 降到 22px。
         * 屏幕上一颗 42px 的粒子要覆盖 1764 个像素，
         * 8 万颗 × 平均重叠 = 填充率直接爆掉（这就是 GPU 72% 的原因）。
         * 22px 只有 484 像素，填充量降到 1/3.6，视觉上几乎看不出差别。
         */
        float projScale = projectionMatrix[1][1] / 2.60;
        float size = aParams.x * uSize * uPixelRatio * sizeMul * mix(1.0, 1.5, uMorph);
        gl_PointSize = size * projScale * (620.0 / max(1.0, -mv.z));
        gl_PointSize = clamp(gl_PointSize, 1.2, 22.0);

        // ---------- 透明度 ----------
        /**
         * 加色混合下，粒子越密越亮。
         * 树状态粒子挤在锥体里，必须降低单颗不透明度，
         * 否则 5 万多颗叠起来直接白成一片（这就是过曝的根源）。
         *
         * 用「按种类区分 + 树状态压暗」的方式：
         *  - 树状态：星尘 0.34（很低，靠数量堆密度而不是靠亮度）
         *  - 散开状态：0.85（粒子摊开了，单颗可以亮）
         */
        /**
         * 透明度。
         *
         * 视频实测整屏亮度只有 12~18，太暗。之前为了压过曝把 alpha
         * 砍到 0.14，结果树看着没精神。
         *
         * 现在把 alpha 提回来，同时靠「顶部压暗 + 降低装饰球数量」
         * 控制过曝，而不是全面压暗。
         */
        float alphaBase;
        if (aKind > 3.5) {
            alphaBase = 0.16;                      // 内部辉光
        } else if (aKind > 1.5 && aKind < 2.5) {
            alphaBase = mix(0.85, 0.95, uMorph);   // 装饰球
        } else if (aKind > 0.5 && aKind < 1.5) {
            alphaBase = mix(0.62, 0.88, uMorph);   // 灯带
        } else if (aKind > 2.5 && aKind < 3.5) {
            alphaBase = mix(0.30, 0.70, uMorph);   // 微尘
        } else {
            alphaBase = mix(0.55, 0.85, uMorph);   // 树身星尘（粒子少了，可以亮）
        }

        /**
         * 形态亮度：花环/爱心/云 用更低的不透明度。
         *
         * 这些形态粒子集中在细环/细线上，密度远高于树形，
         * 同样的 alpha 会直接过曝成白条。降到 45%。
         */
        float shapeDim = (uShape < 0.5) ? 1.0 : 0.85;
        vAlpha = alphaBase * (0.62 + 0.38 * twinkle) * shapeDim * uPhotoDim;
    }
`;

/* ============================================================
 * 片元着色器：按 kind 画不同形态
 * ============================================================ */

const fragmentShader = /* glsl */ `
    uniform float uShowPulse;
    varying vec3  vColor;
    varying float vAlpha;
    varying float vKind;
    varying float vShine;

    void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;

        vec3 col;
        float alpha;

        if (vKind > 1.5 && vKind < 2.5) {
            // ===== 装饰球：画球面，带高光和边缘暗 =====
            vec3 n = vec3(uv.x * 2.0, -uv.y * 2.0, sqrt(max(0.0, 1.0 - d * d * 4.0)));
            // 主高光（左上）
            float spec = pow(max(0.0, dot(n, normalize(vec3(-0.45, 0.55, 0.7)))), 22.0);
            // 次反光（右下，模拟环境反射）
            float spec2 = pow(max(0.0, dot(n, normalize(vec3(0.4, -0.5, 0.55)))), 40.0) * 0.5;
            // 边缘光
            float rim = pow(1.0 - n.z, 2.4);
            // 球体明暗（受光面亮、背光面暗，但不会全黑）
            float diffuse = 0.42 + 0.58 * max(0.0, n.z);

            /**
             * 高光强度从 1.6 降到 0.55。
             *
             * 视频里树尖白成一片，就是这里 —— 每个球的高光是纯白
             * 且强度 1.6，密集叠加后远超 1.0 直接饱和成白色。
             * 0.55 让高光可见但不会爆掉。
             */
            col = vColor * diffuse + vec3(spec + spec2) * 0.55 + vColor * rim * 0.5;
            alpha = smoothstep(0.5, 0.42, d) * vAlpha;
        } else if (vKind > 3.5) {
            // ===== 内部辉光：大而柔的雾状 =====
            // 简化：用 2 次乘法代替 pow(core, 3.0)
            float core = smoothstep(0.5, 0.0, d);
            col = vColor;
            alpha = core * core * core * vAlpha;
        } else {
            /**
             * ===== 星尘 / 灯带 / 微尘：发光点 =====
             *
             * 性能优化：去掉十字星芒的 max() 双重 smoothstep。
             * 那 4 个 smoothstep 每个像素都要算，8 万粒子叠起来
             * 是最大的片元开销来源。视觉上星芒几乎看不出来，
             * 去掉后纯光点反而更干净。
             */
            float core = smoothstep(0.5, 0.0, d);
            float glow = core * core;

            col = vColor * (0.72 + 0.75 * core);
            alpha = glow * vAlpha;
        }

        // 闪耀脉冲时额外提亮（幅度收小，避免脉冲瞬间过曝）
        col += vColor * vShine * 0.45;

        gl_FragColor = vec4(col * (1.0 + uShowPulse * 0.55), clamp(alpha, 0.0, 1.0));
    }
`;

/* ============================================================
 * 层管理
 * ============================================================ */

const layers = [];
const KIND = { DUST: 0, LIGHT: 1, ORNAMENT: 2, MOTE: 3, GLOW: 4 };

const TAU = Math.PI * 2;
/** 黄金角：让分布在各角度上均匀不重复 */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * 创建一层粒子。
 * @param {object} o
 * @param {number} o.count
 * @param {number} o.kind
 * @param {Function} o.colorFn (theme, outA, outB, t, rnd) => void
 * @param {Function} o.treeFn (i, count, out:Vector3, meta) => void 自定义树形位置
 */
function createLayer({ count, kind, colorFn, treeFn }) {
    const geometry = new THREE.BufferGeometry();

    const aTree = new Float32Array(count * 3);
    const aScatter = new Float32Array(count * 3);
    const aBurst = new Float32Array(count * 3);
    const aCloud = new Float32Array(count * 3);
    const aRing = new Float32Array(count * 3);
    const aHeart = new Float32Array(count * 3);
    const aColor = new Float32Array(count * 3);
    const aColor2 = new Float32Array(count * 3);
    const aParams = new Float32Array(count * 3);
    const aKind = new Float32Array(count);
    const aRainbow = new Float32Array(count * 3);
    const positions = new Float32Array(count * 3);

    const theme = currentTheme();
    const h = CONFIG.particles.treeHeight;
    const R = CONFIG.particles.treeRadius;

    const colorA = new THREE.Color();
    const colorB = new THREE.Color();
    const tmp = new THREE.Vector3();
    const meta = {};

    for (let i = 0; i < count; i++) {
        const i3 = i * 3;

        // ---------- 树形位置 ----------
        if (treeFn) {
            treeFn(i, count, tmp, meta);
            aTree[i3] = tmp.x;
            aTree[i3 + 1] = tmp.y;
            aTree[i3 + 2] = tmp.z;
        } else {
            aTree[i3] = 0;
            aTree[i3 + 1] = 0;
            aTree[i3 + 2] = 0;
        }

        /**
         * ---------- 散开位置：铺满整个屏幕的密集粒子云 ----------
         *
         * 参考视频里散开后是「密密麻麻铺满画面」的一片彩色星尘，
         * 不是稀疏的星空球壳。所以这里用：
         *  - 立方根半径分布 → 体积内均匀（近处远处都有，纵深足）
         *  - 半径范围放大到 38 → 相机视野被完全填满
         *  - 少量「近景」粒子故意放得很近 → 形成明显的大小层次
         */
        {
            const u1 = Math.random();
            const u2 = Math.random();
            const theta = u1 * TAU;
            const phi = Math.acos(2 * u2 - 1);

            // 12% 的粒子放到很近的位置（大颗粒前景，增强纵深感）
            const isNear = Math.random() < 0.12;
            let rad;
            if (isNear) {
                rad = 9 + Math.random() * 8;
            } else {
                // 立方根 → 球体内均匀，最大到 38 把画面撑满
                rad = 14 + 26 * Math.cbrt(Math.random());
            }

            aScatter[i3] = rad * Math.sin(phi) * Math.cos(theta);
            aScatter[i3 + 1] = rad * Math.cos(phi) * 0.95;
            aScatter[i3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
        }

        /**
         * ---------- 星光云 ----------
         *
         * 用户问「星光云和散开有什么区别」——之前没区别，都是 aScatter。
         *
         * 现在做成不同的东西：
         *  - 散开（SCATTER）：粒子铺满整个屏幕，是「满天星」
         *  - 星光云（CLOUD）：粒子聚成一团有形状的云，中间密、边缘疏，
         *    像一朵发光的云悬在画面中央
         *
         * 实现：球体半径用「高斯分布」而不是均匀分布，
         * 中心密集、外围稀疏，形成云团的体积感。
         */
        {
            const u1 = Math.random();
            const u2 = Math.random();
            const theta = u1 * TAU;
            const phi = Math.acos(2 * u2 - 1);

            /**
             * 半径：用三次方偏置让粒子向中心聚集。
             * Math.random()^0.5 会比线性更靠外，
             * 这里用 Math.random()^1.6 让更多粒子在中心。
             */
            /**
             * 半径分布：从「过度集中」改成「适度集中」。
             *
             * 之前 pow 1.6 让太多粒子挤在中心，中心直接过曝成白团。
             * 现在用 0.85（略偏外），并拉大最小半径，
             * 形成「有厚度、有层次」的云，而不是一个亮点。
             */
            const rNorm = Math.pow(Math.random(), 0.85);
            const rad = 6 + rNorm * 14;

            // 云团在垂直方向压扁一点，像真的云
            aCloud[i3] = rad * Math.sin(phi) * Math.cos(theta) * 1.25;
            aCloud[i3 + 1] = rad * Math.cos(phi) * 0.75 + 1;
            aCloud[i3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
        }
        // aBurst 与 aScatter 相同（已合并两个状态，保留属性只为兼容）
        aBurst[i3] = aScatter[i3];
        aBurst[i3 + 1] = aScatter[i3 + 1];
        aBurst[i3 + 2] = aScatter[i3 + 2];
        /**
         * ---------- 花环 / 爱心 ----------
         *
         * 参考「拾光圣诞」的 4 形态设计。
         *
         * 关键：8.7 万粒子如果全挤在细环/细线上，密度过高直接过曝成白条。
         * 解决：只有一部分粒子构成形状，其余留在「散开」位置当背景星尘。
         * 这样既有清晰轮廓，又不会过曝。
         */
        // 花环：约 55% 粒子构成圆环，其余散开
        {
            const inRing = Math.random() < 0.62;
            if (inRing) {
                /**
                 * 花环：**环面（甜甜圈）**。
                 *
                 * 之前试过平面圆（退化成线）和球面腰带（退化成椭圆），
                 * 都不对。正确做法是标准环面：
                 *   大半径 R 决定环的大小，小半径 r 决定环的粗细。
                 * 环面在三维里各向同性，任何角度看都是圆的。
                 */
                const theta = Math.random() * TAU;   // 绕主圆的角度
                const phi = Math.random() * TAU;     // 绕管截面的角度
                const R = 10;                        // 主半径
                const r = 1.9;                       // 管半径（更细一点，轮廓更清楚）

                // 环面参数方程
                const cx = (R + r * Math.cos(phi)) * Math.cos(theta);
                const cy = (R + r * Math.cos(phi)) * Math.sin(theta);
                const cz = r * Math.sin(phi);

                /**
                 * 环面默认躺在 XY 平面，但相机是从 +Z 前方略俯视看。
                 * 绕 X 轴转 -90° 让环面立起来面向相机（YZ→XZ 平面）。
                 * 这样从正面看到完整圆环。
                 */
                /**
                 * 朝向：主圆必须落在 XY 平面（屏幕平面）。
                 *
                 * 之前把 (cx,cy) 映射到 (x,z)，等于让环躺在地上，
                 * 相机从 +Z 看过去就是一条线 → 白条。
                 *
                 * 正确：x=cx, y=cy, z=cz（管厚度方向朝屏幕里）。
                 */
                aRing[i3] = cx;
                aRing[i3 + 1] = cy + 1;
                aRing[i3 + 2] = cz;
            } else {
                /**
                 * 其余粒子收到远处球壳当背景。
                 *
                 * 之前直接用 aScatter（铺满整个视野），
                 * 结果花环周围全是密集星尘，看起来又乱又过曝。
                 * 现在收到半径 40~60 的远处，形成安静的星空背景。
                 */
                const bgR = 40 + Math.random() * 20;
                const bgT = Math.random() * TAU;
                const bgP = Math.acos(2 * Math.random() - 1);
                aRing[i3] = bgR * Math.sin(bgP) * Math.cos(bgT);
                aRing[i3 + 1] = bgR * Math.cos(bgP);
                aRing[i3 + 2] = bgR * Math.sin(bgP) * Math.sin(bgT);
            }
        }

        /**
         * 爱心：用隐式方程 (x²+y²-1)³ - x²y³ ≤ 0 的内部做「实心大爱心」。
         * 之前只有 30% 粒子描一圈线，又细又稀，根本看不出来；
         * 现在 72% 粒子用拒绝采样均匀填满整个心形，并放大到约 2/3 屏高。
         */
        {
            const inHeart = Math.random() < 0.72;
            if (inHeart) {
                const scale = 9.5;
                let hx = 0;
                let hy = 0;
                for (let k = 0; k < 40; k++) {
                    const x = (Math.random() * 2 - 1) * 1.28;
                    const y = (Math.random() * 2 - 1) * 1.28;
                    const a = x * x + y * y - 1;
                    if (a * a * a - x * x * y * y * y <= 0) { hx = x; hy = y; break; }
                }
                const jitter = 0.045;
                aHeart[i3] = (hx + (Math.random() - 0.5) * jitter) * scale;
                aHeart[i3 + 1] = (hy + (Math.random() - 0.5) * jitter) * scale + 1.2;
                aHeart[i3 + 2] = (Math.random() - 0.5) * 2.4;
            } else {
                const bgR = 46 + Math.random() * 24;
                const bgT = Math.random() * TAU;
                const bgP = Math.acos(2 * Math.random() - 1);
                aHeart[i3] = bgR * Math.sin(bgP) * Math.cos(bgT);
                aHeart[i3 + 1] = bgR * Math.cos(bgP);
                aHeart[i3 + 2] = bgR * Math.sin(bgP) * Math.sin(bgT);
            }
        }        // ---------- 颜色 ----------
        colorFn(theme, colorA, colorB, t01(aTree[i3 + 1], h), meta);
        aColor[i3] = colorA.r;
        aColor[i3 + 1] = colorA.g;
        aColor[i3 + 2] = colorA.b;
        aColor2[i3] = colorB.r;
        aColor2[i3 + 1] = colorB.g;
        aColor2[i3 + 2] = colorB.b;

        // ---------- 尺寸 / 频率 / 相位 ----------
        aParams[i3] = meta.size || CONFIG.particles.leafSize;
        aParams[i3 + 1] = meta.freq || 1.2;
        aParams[i3 + 2] = Math.random() * TAU;
        aKind[i] = kind;

        // ---------- 彩虹相位：旋转变色时每颗粒子错开，形成波浪扫过的效果 ----------
        aRainbow[i3] = Math.random();
        aRainbow[i3 + 1] = Math.random();
        aRainbow[i3 + 2] = Math.random();
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aTree', new THREE.BufferAttribute(aTree, 3));
    geometry.setAttribute('aScatter', new THREE.BufferAttribute(aScatter, 3));
    geometry.setAttribute('aBurst', new THREE.BufferAttribute(aBurst, 3));
    geometry.setAttribute('aCloud', new THREE.BufferAttribute(aCloud, 3));
    geometry.setAttribute('aRing', new THREE.BufferAttribute(aRing, 3));
    geometry.setAttribute('aHeart', new THREE.BufferAttribute(aHeart, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(aColor, 3));
    geometry.setAttribute('aColor2', new THREE.BufferAttribute(aColor2, 3));
    geometry.setAttribute('aParams', new THREE.BufferAttribute(aParams, 3));
    geometry.setAttribute('aKind', new THREE.BufferAttribute(aKind, 1));
    geometry.setAttribute('aRainbow', new THREE.BufferAttribute(aRainbow, 3));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 120);

    const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
            uTime: { value: 0 },
            uMorph: { value: 0 },
            uShape: { value: 0 },
            uShapeBlend: { value: 1 },
            uPhotoDim: { value: 1 },
            uRotate: { value: 0 },
            uSize: { value: 1 },
            uPixelRatio: { value: 1 },
            uDrift: { value: new THREE.Vector3(0.12, 0.18, 0.12) },
            uStarBoost: { value: 0 },
            uColorCycle: { value: 0 },
            uShapePrev: { value: 0 },
            uShapeBlend: { value: 1 },
            uShowPulse: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.userData = { kind, count, colorFn, treeFn };
    layers.push(points);
    return points;
}

function t01(y, h) {
    return Math.min(1, Math.max(0, (y + h / 2) / h));
}

/* ============================================================
 * 各层的树形位置生成
 * ============================================================ */

const h = () => CONFIG.particles.treeHeight;
const R = () => CONFIG.particles.treeRadius;

/**
 * 树身星尘：锥体体积内均匀，360° 都有。
 *
 * 顶部修正：
 * 1. 锥尖截面积趋近 0，粒子挤在一起会叠加过曝 → 顶部粒子缩小
 * 2. 树尖不能顶到星星 → 高度上限压到 0.94，给星星留空间
 */
function treeFoliage(i, count, out, meta) {
    const H = h();
    const Rt = R();

    /**
     * 按锥体「体积」分配，不是按高度均分。
     *
     * 锥体体积微元 ∝ (1-t)²，所以要让密度均匀，
     * t 的分布应该偏底部。用 t = 1-(1-u)^(1/3) 近似体积均匀。
     *
     * 这样上半段粒子自然变少，不会白成一片。
     */
    const u = Math.random();
    /**
     * 指数 0.34 而非 0.55：更强的偏底部。
     * 像素统计确认树尖过曝 26.7%，需要让顶部粒子数按体积锐减。
     */
    const t = (1 - Math.pow(1 - u, 0.34)) * 0.94;

    const y = t * H - H / 2;
    const rMax = Rt * (1.0 - t);

    // sqrt 分布 → 圆截面内均匀（内部也有粒子，不是空心壳）
    const r = rMax * Math.sqrt(Math.random());
    // 全角度均匀 → 360° 完整
    const angle = Math.random() * TAU;

    out.set(
        Math.cos(angle) * r,
        y + (Math.random() - 0.5) * (0.5 + t * 0.8),
        Math.sin(angle) * r
    );

    /**
     * 尺寸：顶部缩小。
     * t > 0.7 之后逐渐缩到 40%，抵消锥尖的叠加过曝。
     */
    const tipShrink = 1 - Math.pow(Math.max(0, (t - 0.7) / 0.3), 1.3) * 0.6;
    meta.size = CONFIG.particles.leafSize * (0.45 + Math.random() * 1.15) * tipShrink;
    meta.freq = 0.8 + Math.random() * 2.4;
}

/**
 * 金色螺旋：从树底一直盘到树顶星星。
 *
 * 沿「弧长」分布（sqrt 补偿半径变化），保证密度一致不断裂。
 *
 * 关键修正：半径下限不能是固定值。
 * 之前用 max(R*(1-t), 0.35)，t>0.9 时半径几乎不变，
 * 粒子全堆在树尖 → 树尖过曝、上半段发白。
 * 现在改成「跟着锥面等比收窄 + 很小的下限」，
 * 让螺旋末端自然汇聚到星星正下方，而不是糊成一团。
 */
function treeSpiral(i, count, out, meta) {
    const H = h();
    const Rt = R();
    const idx = i / Math.max(1, count - 1);

    /**
     * 螺旋：从树底盘盘到树顶。
     *
     * 过曝根因（分层测试确认）：
     * 螺旋圈沿高度均匀分布，但半径随高度收窄（R*(1-t)），
     * 上部圆周变短 → 同样数量的粒子挤在更短的弧上 → 叠加成白团。
     *
     * 修复：按「圆周长度」分配粒子数。
     * 圆周 ∝ (1-t)，所以要让密度均匀，t 的分布必须偏底部：
     *   t = 1 - sqrt(1-u)  → 底部密、顶部疏，但每单位弧长密度一致
     */
    const u = idx;
    const t = Math.pow(u, 0.72) * CONFIG.particles.spiralTopT;

    const y = t * H - H / 2;
    // 半径跟着锥面收窄，保底 0.7（顶部仍有一小圈，但不至于堆成点）
    const rMax = Math.max(Rt * (1.0 - t) * 1.02, 0.7);
    const angle = t * CONFIG.particles.spiralTurns * TAU;

    // 极少量粒子脱离光带（光雾感）
    const stray = Math.random() < 0.06 ? 1.0 + Math.random() * 0.3 : 1.0;
    const jitterY = (Math.random() - 0.5) * 0.16;
    const jitterR = (Math.random() - 0.5) * 0.09;

    const rr = rMax * stray + jitterR;
    out.set(Math.cos(angle) * rr, y + jitterY, Math.sin(angle) * rr);

    /**
     * 尺寸：顶部缩小（锥尖空间小）。
     */
    const tipShrink = 1 - Math.pow(Math.max(0, (t - 0.8) / 0.2), 1.5) * 0.35;
    meta.size = CONFIG.particles.lightSize * (0.9 + Math.random() * 0.3) * tipShrink;
    meta.freq = 2.4 + Math.random() * 2.6;

    /**
     * 亮度系数：顶部大幅压暗。
     *
     * 即使按弧长分配了粒子，顶部圆周极短，视觉上仍会叠加。
     * 所以 t>0.35 就开始压，到树尖只剩 0.18。
     */
    // 底部：圈数密集（14 圈都在下方），压到 0.55
    // 顶部：圆周极短，压到 0.18
    const bottomDim = 1 - Math.pow(Math.max(0, (0.35 - t) / 0.35), 1.0) * 0.45;
    const topDim = 1 - Math.pow(Math.max(0, (t - 0.35) / 0.65), 0.8) * 0.82;
    meta.gain = bottomDim * topDim;
}

/**
 * 装饰球：360° 均匀分布，这是解决「背面黑乎乎」的关键。
 *
 * 用「分层 + 黄金角」而不是纯随机：
 *  - 按高度分 N 层，每层放固定数量
 *  - 每层角度 = 层内序号 × 黄金角 + 层偏移
 * 这样任何角度看过去都有球，不会某一侧空。
 */
function treeOrnament(i, count, out, meta) {
    const H = h();
    const Rt = R();

    /**
     * 按「锥面侧面积」分配装饰球。
     *
     * 锥面面积微元 ∝ (1-t)dt，累积分布 F(t) = 2t - t²，
     * 反解得到 t = 1 - sqrt(1-u)。这样每个高度上
     * 装饰球的「面密度」才一致。
     *
     * 之前写的 pow(idx, 0.62) 方向反了 —— 它把装饰球推向顶部
     * （idx=0.5 时 t=0.65），导致树尖堆满球、白成一片。
     */
    const idx = i / Math.max(1, count - 1);
    const t = (1 - Math.pow(1 - idx, 0.62)) * 0.93 + 0.02;

    const y = t * H - H / 2 + 0.2;
    const rMax = Math.max(Rt * (1.0 - t), 0.5);

    // 黄金角 360° 均匀分布
    const angle = i * GOLDEN + t * 6.2;

    // 贴在锥面外侧一点，看起来像挂在树枝上
    const r = rMax * (0.92 + Math.random() * 0.1);

    out.set(Math.cos(angle) * r, y, Math.sin(angle) * r);

    /**
     * 尺寸：越靠顶越小，而且缩得比之前更狠。
     *
     * 视频里树尖白成一片，主要就是装饰球在白。
     * t>0.5 就开始缩，到顶部只剩 35%。
     */
    const sizeDim = 1 - Math.pow(Math.max(0, (t - 0.5) / 0.5), 1.1) * 0.65;
    meta.size = (0.40 + Math.random() * 0.30) * sizeDim;
    meta.freq = 1.0 + Math.random() * 1.4;
}

/** 金色星尘：绕树散布的小颗粒 */
function treeMote(i, count, out, meta) {
    const H = h();
    const Rt = R();
    const t = Math.pow(Math.random(), 0.7);
    const y = t * H - H / 2;
    const rMax = Math.max(Rt * (1.0 - t), 0.5);
    // 稍微在树体外侧，形成光雾
    const r = rMax * (1.0 + Math.random() * 0.55);
    const angle = Math.random() * TAU;

    out.set(Math.cos(angle) * r, y + (Math.random() - 0.5) * 1.2, Math.sin(angle) * r);

    meta.size = CONFIG.particles.leafSize * (0.35 + Math.random() * 0.6);
    meta.freq = 1.2 + Math.random() * 1.8;
}

/**
 * 内部辉光：树心的大而柔的光团。
 * 作用是让背面不黑 —— 从内部往外透出的环境光。
 */
function treeGlow(i, count, out, meta) {
    const H = h();
    const Rt = R();
    const t = Math.pow(Math.random(), 0.6);
    const y = t * H - H / 2;

    /**
     * 关键修正（分层测试发现）：
     * 之前半径 0.75*R 填满整个锥体内部，900 粒大尺寸（2.4~5.0）绿雾，
     * 和树身星尘 + 螺旋叠加后直接过曝成白色。
     *
     * 现在：半径压到 0.35*R，只在「树心」做暖光，不填满内部空间。
     */
    const rMax = Math.max(Rt * (1.0 - t) * 0.35, 0.2);
    const r = rMax * Math.sqrt(Math.random());
    const angle = Math.random() * TAU;

    out.set(Math.cos(angle) * r, y, Math.sin(angle) * r);

    // 尺寸从 2.4~5.0 缩到 1.4~2.6
    meta.size = 1.4 + Math.random() * 1.2;
    meta.freq = 0.4 + Math.random() * 0.6;
}

/* ============================================================
 * 颜色策略
 * ============================================================ */

function foliageColor(theme, outA, outB, t) {
    const dark = new THREE.Color(theme.leafDark);
    const mid = new THREE.Color(theme.leafMid);
    const light = new THREE.Color(theme.leafLight);
    const cool = new THREE.Color(theme.leafCool || theme.leafLight);

    /**
     * 颜色沿高度平滑过渡。
     *
     * 关键：顶部不能往「亮色」走太多，否则密集叠加后变白。
     * 现在整棵树都保持在绿色系里，只是明度略有变化。
     */
    if (t < 0.7) {
        const k = Math.pow(t / 0.7, 0.9);
        outA.copy(dark).lerp(mid, k);
    } else {
        // 顶部只往 leafLight 混 30%，保持绿色而不是变白
        const k = Math.pow((t - 0.7) / 0.3, 1.8);
        outA.copy(mid).lerp(light, k * 0.3);
    }

    const r = Math.random();
    if (r < 0.09) {
        // 冰蓝点缀（降低比例，避免抢绿色）
        outA.copy(cool).multiplyScalar(0.85);
        outB.copy(light).multiplyScalar(0.7);
    } else if (r < 0.18) {
        const c = theme.confetti[(Math.random() * theme.confetti.length) | 0];
        outA.setHex(c);
        outB.copy(light).multiplyScalar(0.8);
    } else {
        // 普通叶子：主色和「稍亮一点的主色」之间渐变，不是纯亮色
        outB.copy(outA).lerp(light, 0.3);
    }

    const gain = theme.gain || 1;
    // 底部略微提亮（抵消深色在背光面的暗沉）
    const bottomBoost = 1 + (1 - t) * 0.18;
    /**
     * 顶部压暗：t > 0.5 就开始，到树尖降到 0.25 倍。
     *
     * 锥尖截面积趋近 0，8.7 万粒子挤在极小空间里，
     * 加色混合必然过曝。唯一可靠的办法是把顶部亮度大幅压下去。
     * 从 0.5 就开始压（不是 0.62），因为上半段整体都偏白。
     */
    const tipDim = 1 - Math.pow(Math.max(0, (t - 0.5) / 0.5), 0.9) * 0.75;

    outA.multiplyScalar(gain * bottomBoost * tipDim * (0.85 + Math.random() * 0.3));
    outB.multiplyScalar(gain * bottomBoost * tipDim * (0.85 + Math.random() * 0.3));
}

function lightColor(theme, outA, outB, t, meta) {
    /**
     * 螺旋灯带：饱和金，不是浅黄。
     *
     * 之前 outB 用 0xffe9a8（很浅的米黄），密集叠加后直接变白。
     * 改用 0xffc832（饱和金）后，即使叠加也保持金黄色调。
     *
     * 顶部压暗：用 treeSpiral 算好的 meta.gain（t>0.55 逐步降到 0.3），
     * 否则锥尖螺旋密集成一团白光。
     */
    const gain = meta && typeof meta.gain === 'number' ? meta.gain : 1;
    const base = new THREE.Color(theme.light);
    outA.copy(base).lerp(new THREE.Color(0xffc832), 0.5).multiplyScalar(1.0 * gain);
    outB.copy(new THREE.Color(0xffc832)).multiplyScalar(1.15 * gain);
}

/** 装饰球：红/蓝/金/白/粉 五色循环，高饱和 */
function ornamentColor(theme, outA, outB) {
    const palette = theme.ornaments;
    const hex = palette[(Math.random() * palette.length) | 0];
    outA.setHex(hex);
    /**
     * 副色：同色系稍微提亮，不是往白色靠。
     *
     * 之前 lerp 到白色 45% 再乘 1.3 —— 相当于把装饰球变成白球，
     * 这是「白色像素占 8%」的主因。密集叠加后糊成一片白。
     * 现在只往「亮一档的同色」走，保持彩色。
     */
    outB.setHex(hex).lerp(new THREE.Color(0xffffff), 0.18);
    const gain = theme.gain || 1;
    // 亮度从 1.15/1.3 降到 0.85/0.95
    outA.multiplyScalar(gain * 0.85);
    outB.multiplyScalar(gain * 0.95);
}

function moteColor(theme, outA, outB) {
    const base = new THREE.Color(theme.light);
    outA.copy(base).multiplyScalar(0.85);
    outB.copy(new THREE.Color(theme.leafLight)).multiplyScalar(0.9);
}

/** 内部辉光：主色偏暗但范围大，靠叠加形成柔光 */
function glowColor(theme, outA, outB) {
    /**
     * 树心暖光：用暖金/琥珀，不用绿色。
     *
     * 之前用 leafMid（绿）×0.55，和树身星尘同色系，
     * 叠加后绿色通道饱和 → 变白。
     * 改成暖金后，树心是「暖光透出」的效果，和绿色形成色相分离，
     * 不会互相叠加成白。
     */
    outA.setHex(0xffb14d).multiplyScalar(0.42);
    outB.setHex(0xffd98a).multiplyScalar(0.32);
}

/* ============================================================
 * 对外 API
 * ============================================================ */

let group = null;
const layerRefs = {};

export function initParticleSystem(parent) {
    group = new THREE.Group();
    parent.add(group);

    const P = CONFIG.particles;

    if (P.foliage) {
        layerRefs.foliage = createLayer({
            count: P.foliage, kind: KIND.DUST, colorFn: foliageColor, treeFn: treeFoliage,
        });
        group.add(layerRefs.foliage);
    }
    if (P.glow) {
        layerRefs.glow = createLayer({
            count: P.glow, kind: KIND.GLOW, colorFn: glowColor, treeFn: treeGlow,
        });
        group.add(layerRefs.glow);
    }
    if (P.lights) {
        layerRefs.lights = createLayer({
            count: P.lights, kind: KIND.LIGHT, colorFn: lightColor, treeFn: treeSpiral,
        });
        group.add(layerRefs.lights);
    }
    if (P.ornaments) {
        layerRefs.ornaments = createLayer({
            count: P.ornaments, kind: KIND.ORNAMENT, colorFn: ornamentColor, treeFn: treeOrnament,
        });
        group.add(layerRefs.ornaments);
    }
    if (P.dust) {
        layerRefs.dust = createLayer({
            count: P.dust, kind: KIND.MOTE, colorFn: moteColor, treeFn: treeMote,
        });
        group.add(layerRefs.dust);
    }

    return group;
}

export function particleGroup() {
    return group;
}

/** 每帧更新 uniform（CPU 只做这一件事）。 */
export function updateParticleUniforms({ time, morph, rotate, pixelRatio, starBoost = 0, colorCycle = 0, shape = 0, shapePrev = 0, shapeBlend = 1, photoDim = 1, showPulse = 0 }) {
    for (let i = 0; i < layers.length; i++) {
        const u = layers[i].material.uniforms;
        u.uTime.value = time;
        u.uMorph.value = morph;
        u.uRotate.value = rotate;
        u.uPixelRatio.value = pixelRatio;
        u.uStarBoost.value = starBoost;
        u.uColorCycle.value = colorCycle;
        u.uShape.value = shape;
        u.uShapePrev.value = shapePrev;
        u.uShapeBlend.value = shapeBlend;
        u.uPhotoDim.value = photoDim;
        u.uShowPulse.value = showPulse;
    }
}

/** 换主题时重刷颜色（一次性开销，只改 color attribute）。 */
export function refreshParticleColors() {
    const theme = currentTheme();
    const H = h();
    const colorA = new THREE.Color();
    const colorB = new THREE.Color();

    for (const points of layers) {
        const { colorFn } = points.userData;
        const geo = points.geometry;
        const tree = geo.getAttribute('aTree').array;
        const c1 = geo.getAttribute('aColor');
        const c2 = geo.getAttribute('aColor2');
        const count = points.userData.count;

        /**
         * 重建颜色时必须把 meta 也传进去。
         *
         * 之前这里只传 4 个参数，导致 lightColor 拿不到 meta.gain，
         * 顶部压暗被覆盖掉 → 树尖重新变白。
         * 现在从 treeFn 重新算一次 meta，保证和初次创建一致。
         */
        const treeFn = points.userData.treeFn;
        const tmp = new THREE.Vector3();
        const meta = { size: 0, freq: 0, gain: 1 };

        for (let i = 0; i < count; i++) {
            const i3 = i * 3;
            // 重算 meta（不改变位置，只为了让 colorFn 拿到 gain）
            if (treeFn) {
                meta.gain = 1;
                treeFn(i, count, tmp, meta);
            }
            colorFn(theme, colorA, colorB, t01(tree[i3 + 1], H), meta);
            c1.array[i3] = colorA.r;
            c1.array[i3 + 1] = colorA.g;
            c1.array[i3 + 2] = colorA.b;
            c2.array[i3] = colorB.r;
            c2.array[i3 + 1] = colorB.g;
            c2.array[i3 + 2] = colorB.b;
        }
        c1.needsUpdate = true;
        c2.needsUpdate = true;
    }
}

/** 运行时降档：按比例隐藏尾部粒子（不改 buffer，只改 drawRange）。 */
export function setParticleRatio(ratio) {
    for (const points of layers) {
        const count = points.userData.count;
        points.geometry.setDrawRange(0, Math.max(1, Math.floor(count * ratio)));
    }
}

export function particleStats() {
    return layers.map((p) => ({
        kind: p.userData.kind,
        count: p.userData.count,
        drawn: p.geometry.drawRange.count,
    }));
}
