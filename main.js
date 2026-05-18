/* Box Select Format v8 — 修复 menu.addTitle + 完整流程 */
"use strict";

const { Plugin, Notice, Menu, SettingTab } = require("obsidian");

const FT = {
  bold:      { label: "加粗",      badge: "B", wrap: t => `**${t}**` },
  italic:    { label: "斜体",      badge: "I", wrap: t => `*${t}*` },
  code:      { label: "行内代码", badge: "`", wrap: t => `\`${t}\`` },
  highlight: { label: "高亮",      badge: "H", wrap: t => `==${t}==` },
  strike:    { label: "删除线",    badge: "S", wrap: t => `~~${t}~~` },
  link:      { label: "链接",      badge: "K", wrap: t => `[${t}](url)` },
};
const KEYS = Object.keys(FT);

// 当前激活的格式（选择后设为非null，直到Esc取消或应用完成）
let activeFmt = null;
let badgeEl   = null;
// 追踪已绑定的编辑器，防止重复监听
const boundEditors = new WeakSet();

// ── Badge UI ──────────────────────────────────────────────────────────
function showBadge(fmt) {
  if (badgeEl) badgeEl.remove();
  const f = FT[fmt];
  badgeEl = document.createElement("div");
  badgeEl.style.cssText = [
    "position:fixed",
    "bottom:36px",
    "left:50%",
    "transform:translateX(-50%)",
    "background:#1a1a2e",
    "color:#fff",
    "border-radius:10px",
    "padding:10px 20px",
    "font-size:14px",
    "font-family:system-ui,sans-serif",
    "pointer-events:none",
    "z-index:99999",
    "box-shadow:0 6px 30px rgba(0,0,0,0.5)",
    "border:1.5px solid #4a9eff",
    "white-space:nowrap"
  ].join(";");
  badgeEl.innerHTML =
    `<span style="background:#4a9eff;padding:3px 10px;border-radius:5px;font-weight:700;margin-right:10px">${f.badge}</span>`
    + `<span style="color:#ccc">直接拖选文字</span>`
    + `<span style="color:#4a9eff;font-weight:600;margin-left:6px">→ ${f.label}</span>`
    + `<span style="color:#666;font-size:11px;margin-left:16px">Esc取消</span>`;
  document.body.appendChild(badgeEl);
  document.body.classList.add("bsf-active");
}

function cleanup() {
  activeFmt = null;
  document.body.classList.remove("bsf-active");
  if (badgeEl) { badgeEl.remove(); badgeEl = null; }
}

// ── CodeMirror helper ─────────────────────────────────────────────────
function getCM(editor) {
  if (!editor) return null;
  if (editor.cm)           return editor.cm;
  if (editor.codemirror)   return editor.codemirror;
  return null;
}

// ── Apply Format ──────────────────────────────────────────────────────
function applyFormat(editor, fmtKey) {
  const cm = getCM(editor);
  if (!cm) { new Notice("仅在编辑模式下可用"); cleanup(); return; }

  let ranges;
  try {
    ranges = cm.state
      ? cm.state.selection.ranges
      : (cm.listSelections ? cm.listSelections() : null);
  } catch (e) {
    new Notice("编辑器状态异常", 1000);
    cleanup();
    return;
  }

  const nonEmpty = ranges
    ? ranges.filter(r => { try { return !r.empty; } catch (e) { return false; } })
    : [];

  if (!nonEmpty.length) { cleanup(); return; }

  const fmt = FT[fmtKey];

  // 从后往前处理，避免行号偏移问题
  nonEmpty.sort((a, b) => {
    try {
      if (b.from.line !== a.from.line) return b.from.line - a.from.line;
      return b.from.ch - a.from.ch;
    } catch (e) { return 0; }
  });

  try {
    const doc = cm.state ? cm.state.doc : cm.getDoc();
    const changes = nonEmpty.map(r => {
      let text;
      try { text = doc.sliceString(r.from, r.to); }
      catch (e) { text = doc.getRange(r.from, r.to); }
      return { from: r.from, to: r.to, insert: fmt.wrap(text) };
    });
    cm.dispatch({ changes });
    new Notice(`✓ ${fmt.label}已应用`, 800);
  } catch (e) {
    console.error("[BSF] apply error:", e);
    new Notice("格式化失败", 2000);
  }

  cleanup();
}

// ── Bind editor: 监听 mouseup 事件 ───────────────────────────────────
function bindEditor(editor) {
  if (boundEditors.has(editor)) return;
  boundEditors.add(editor);

  const cm = getCM(editor);
  if (!cm) return;

  // 优先挂到编辑器的滚动容器上（能捕获鼠标放开事件）
  let target = null;
  try { target = cm.scrollDOM; } catch (e) {}
  if (!target) {
    try { target = cm.dom; } catch (e) {}
  }
  if (!target) {
    try { target = editor.containerEl; } catch (e) {}
  }

  if (target) {
    target.addEventListener("mouseup", () => {
      if (activeFmt) {
        applyFormat(editor, activeFmt);
      }
    }, true);
  }
}

