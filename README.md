<p align="center">
  <img src="https://cdn.jsdelivr.net/gh/qqwuying/FapiaoTool@main/build/icon-readme.png" width="120" alt="FapiaoTool" />
</p>

<h1 align="center">FapiaoTool · 发票裁切拼版打印工具</h1>

<p align="center">
  把零散的 PDF 发票自动裁剪、拼版到 A4 纸，一次性导出或打印 —— 报销贴票的效率工具。
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.2.6-blue" />
  <img alt="platform" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey" />
  <img alt="electron" src="https://img.shields.io/badge/Electron-33-47848F" />
  <img alt="license" src="https://img.shields.io/badge/license-MIT-green" />
</p>

---

## 它解决什么问题

报销时要交一堆 PDF 电子发票（住宿、打车、火车、飞机……），每张 PDF 里都有大片空白，直接打印既浪费纸又难裁剪。FapiaoTool 会：

1. 自动检测每张票的有效票面边界，裁掉多余白边
2. 按你的纸张、边距、间距把多张票拼到一张 A4 上
3. 导出矢量 PDF 或直接调系统打印机出纸

全程本地离线处理，发票数据不上传任何服务器。

## 界面预览

<p align="center">
  <img src="https://cdn.jsdelivr.net/gh/qqwuying/FapiaoTool@main/build/screenshot.png" width="880" alt="FapiaoTool 主界面：左侧发票列表、中间 A4 排版预览、右侧排版参数" />
</p>

<p align="center"><em>左侧发票列表 · 中间 A4 排版预览 · 右侧排版参数，所见即所得</em></p>

## 功能特性

### 导入与识别

- 拖拽 / 批量选择 / 整个文件夹导入 PDF，一页一票
- 自动跳过重复文件
- 自动抽取发票号码、开票日期、价税合计
- 自动识别票种：住宿 / 打车 / 火车 / 飞机 / 餐饮 / 通行费
- 火车票自动置顶，同票种同尺寸的自动归组

### 裁剪

- **自动裁剪**：墨迹投影算法检测票面有效区域，去掉大段空白
- **可视化手动裁剪**：整页预览 + 拖拽框选，适合行程单、清单等自动检测失效的特殊票面
  - 框外拖拽画新框、拖框移动、8 个手柄微调
  - 实时显示框选尺寸（mm）
  - 一键「自动检测」或「恢复整页」

### 排版

| 模式 | 说明 |
| --- | --- |
| **按格间距（流式装箱）** | 每页放几张由发票实际尺寸决定（常见 1~4 张），裁剪或缩小后腾出的空间自动填入后续发票 |
| **平均分布** | 固定 1 / 2 / 4 / 6 / 9 宫格，把可用区平均切分 |

- 拖拽调整发票顺序，点击列表跳转到对应预览页
- 页边距（左/上/右/下）与格间距（水平/垂直）毫米级调节
- 全局缩放与单张缩放：滑条与数字输入框双向同步（50%~150%），70% 一键推荐
- 三种缩放模式：按比例缩放 / 铺满格宽 / 原始尺寸
- 纸张支持 A4 纵向与横向

### 导出与打印

- **导出 PDF**：矢量嵌入，文字可选中可检索，票面内容不被修改
- **直接打印**：应用内打印预览 → 逐页 288 dpi 高清渲染 → 系统原生打印对话框直接出纸
- 可选每张发票加裁剪边框线，打印后沿线裁剪更整齐
- 可选页脚标注页码、张数与合计金额

### 其他

- 深色 / 浅色 / 跟随系统三种主题
- 设置面板：主题、保存目录记忆、导出后打开提醒、上次缩放记忆
- 顶栏实时统计张数、页数与合计金额
- macOS 打印面板强制中文；Windows 隐藏空菜单栏

## 下载

到 [Releases](https://github.com/qqwuying/FapiaoTool/releases) 页面下载：

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| macOS (Apple Silicon) | `FapiaoTool-x.x.x-arm64.dmg` | 打开 DMG 拖入「应用程序」 |
| Windows 10/11 (x64) | `FapiaoTool-x.x.x-win-x64.zip` | 免安装绿色版，解压后双击 `FapiaoTool.exe` |

> Windows 版请保留整个解压后的文件夹，不要单独拷贝 exe。
> 应用未做代码签名：macOS 首次打开需右键「打开」，Windows 可能提示 SmartScreen，选择「更多信息 → 仍要运行」。

## 使用流程

1. 点「导入发票」选择 PDF，或直接把文件拖进窗口
2. 左侧列表检查每张票，必要时点 `⌗` 手动框选裁剪
3. 右侧调整纸张、边距、格间距、缩放，预览实时更新
4. 点「导出 PDF」保存，或点「打印」在预览确认后直接出纸

## 技术栈

- **Electron 33** + **React 18** + **Vite 6** + **TypeScript**
- **pdf.js** —— PDF 渲染与文本层解析（内置 CMap 与标准字体，兼容国内 GBK 编码电子发票）
- **pdf-lib** —— 矢量 PDF 生成，按裁剪框嵌入原页面，全程不转位图
- 排版引擎为纯函数，可在 Node 环境做回归测试

## 本地开发

```bash
npm install
npm run dev        # 启动开发环境
```

## 构建

```bash
npm run dist:mac   # macOS：产出 release/*.dmg
npm run dist:win   # Windows：产出 release/win-unpacked 与 zip
```

构建前会自动把 pdf.js 的 CMap 与标准字体复制到 `public/`（中文发票正常解析的关键）。

## 测试

```bash
npm run smoke      # 排版引擎冒烟测试
```

覆盖：裁切检测、格位计算、流式装箱、间距严格性、票种归组、PDF 导出合法性。

## 目录结构

```
electron/          主进程（窗口、协议、文件读写、打印、保存）
src/core/          领域逻辑：类型、裁剪算法、排版引擎、PDF 导出、设置
src/render/        pdf.js 封装：解析、自动检测、区域渲染、信息抽取
src/components/    界面组件（列表、A4 预览、参数面板、各类弹窗）
scripts/           构建与测试脚本
build/             应用图标资源
```

## License

MIT
