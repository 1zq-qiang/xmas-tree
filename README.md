<div align="center">

# 🎄 手势圣诞树 · 星尘宇宙版

**一棵能挂照片的 3D 圣诞树 —— 挥挥手点亮它，捏一捏把照片放大到眼前。**

[**▶ 在线体验**](https://linxie654-netizen.github.io/xmas-tree/) · [English](README.en.md)

[![Live Demo](https://img.shields.io/badge/demo-live-d4af37?style=flat-square)](https://linxie654-netizen.github.io/xmas-tree/)
[![Three.js](https://img.shields.io/badge/three.js-r160-000000?style=flat-square&logo=three.js&logoColor=white)](https://threejs.org/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-hand%20tracking-00897b?style=flat-square)](https://developers.google.com/mediapipe)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

<img src="assets/og-image.png" alt="手势圣诞树 · 星尘宇宙版" width="820">

</div>

---

用 Three.js + MediaPipe 做的纯前端 3D 圣诞树。打开网页、点「开始」，摄像头就会读懂你的手势：握拳把星尘聚成圣诞树，张手炸开铺满整个屏幕，左手捏合把挂着的照片放大到眼前（带 7 种节日相框），捏得越快转得越快。没有摄像头也不影响 —— 鼠标、触摸、按钮、快捷键照样能玩。

## ✨ 有什么

* **星尘圣诞树** —— 树身星尘、金色螺旋灯带（11 圈）、彩色装饰球、内部辉光、金色微尘全部在 GPU 着色器里实时运动；树顶是带光晕和脉冲的五角星，树下有礼物盒、拐杖糖、雪人和雪地光雾。
* **四种粒子形态** —— 圣诞树 / 星光云 / 圣诞花环 / 爱心，底部形态栏或右手伸 2 / 3 / 4 指切换，过渡是平滑的粒子插值。
* **手势控场** —— 握拳聚树、张手散开、左手捏合看照片；手的左右 / 上下位置会让画面跟着摆动；散开时旋转会带动整片星尘循环变色。
* **捏合速度 → 旋转速度** —— 不是「捏住就转」的开关，而是按拇指食指间距的变化率实时算角速度，松手后按惯性衰减。
* **照片气泡** —— 上传照片（支持整个文件夹、HEIC 自动转 JPG、同名去重），照片包在金色小球里绕着树飘；捏合时按顺序轮换放大，套上 7 种相框：无边框 / 经典金 / 新年红 / 雪花白 / 松枝绿 / 冰蓝 / 樱花粉。
* **圣诞轻音乐** —— `audio/` 里放 mp3 就播 mp3，没放就用 WebAudio 现场合成三首圣诞旋律，离线也能响。
* **自定义标题** —— 文字、字号、字距、颜色、上下位置都能改，支持中英文，设置存在本地。
* **6 套树色** —— 经典绿 / 雪白 / 圣诞红 / 香槟金 / 冰蓝 / 樱花粉，切换即时生效。
* **场景全屏** —— 按 `G` 让圣诞树占满整个屏幕；按 `H` 隐藏全部 UI 当壁纸。
* **一键出图** —— 点 💾 保存一张带标题和水印的成品图。
* **星空背景** —— 三层视差星空 + 漂浮微尘 + 流星雨，散开模式下更亮更密。
* **性能自适应** —— 按设备自动选 high / medium / low 画质档位，帧率掉了自动降档，恢复了自动升回来。

<img src="assets/screenshot-tree.jpg" alt="圣诞树形态 + 控制面板" width="820">

<img src="assets/screenshot-cloud.jpg" alt="星光云形态" width="410"> <img src="assets/screenshot-heart.jpg" alt="爱心形态" width="410">

## 🎮 怎么玩

### 🖐️ 手势（需要允许摄像头）

| 手势 | 效果 |
| --- | --- |
| **右手握拳 ✊** | 粒子聚成圣诞树 |
| **右手五指张开 🖐️** | 整屏散开成星尘（旋转时整片变色） |
| **右手伸 2 指 ✌️** | 星光云 |
| **右手伸 3 指 🤟** | 圣诞花环 |
| **右手伸 4 指 🖖** | 爱心 |
| **左手捏合 🤏** | 放大看下一张照片，松手收回 |
| **手左右 / 上下移动** | 画面跟着左右转动 / 上下俯仰 |

> 左右手识别反了？控制面板「摄像头 → 左右互换」点一下，或者打开手部骨架（`B`）看识别结果。
> 手部识别用的是相对比例，手离摄像头远近都能稳定触发；阈值在 `js/config.js` 的 `gestures` 里调，按 `D` 可以看实时调试数值。

### 🖱️ 鼠标 / 触摸 / 键盘

| 操作 | 效果 |
| --- | --- |
| 左键拖拽 / 单指拖拽 | 旋转视角 |
| 滚轮 / 双指缩放 | 缩放 |
| `T` / `S` | 聚成树 / 散开铺满 |
| `C` | 循环切换树色 |
| `F` | 循环切换相框 |
| `G` | 场景全屏（圣诞树占满屏幕） |
| `P` | 编辑标题 |
| `V` | 显示 / 隐藏摄像头预览画面（默认隐藏） |
| `B` | 显示 / 隐藏手部骨架 |
| `M` / `N` | 音乐开关 / 下一首 |
| `U` | 收起 / 展开控制面板 |
| `H` | 隐藏全部 UI |
| `D` | 手势调试数值 |
| `Esc` | 退出全屏 / 关弹窗 |

摄像头是可选的：拒绝授权、没有摄像头、模型加载失败，树都照常显示，只是手势不可用。

## 🖼️ 换成自己的照片

**1. 页面上传（推荐）**
控制面板「照片」一行：`📁 文件夹` 一次选一整个文件夹，`🖼 照片` 选多张。HEIC 会本地自动转成 JPG；同一张照片（去扩展名后同名）只保留一张；最多 120 张。

**2. 放进 `images/` 自动加载**
把照片放进 `images/`，再建一个 `images/manifest.json`：

```json
["photo-01.jpg", "photo-02.jpg", "photo-03.png"]
```

没有 `manifest.json` 就不会加载任何外部示例图，只显示你自己上传的照片。

> `images/` 的内容已写进 `.gitignore`，私人照片不会被误提交。

## 🎵 换成自己的音乐

把 mp3 放进 `audio/`，文件名对应 `js/config.js` 的 `music.tracks`（默认 `jingle-bells.mp3`、`silent-night.mp3`、`we-wish-you.mp3`）。缺哪首，哪首就自动改用 WebAudio 合成的八音盒旋律。

## 🚀 本地跑起来

⚠️ **别直接双击 `index.html`** —— 项目用了 ES Modules，而且摄像头只在安全上下文（https / localhost）可用，`file://` 下两样都不行。

```bash
git clone https://github.com/linxie654-netizen/xmas-tree.git
cd xmas-tree
python3 -m http.server 8000     # 或者：npx http-server .
```

然后打开 `http://localhost:8000`。

Windows 也可以直接双击仓库里的 `启动.cmd`（本机 8123 端口），或者用 `局域网-给平板用.cmd` 在同一 WiFi 的平板 / 手机上打开（触摸、上传照片、保存图片可用；手势需要 https 或给平板 Chrome 开 insecure-origin 白名单，详见 [使用说明.md](使用说明.md)）。

### URL 参数

| 参数 | 作用 |
| --- | --- |
| `?quality=high\|medium\|low` | 强制指定画质档位（默认按设备自动判断）。 |
| `?demo=1` | 演示模式：自动循环「聚成树 → 散开 → 看照片」，隐藏全部 UI，适合录屏 / 投屏。 |

## ⚡ 性能

* 树身粒子全部在 GPU 顶点着色器里算位置、闪烁、形态插值和色相旋转，JS 每帧只更新几个 uniform。
* 画质分档（high）：星尘 14000 + 螺旋 8000 + 装饰球 160 + 辉光 200 + 微尘 1200 + 星空 3600 + 流星 90，`pixelRatio` 最高 2；触摸设备 / 低核心数自动降档。
* `js/perf.js` 采样帧率：掉到 45fps 以下自动降档，恢复后自动升回来，不会「越看越暗」。
* 模型 7.8MB 的手势文件缓存在 CacheStorage，第二次打开不再下载。

## 🛠️ 用了什么

纯前端，没有框架、没有构建步骤，依赖通过 importmap 从 CDN 引入：

* **[Three.js](https://threejs.org/) 0.160** —— 3D 渲染、GPU 粒子、Bloom 后期
* **[MediaPipe Tasks Vision](https://developers.google.com/mediapipe) 0.10** —— 手部关键点识别
* **原生 JS (ES Modules)** —— 其余全部手写

## 📁 项目结构

```
index.html            入口 + 开始页 + 控制面板 + 标题编辑器
css/style.css         全部样式
js/
  main.js             启动流程 + 渲染主循环 + 旋转/摆动/变色
  config.js           所有可调参数（颜色、粒子数、手势阈值、画质分档、树色主题…）
  particles-gpu.js    GPU 粒子：星尘 / 螺旋灯带 / 装饰球 / 微尘 / 内部辉光 + 4 形态
  tree.js             顶部五角星 + 礼物盒 + 拐杖糖 + 雪人 + 地面光雾
  sky.js              三层视差星空 + 漂浮微尘 + 流星雨
  photos.js           照片气泡、去重、HEIC 转换、相框应用
  frames.js           7 种节日相框（Canvas 程序化绘制）
  gestures.js         MediaPipe 手势识别 + 状态机 + 捏合速度
  hand-overlay.js     手部骨架叠加层
  scene.js            渲染器 / 相机 / 灯光 / Bloom / 轨道控制
  scene-fullscreen.js 场景全屏
  title.js            标题自定义
  music.js            音乐播放 / WebAudio 合成
  perf.js             帧率采样 / 自动升降档
  ui.js               按钮、弹窗、快捷键、状态提示
  capture.js          保存带标题的成品图
  demo.js             ?demo=1 演示循环
  utils.js            阻尼函数与程序化贴图
images/               放你自己的照片
audio/                放你自己的 mp3
vendor/               字体 + 手势模型
```

绝大多数参数都集中在 `js/config.js` 一个文件里。

## 🙏 致谢

本项目基于一个 MIT 协议的开源圣诞树项目二次开发，在其基础上重做了粒子系统（GPU 着色器、4 形态）、手势状态机（左右手分工 + 捏合速度控旋转）、照片相框、音乐合成、标题自定义、场景全屏、性能自适应等。原项目版权声明保留在 [LICENSE](LICENSE)。

## 📄 License

MIT，见 [LICENSE](LICENSE)。

---

<div align="center">

**Merry Christmas! 🎅**

</div>