// ── Show format menu (点击状态栏/图标时弹出) ─────────────────────────
function showFormatMenu(app) {
  // 防止重复弹出
  const existing = document.querySelector(".bsf-menu");
  if (existing) existing.remove();

  const menu = new Menu(app);

  KEYS.forEach(fmt => {
    const f = FT[fmt];
    menu.addItem(item => {
      item
        .setTitle(`${f.label}  (${f.badge})`)
        .setIcon(iconFor(fmt))
        .onClick(() => {
          activeFmt = fmt;
          showBadge(fmt);
          new Notice(
            `「${f.label}」已选中 — 接下来拖选文字自动套用\n（Esc取消）`,
            2500
          );
        });
    });
  });

  // 居中弹出菜单
  menu.showAtPosition({
    x: Math.floor(window.innerWidth  / 2 - 100),
    y: Math.floor(window.innerHeight / 2 - 80)
  });
}

function iconFor(fmt) {
  return {
    bold: "bold", italic: "italic", code: "code",
    highlight: "highlighter", strike: "strikethrough", link: "link"
  }[fmt] || "text";
}

// ── Plugin ────────────────────────────────────────────────────────────
class BoxSelectFormatPlugin extends Plugin {

  async onload() {
    console.log("[BSF] loaded v8");

    // 高亮编辑器边框样式
    const s = document.createElement("style");
    s.id = "bsf-style";
    s.textContent = [
      ".bsf-active .cm-editor",
        "{ outline: 2px solid rgba(74,158,255,0.75) !important;",
        "  outline-offset: -2px;",
        "  border-radius: 4px; }"
    ].join("");
    document.head.appendChild(s);

    // Esc 取消
    this.registerDomEvent(document, "keydown", e => {
      if (e.key === "Escape" && activeFmt) {
        cleanup();
        new Notice("已取消", 600);
      }
    });

    // 编辑器切换时重新绑定
    this.registerEvent(this.app.workspace.on("editor-change", editor => {
      if (editor) bindEditor(editor);
    }));
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      const ed = this.app.workspace.activeEditor?.editor;
      if (ed) bindEditor(ed);
    }));

    // 初始化当前编辑器
    const ed0 = this.app.workspace.activeEditor?.editor;
    if (ed0) bindEditor(ed0);

    // 左功能区图标
    this.addRibbonIcon("text-cursor", "Box Format — 框选格式化", () => {
      showFormatMenu(this.app);
    });

    // 命令面板命令（Ctrl+P → 搜索 "Box"）
    KEYS.forEach(fmt => {
      this.addCommand({
        id: `bsf-${fmt}`,
        name: `Box: ${FT[fmt].label}`,
        checkCallback: checking => {
          const editor = this.app.workspace.activeEditor?.editor;
          if (!editor) { if (!checking) new Notice("请先打开笔记", 1000); return false; }
          if (checking) return true;
          applyFormat(editor, fmt);
        }
      });
    });

    // 直接选格式命令（选完后进入拖选模式）
    KEYS.forEach(fmt => {
      this.addCommand({
        id: `bsf-direct-${fmt}`,
        name: `Box选格式: ${FT[fmt].label}`,
        checkCallback: checking => {
          if (!this.app.workspace.activeEditor?.editor) {
            if (!checking) new Notice("请先打开笔记", 1000);
            return false;
          }
          if (checking) return true;
          activeFmt = fmt;
          showBadge(fmt);
        }
      });
    });

    // 状态栏入口
    const el = this.addStatusBarItem();
    el.setText("📦 框选格式化");
    el.style.cssText = "font-size:12px;font-weight:600;color:#4a9eff;cursor:pointer;padding:0 6px;";
    el.addEventListener("click", () => { showFormatMenu(this.app); });

    // 设置页
    this.addSettingTab(new BsfSettingsTab(this.app, this));

    // 启动提示
    setTimeout(() => {
      new Notice("📦 Box Format 已加载！点击「📦 框选格式化」开始使用", 4000);
    }, 1500);
  }

  onunload() {
    cleanup();
    const s = document.getElementById("bsf-style");
    if (s) s.remove();
    console.log("[BSF] unloaded");
  }
}

// ── Settings Tab ─────────────────────────────────────────────────────
class BsfSettingsTab extends SettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName("Box Select Format").setHeading();

    const tip = containerEl.createDiv();
    tip.style.cssText = [
      "background:#1a1a2e;color:#fff;border-radius:10px;",
      "padding:14px 18px;font-size:13px;line-height:2;",
      "margin-bottom:14px;border:1.5px solid #4a9eff"
    ].join("");
    tip.innerHTML = [
      `<b style="color:#4a9eff">📦 使用步骤</b><br>`,
      `① 点击左下角「📦 框选格式化」或左侧图标<br>`,
      `② 弹出菜单 → 选择一个格式（如「高亮」）<br>`,
      `③ 屏幕底部出现提示条：直接拖选文字<br>`,
      `④ 松开鼠标 → 自动套用格式！<br>`,
      `⑤ Esc 可随时取消`,
    ].join("");
  }
}

module.exports = BoxSelectFormatPlugin;
