# Box Select Format — Obsidian 插件

> **按住格式快捷键 → 直接拖选文字 → 松开鼠标自动套用格式。无需第二步。**

---

## 目录

- [快速开始](#快速开始)
- [全部快捷键](#全部快捷键)
- [使用方式](#使用方式)
- [多行框选技巧](#多行框选技巧)
- [其他入口](#其他入口)
- [自定义高亮颜色](#自定义高亮颜色)
- [技术栈](#技术栈)
- [文件结构](#文件结构)

---

## 快速开始

### 第一步：安装

将插件文件夹放入 vault 的 `.obsidian/plugins/` 目录：

```
你的Vault/
└── .obsidian/
    └── plugins/
        └── box-select-format/
            ├── manifest.json
            ├── main.js        ← 运行文件
            ├── main.ts        ← TypeScript 源码（可选）
            └── styles.css     ← 附加样式
```

然后在 Obsidian：**设置 → 社区插件 → 启用 Box Select Format**

### 第二步：直接使用

打开任意笔记 → 按住 **`Ctrl+B`** → 用鼠标拖选文字 → 松开鼠标 → 文字自动变成 `**加粗文字**`

就这么简单，不需要任何配置。

---

## 全部快捷键

| 快捷键 | 格式效果 | 渲染结果 |
|---|---|---|
| `Ctrl + B` | 加粗 | `**text**` |
| `Ctrl + I` | 斜体 | `*text*` |
| `Ctrl + E` | 行内代码 | `` `text` `` |
| `Ctrl + Shift + H` | 高亮 | `==text==` |
| `Ctrl + Shift + S` | 删除线 | `~~text~~` |
| `Ctrl + K` | 链接 | `[text](url)` |

---

## 使用方式

### 方式一：一步到位（推荐）

> **按住格式键 → 拖选 → 松开 → 完成**

这是本插件的核心交互设计：

1. 在笔记编辑器中，按住任意格式快捷键（如 `Ctrl+B`）
2. 屏幕**右下角**出现蓝色提示条：`B 拖动框选 → 加粗`
3. **保持按住格式键**，直接用鼠标拖选文字
4. 松开鼠标 → 所选文字自动套用格式
5. 最后松开格式快捷键（Ctrl）

```
操作前：hello  world  python  java
操作后：**hello** world  `python`  ==java==
         ↑加粗    ↑代码   ↑高亮
```

### 方式二：点击菜单选择格式

点击 Obsidian **左侧功能区**的文字光标图标，或在命令面板（`Ctrl+P`）搜索 `Box`，选择一种格式后进入拖选模式。

### 方式三：传统命令（先选文字再执行）

与传统 Obsidian 快捷键行为兼容：先按快捷键松手 → 正常选择文字 → 手动触发命令。

---

## 多行框选技巧

### 普通多行拖选

直接用鼠标拖选，覆盖多行 → 每行被选中的文字同步格式化。

```
原文：
  def hello():
      pass
  def world():
      pass

按住 Ctrl+B → 拖选 "hello" 和 "world" 两处
结果：
  def **hello**():
      pass
  def **world**():
      pass
```

### 矩形框选（最强大）

按格式键后，用 **`Alt + Shift + 拖动`** 启动原生矩形框选，可以框选多行同一列的文字：

```
原文：
  class A: x = 1
  class B: x = 2
  class C: x = 3

Alt+Shift+拖动 → 框选所有 "x = " 列
Ctrl+B → 全部加粗
结果：
  class A: **x** = 1
  class B: **x** = 2
  class C: **x** = 3
```

---

## 其他入口

| 入口 | 位置 | 说明 |
|---|---|---|
| 左侧功能区图标 | 侧边栏文字光标图标 | 点击 → 弹出格式菜单 |
| 命令面板 | `Ctrl+P` → 搜索 `Box` | 6 个直接套用命令 |
| 设置页 | 设置 → 社区插件 → Box Select Format | 查看快捷键参考表 |

---

## 自定义高亮颜色

Obsidian 默认高亮颜色偏浅，可在 **设置 → 外观 → CSS 代码片段** 中添加：

```css
/* 高亮文字（编辑模式和阅读模式） */
.cm-highlight,
.markdown-preview-view mark {
  background-color: #ffe066 !important;  /* 黄色高亮 */
  color: #000 !important;
}

/* 也可以用其他颜色 */
.markdown-preview-view mark {
  background-color: #a8dadc !important;  /* 青绿色 */
}
```

---

## 技术栈

### 核心依赖

- **Obsidian API** (`obsidian` 包) — 插件框架，提供 `Plugin`、`Menu`、`Notice`、`SettingTab` 等
- **CodeMirror 6** — Obsidian 内置编辑器，插件通过 `editor.cm` 访问其实例

### 关键技术点

#### 1. Monkey-Patch `editor.handleMouseUp`

最可靠的鼠标放开检测方式不是监听 DOM `mouseup`，而是直接猴子补丁 Obsidian 编辑器的 `handleMouseUp` 方法：

```typescript
// 保存原始方法
const original = (editor as any).handleMouseUp;

// 替换为包装方法：在原始行为之后执行格式化
(editor as any).handleMouseUp = function (info: any, event: MouseEvent) {
  const result = original?.call(this, info, event);
  if (activeFmt) applyAndCleanup(editor);  // ← 这里触发自动套用
  return result;
};
```

**为什么这样做？** DOM `mouseup` 在编辑器内有时会被 CodeMirror 内部拦截，触发时机不稳定。直接接管编辑器的方法保证在 Obsidian 选区状态更新后再执行格式化。

#### 2. 快捷键状态机

通过 `document` 级别的 `keydown` / `keyup` 监听实现"按住激活、松开取消"的状态机：

```typescript
// keydown：检测 Ctrl+B/I/E 等组合键 → 激活格式模式
document.addEventListener("keydown", e => {
  const fmt = detectHotkey(e);  // 解析 Ctrl+Key
  if (fmt) { activeFmt = fmt; showBadge(fmt); }
}, { capture: true });

// keyup：对应的键松开 → 取消激活
document.addEventListener("keyup", e => {
  if (detectHotkey(e) === activeFmt) cleanup();
}, { capture: true });

// 窗口失焦：自动取消
window.addEventListener("blur", cleanup);
```

#### 3. 多选区从后往前处理

CodeMirror 支持多光标选择（Ctrl+点击），格式化多个区域时需要从后往前处理，避免前序操作的行号偏移影响后续：

```typescript
const sorted = [...ranges]
  .filter((r: any) => !r.empty)
  .sort((a, b) => {
    if (b.from.line !== a.from.line) return b.from.line - a.from.line;
    return b.from.ch - a.from.ch;
  });

cm.dispatch({
  changes: sorted.map(r => ({
    from: r.from, to: r.to,
    insert: fmt.wrap(cm.state.doc.sliceString(r.from, r.to)),
  })),
});
```

#### 4. 格式定义表

所有格式逻辑集中在一个 `FT` 表中，便于扩展新格式：

```typescript
const FT = {
  bold:      { label: "加粗", badge: "B", wrap: t => `**${t}**` },
  italic:    { label: "斜体", badge: "I", wrap: t => `*${t}*` },
  highlight: { label: "高亮", badge: "H", wrap: t => `==${t}==` },
  // 新增格式只需在这里加一行 ...
};
```

---

## 文件结构

```
box-select-format/
├── manifest.json    插件元数据（ID、版本、描述）
├── main.js          编译后的运行文件（由 main.ts 生成）
├── main.ts          TypeScript 源码（开发用）
├── styles.css       附加 CSS 样式（编辑器边框高亮等）
├── README.md        本文档
└── DEVLOG.md        开发日志
```

### 从源码构建

如果你修改了 `main.ts`，需要重新编译：

```bash
# 安装依赖（只需一次）
npm install

# 编译 TypeScript → JavaScript
npm run build
```

> 编译依赖：`npm install -D typescript esbuild`
> 
> esbuild 配置在 `tsconfig.json` 中指定。

---

## 已知限制

- **仅支持编辑模式**：阅读模式不支持本插件的拖选交互
- **Linux/macOS**：理论上支持，但主要在 Windows 上开发测试
- **多行格式化顺序**：多选区格式化从后往前处理，单行内从右往左处理（避免插入字符导致后续位置偏移）

---

## 版本历史

| 版本 | 主要变化 |
|---|---|
| v1.0.0 | 初始版本：Ctrl+B → 拖选自动加粗 |
| v5 | 增加多格式支持（斜体、代码、高亮、删除线、链接） |
| v6 | 修复 ES6 class `this.app` undefined 问题 |
| v7 | 修复 `menu.addTitle()` 不存在报错 |
| v8 | 完善菜单、提示条居中显示、稳定 mouseup 监听 |
