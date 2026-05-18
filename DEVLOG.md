# DEVLOG — Box Select Format 插件开发日志

> 记录从想法到实现的完整过程，包括所有踩坑和解决方案。

---

## 目录

- [想法起源](#想法起源)
- [技术选型](#技术选型)
- [实现历程](#实现历程)
- [踩坑记录](#踩坑记录)
- [架构设计](#架构设计)
- [源码文件对照](#源码文件对照)

---

## 想法起源

**用户痛点：** 在 Obsidian 中格式化文字需要两步——先选中文本，再找菜单或按快捷键。当需要对多行、多个位置同时应用格式时，操作链路被拉长，体验碎片化。

**核心目标：** 倒转交互顺序——**先选格式，再选文字**，一步完成。

参考了 VS Code 的 `柱选（Column Selection）` + `多光标编辑` 模式，以及 Typora 的所见即所得格式化交互。

---

## 技术选型

### 为什么用 TypeScript？

Obsidian 插件生态主要使用 JavaScript，但 TypeScript 提供了类型安全，在维护编辑器状态（`CodeMirror` 对象、`selection.ranges` 等）时能有效减少类型错误。

### 为什么不直接写 JavaScript？

开发过程中先用 JavaScript 快速迭代验证想法（`main.js` 直接修改），确认逻辑正确后再用 TypeScript 重构（`main.ts`），得到类型安全的生产代码。

### 核心库

| 库/框架 | 用途 |
|---|---|
| Obsidian API | 插件生命周期、菜单、命令、设置页 |
| CodeMirror 6 | 编辑器核心，通过 `editor.cm` 访问 |
| TypeScript | 源码语言，提供类型检查 |
| esbuild | 编译 TypeScript → JavaScript（`main.js`） |

---

## 实现历程

### v1 — 概念验证（纯 JS）

**目标：** 用最小代码验证"按住 Ctrl+B → 拖选 → 自动加粗"是否可行。

**核心逻辑：**

```javascript
// 监听全局 keydown
document.addEventListener("keydown", e => {
  if (e.ctrlKey && e.key === "b") {
    activeFmt = "bold";
    showBadge();
  }
});

// 监听 mouseup
editorEl.addEventListener("mouseup", () => {
  if (activeFmt) applyFormat();
});
```

**结果：** 概念验证成功，但有诸多边界问题。

---

### v2–v4 — 完善格式支持

增加斜体、代码、高亮、删除线、链接五种格式，通过 `FT` 配置表实现：

```typescript
const FT = {
  bold:   { label: "加粗", badge: "B", wrap: t => `**${t}**` },
  italic: { label: "斜体", badge: "I", wrap: t => `*${t}*` },
  code:   { label: "代码", badge: "`", wrap: t => `\`${t}\`` },
  // ...
};
```

---

### v5 — prototype 写法导致 `this.app` undefined

**问题：** 用老式 `function` + `prototype` 写 `onload` 方法时，`this.app` 在 Obsidian 注入时序上还没有被正确绑定，导致：

```
TypeError: Cannot read properties of undefined (reading 'workspace')
  at BoxSelectFormatPlugin.onload (plugin:box-format:150:31)
```

**解决：** 改用 ES6 `class extends Plugin` 标准写法：

```typescript
// ❌ 旧写法（有问题）
function BoxSelectFormatPlugin(app, manifest) {
  this.app = app;
  // ...
}
BoxSelectFormatPlugin.prototype.onload = function() {
  this.app.workspace.activeEditor  // ← this.app 为 undefined
};

// ✅ 新写法（正确）
class BoxSelectFormatPlugin extends Plugin {
  async onload() {
    this.app.workspace.activeEditor  // ← this 正确绑定
  }
}
```

---

### v6 — `menu.addTitle()` 不存在

**问题：** 点击状态栏按钮弹出菜单时报错：

```
Uncaught TypeError: menu.addTitle is not a function
  at showFormatMenu (plugin:box-format:133:8)
```

Obsidian 的 `Menu` 类并没有 `addTitle()` 方法，这是凭空捏造的 API。

**解决：** 删掉 `addTitle` 调用，菜单直接从选项开始。

---

### v7 — 提示条不显示

**问题：** 按 `Ctrl+B` 后，右下角提示条闪一下就消失了，无法保持激活状态。

**根因分析：**

旧代码用"按住"逻辑：

```typescript
document.addEventListener("keyup", e => {
  cleanup();  // ← 松开 B 键就清掉，跟 Ctrl 无关
});
```

用户实际使用中：按 `Ctrl+B` → 松开 `B`（Ctrl 还按着）→ 提示条消失 ✗

**解决：** 改为"松开 Ctrl 才取消"，监听 `keyup` 时判断是否是当前激活格式对应的键：

```typescript
document.addEventListener("keyup", e => {
  if (!activeFmt) return;
  if (detectHotkey(e) === activeFmt) {
    // 只有松开的是激活格式对应的键，才取消
    // 这样 Ctrl 仍按着时提示条保持
    cleanup();
  }
}, { capture: true });
```

同时增加窗口失焦自动取消兜底：

```typescript
window.addEventListener("blur", cleanup);
```

---

### v8 — mouseup 监听不稳定

**问题：** 用 DOM `mouseup` 事件监听在某些情况下失效（CodeMirror 内部有时会拦截事件）。

**根本解决方案：** Monkey-patch `editor.handleMouseUp`

```typescript
const original = (editor as any).handleMouseUp;
(editor as any).handleMouseUp = function (info: any, event: MouseEvent) {
  const result = original?.call(this, info, event);
  if (activeFmt) applyAndCleanup(editor);  // 选区状态已更新，格式化安全
  return result;
};
```

**为什么更可靠：**
1. Obsidian 编辑器内部已经处理完选区更新
2. `editor.cm.state.selection.ranges` 已经是最新的
3. 不受 CodeMirror 内部事件拦截影响

---

## 踩坑记录

### 1. `this.app` 在 onload 中 undefined

- **场景：** 使用 `function + prototype` 写法
- **原因：** Obsidian 的 `require()` 加载顺序导致 `this.app` 注入时机晚于 `onload` 调用
- **解决：** 使用 ES6 `class extends Plugin`

### 2. `menu.addTitle()` 不存在

- **场景：** 尝试给 Obsidian 菜单加标题
- **原因：** Obsidian `Menu` API 本身没有此方法
- **解决：** 直接去掉，菜单从第一个选项开始

### 3. 提示条闪灭

- **场景：** 按住 Ctrl+B 时提示条闪一下就没了
- **原因：** 旧代码松开 B 键就触发 cleanup，没考虑 Ctrl 还按着
- **解决：** 用 `detectHotkey()` 判断松开的是否为激活键，配合 `window.blur` 兜底

### 4. `editor.cm` 访问报错

- **场景：** 切换笔记或新建标签页时
- **原因：** `activeEditor.editor` 在某些时刻为 undefined
- **解决：** 每处访问前加判空：`if (!cm) { cleanup(); return; }`

### 5. 多选区格式化顺序导致偏移

- **场景：** Ctrl+点击选中多个区域，一次性格式化
- **原因：** 从前往后处理时，前面的插入会导致后面的位置偏移
- **解决：** 从后往前排序（行号大的先处理），单行内从右往左

### 6. DOM mouseup 在编辑器内不稳定

- **场景：** 在 CodeMirror 编辑器内拖选文字后松开鼠标
- **原因：** CodeMirror 内部有事件处理，可能拦截 DOM `mouseup`
- **解决：** 猴子补丁 `editor.handleMouseUp`，在 Obsidian 编辑器方法层面拦截

---

## 架构设计

```
box-select-format/
│
├── manifest.json          ← 插件元数据（Obsidian 读取）
├── main.ts                ← TypeScript 源码（开发版）
├── main.js                ← esbuild 编译输出（运行版）
└── styles.css             ← CSS 样式片段
```

### 状态管理

全局共享状态（模块级变量）：

```typescript
let activeFmt: FormatKey | null = null;   // 当前激活的格式（null = 未激活）
let badgeEl: HTMLElement | null = null;    // 提示条 DOM 元素
const boundEditors = new WeakSet<Editor>(); // 已绑定的编辑器（防止重复）
```

### 编辑器绑定时机

编辑器在以下三个时机绑定：

1. **`editor-change` 事件** — 用户切换到新标签/新笔记
2. **`layout-change` 事件** — Obsidian 布局变化
3. **`onload` 时** — 插件加载时初始化当前编辑器

用 `WeakSet` 追踪已绑定的编辑器，避免重复注册事件监听器。

### 格式化执行流程

```
用户按 Ctrl+B
    ↓
detectHotkey() 识别格式
    ↓
activeFmt = "bold"
showBadge() 显示提示条
    ↓
用户拖选文字（触发 handleMouseUp）
    ↓
applyAndCleanup(editor)
    ├─ 读取 cm.state.selection.ranges
    ├─ 过滤出非空选区
    ├─ 从后往前排序
    ├─ cm.dispatch({ changes: [...] })  ← 原子操作，一次性格式化所有选区
    └─ cleanup() 清除状态 + 隐藏提示条
```

### 为什么不直接 patch CodeMirror？

CodeMirror 的事件系统在初始化后难以安全 patch。`editor.handleMouseUp` 是 Obsidian 在其上的包装层，直接 patch 这一层既能保证触发时机正确（选区已更新），又不会破坏 CodeMirror 内部状态。

---

## 源码文件对照

### `manifest.json` — 插件元数据

```json
{
  "id": "box-format",
  "name": "Box Select Format",
  "version": "1.0.0",
  "minAppVersion": "1.5.0",
  "description": "按住格式键 → 拖选文字 → 自动套用格式",
  "main": "main.js",       ← 入口文件（运行时代码）
  "isDesktopOnly": true    ← 仅桌面端（依赖桌面 API）
}
```

### `main.ts` — 核心源码（TypeScript）

```
FT              ← 格式定义表（6种格式）
detectHotkey()  ← 键盘事件 → 格式名
showBadge()     ← 显示提示条
cleanup()       ← 清除激活状态
bindEditor()    ← 猴子补丁 handleMouseUp
applyAndCleanup() ← 格式化 + 收尾
BoxSelectFormatPlugin ← 主类
BsfSettingsTab  ← 设置页
```

### `main.js` — 编译输出

由 `main.ts` 经 esbuild 编译而来，与 `main.ts` 逻辑等价，用于实际运行。

### `styles.css` — 附加样式

- `.bsf-active .CodeMirror` — 激活时编辑器边框高亮
- `.cm-selectionBackground` — 选区背景色
- `.cm-cursor` — 多光标时的光标颜色
- `.bsf-active-badge` — 提示条样式

---

*最后更新：2026-05-18*
