import {
	Plugin,
	Editor,
	App,
	SettingTab,
	Setting,
	Menu,
	Notice,
} from "obsidian";

// ─────────────────────────────────────────────
//  Format Definitions
// ─────────────────────────────────────────────
type FormatKey = "bold" | "italic" | "code" | "highlight" | "strike" | "link";

const FT: Record<FormatKey, { label: string; badge: string; wrap: (t: string) => string }> = {
	bold:      { label: "加粗",    badge: "B", wrap: (t) => `**${t}**` },
	italic:    { label: "斜体",    badge: "I", wrap: (t) => `*${t}*` },
	code:      { label: "行内代码", badge: "`", wrap: (t) => `\`${t}\`` },
	highlight: { label: "高亮",    badge: "H", wrap: (t) => `==${t}==` },
	strike:    { label: "删除线",  badge: "S", wrap: (t) => `~~${t}~~` },
	link: {
		label: "链接",
		badge: "K",
		wrap: (t) =>
			/^\[.+?\]\(.+?\)$/.test(t)
				? t.replace(/^\[(.+?)\]\(.+?\)$/, "$1")
				: `[${t}](url)`,
	},
};
const ALL_FORMATS = Object.keys(FT) as FormatKey[];

// ─────────────────────────────────────────────
//  Shared State
// ─────────────────────────────────────────────
let activeFmt: FormatKey | null = null;
let badgeEl: HTMLElement | null = null;
const boundEditors = new WeakSet<Editor>();

function detectHotkey(e: KeyboardEvent): FormatKey | null {
	if (e.ctrlKey || e.metaKey) {
		if (e.key === "b" || e.key === "B") return "bold";
		if (e.key === "i" || e.key === "I") return "italic";
		if (e.key === "e" || e.key === "E") return "code";
		if (e.key === "k" || e.key === "K") return "link";
		if (e.shiftKey && (e.key === "h" || e.key === "H")) return "highlight";
		if (e.shiftKey && (e.key === "s" || e.key === "S")) return "strike";
	}
	return null;
}

function showBadge(fmt: FormatKey) {
	if (badgeEl) badgeEl.remove();
	badgeEl = document.createElement("div");
	const f = FT[fmt];
	badgeEl.style.cssText = `
    position:fixed;bottom:36px;right:28px;
    background:rgba(20,20,40,0.94);color:#fff;
    border-radius:8px;padding:8px 16px;
    font-size:13px;font-family:inherit;
    pointer-events:none;z-index:99999;
    box-shadow:0 4px 20px rgba(0,0,0,0.4);
    border:1px solid rgba(125,211,252,0.3);
    display:flex;align-items:center;gap:10px;
  `;
	badgeEl.innerHTML = `
    <span style="background:#4a9eff;padding:3px 9px;border-radius:5px;font-weight:700;font-size:11px;letter-spacing:0.05em">${f.badge}</span>
    <span>拖动框选 → <b>${f.label}</b></span>
  `;
	document.body.appendChild(badgeEl);
	document.body.classList.add("bsf-active");
}

function cleanup() {
	activeFmt = null;
	document.body.classList.remove("bsf-active");
	if (badgeEl) { badgeEl.remove(); badgeEl = null; }
}

// ─────────────────────────────────────────────
//  Per-Editor Binding
// ─────────────────────────────────────────────
function bindEditor(editor: Editor) {
	if (boundEditors.has(editor)) return;
	boundEditors.add(editor);

	// Monkey-patch handleMouseUp — safe because we call the original after
	const original = (editor as any).handleMouseUp;
	(editor as any).handleMouseUp = function (this: Editor, info: any, event: MouseEvent) {
		const result = original?.call(this, info, event);
		if (activeFmt) applyAndCleanup(editor);
		return result;
	};
}

function applyAndCleanup(editor: Editor) {
	const cm = (editor as any).cm as any;
	if (!cm) { cleanup(); return; }

	const ranges = cm.state.selection.ranges;
	const hasSelection = ranges && ranges.some((r: any) => !r.empty);
	if (!hasSelection) { cleanup(); return; }

	const fmt = FT[activeFmt as FormatKey];
	const sorted = [...ranges]
		.filter((r: any) => !r.empty)
		.sort((a: any, b: any) => {
			if (b.from.line !== a.from.line) return b.from.line - a.from.line;
			return b.from.ch - a.from.ch;
		});

	cm.dispatch({
		changes: sorted.map((r: any) => ({
			from: r.from,
			to: r.to,
			insert: fmt.wrap(cm.state.doc.sliceString(r.from, r.to)),
		})),
	});

	new Notice(`✓ ${fmt.label}已应用`, 900);
	cleanup();
}

// ─────────────────────────────────────────────
//  Plugin
// ─────────────────────────────────────────────
export default class BoxSelectFormatPlugin extends Plugin {
	async onload() {
		injectStyles();
		this.registerKeyListeners();
		this.registerEditorSetup();
		this.addCommands();
		this.addRibbonButton();
		this.addStatusBar();
		this.addSettingTab();
	}

	// 按住 Ctrl+B/I 等 → 激活格式模式，显示提示
	private registerKeyListeners() {
		document.addEventListener("keydown", (e) => {
			if (e.repeat) return;
			if (!this.app.workspace.activeEditor) return;
			const fmt = detectHotkey(e);
			if (!fmt) return;
			activeFmt = fmt;
			showBadge(fmt);
		}, { capture: true });

		// 松开按键 → 取消激活
		document.addEventListener("keyup", (e) => {
			if (!activeFmt) return;
			if (detectHotkey(e) === activeFmt) return; // still held
			cleanup();
		}, { capture: true });

		window.addEventListener("blur", cleanup);
	}

	// 对所有打开的编辑器绑定 mouseup 处理
	private registerEditorSetup() {
		this.registerEvent(
			this.app.workspace.on("editor-change", (editor: Editor) => {
				if (editor) bindEditor(editor);
			})
		);
		const active = this.app.workspace.activeEditor?.editor;
		if (active) bindEditor(active);
	}

	// 传统命令（先选文字，再执行命令）
	private addCommands() {
		ALL_FORMATS.forEach((fmt) => {
			this.addCommand({
				id: `bsf-${fmt}`,
				name: `${FT[fmt].label}所选（先选文字再执行）`,
				hotkeys: [hotkeyFor(fmt)],
				editorCallback: (editor) => this.applyFormat(editor, fmt),
			});
		});
	}

	applyFormat(editor: Editor, fmt: FormatKey) {
		const cm = (editor as any).cm as any;
		if (!cm) { new Notice("仅在编辑模式下可用"); return; }
		const ranges = cm.state.selection.ranges;
		if (ranges.every((r: any) => r.empty)) {
			new Notice("请先选择文字", 1200); return;
		}
		const fn = FT[fmt].wrap;
		const sorted = [...ranges].filter((r: any) => !r.empty).sort((a: any, b: any) => {
			if (b.from.line !== a.from.line) return b.from.line - a.from.line;
			return b.from.ch - a.from.ch;
		});
		cm.dispatch({
			changes: sorted.map((r: any) => ({
				from: r.from, to: r.to,
				insert: fn(cm.state.doc.sliceString(r.from, r.to)),
			})),
		});
		new Notice(`✓ ${FT[fmt].label}已应用`, 800);
	}

	// 左侧功能区按钮
	private addRibbonButton() {
		this.addRibbonIcon("text-cursor-input", "Box Format — 选格式后拖选", () => {
			const editor = this.app.workspace.activeEditor?.editor;
			if (!editor) { new Notice("请先打开笔记"); return; }
			const menu = new Menu(this.app);
			menu.addTitle("Box Format — 选格式 → 拖选");
			ALL_FORMATS.forEach((fmt) => {
				const f = FT[fmt];
				menu.addItem((item) => {
					item.setTitle(`${f.label}  ${hotkeyDesc(fmt)}`)
						.setIcon(iconFor(fmt))
						.onClick(() => {
							activeFmt = fmt;
							showBadge(fmt);
							new Notice(`「${f.label}」— 直接拖选文字即可套用`, 2000);
						});
				});
			});
			const el = editor.getViewAdapter?.()?.getContainerEl?.();
			const rect = el?.getBoundingClientRect?.();
			if (rect) menu.showAtPosition({ x: rect.left + rect.width / 2, y: rect.top + 80 });
			else menu.showAtPosition({ x: window.innerWidth / 2, y: 120 });
		});
	}

	private addStatusBar() {
		const el = this.addStatusBarItem();
		el.setText("Box Format: Ctrl+B → 拖选自动加粗");
		el.style.cssText = "font-size:11px;opacity:0.45;";
	}

	private addSettingTab() {
		this.addSettingTab(new BsfSettingsTab(this.app, this));
	}
}

// ─────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────
function hotkeyFor(fmt: FormatKey) {
	switch (fmt) {
		case "bold":      return { modifiers: ["Ctrl"], key: "B" };
		case "italic":    return { modifiers: ["Ctrl"], key: "I" };
		case "code":      return { modifiers: ["Ctrl"], key: "E" };
		case "highlight": return { modifiers: ["Ctrl", "Shift"], key: "H" };
		case "strike":    return { modifiers: ["Ctrl", "Shift"], key: "S" };
		case "link":      return { modifiers: ["Ctrl"], key: "K" };
	}
}
function hotkeyDesc(fmt: FormatKey) {
	switch (fmt) {
		case "bold": return "Ctrl+B"; case "italic": return "Ctrl+I";
		case "code": return "Ctrl+E"; case "highlight": return "Ctrl+Shift+H";
		case "strike": return "Ctrl+Shift+S"; case "link": return "Ctrl+K";
	}
}
function iconFor(fmt: FormatKey) {
	switch (fmt) {
		case "bold": return "bold"; case "italic": return "italic";
		case "code": return "code"; case "highlight": return "highlighter";
		case "strike": return "strikethrough"; case "link": return "link";
	}
}

function injectStyles() {
	if (document.getElementById("bsf-style")) return;
	const s = document.createElement("style");
	s.id = "bsf-style";
	s.textContent = `
.bsf-active .CodeMirror-editor {
  outline: 2px solid rgba(74,158,255,0.65) !important;
  outline-offset: -3px;
  border-radius: 4px;
}
`;
	document.head.appendChild(s);
}

// ─────────────────────────────────────────────
//  Settings Tab
// ─────────────────────────────────────────────
class BsfSettingsTab extends SettingTab {
	plugin: BoxSelectFormatPlugin;
	constructor(app: App, plugin: BoxSelectFormatPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}
	display() {
		const { containerEl } = this;
		containerEl.empty();
		new Setting(containerEl).setName("Box Select Format").setHeading();

		const tip = containerEl.createDiv();
		tip.style.cssText = "background:#388bfd;color:#fff;border-radius:8px;padding:12px 16px;font-size:13px;line-height:1.8;margin-bottom:12px;";
		tip.innerHTML = `<b>用法：</b>直接按格式快捷键（如 Ctrl+B）→ 鼠标拖选文字 → <b>选完自动套用格式</b>，无需第二步。框选多行时每行同步格式化。`;

		const table = containerEl.createDiv();
		table.style.cssText = "font-size:13px;line-height:2;";
		table.innerHTML = `
<style>#bsft td{padding:4px 8px;border-bottom:1px solid var(--border-color);vertical-align:middle}#bsft td:first-child{width:140px}</style>
<table id="bsft"><tbody>
  <tr><td><kbd style="background:var(--background-modifier-border);padding:2px 8px;border-radius:4px;">Ctrl+B</kbd></td><td>加粗</td><td><code>**text**</code></td></tr>
  <tr><td><kbd style="background:var(--background-modifier-border);padding:2px 8px;border-radius:4px;">Ctrl+I</kbd></td><td>斜体</td><td><code>*text*</code></td></tr>
  <tr><td><kbd style="background:var(--background-modifier-border);padding:2px 8px;border-radius:4px;">Ctrl+E</kbd></td><td>行内代码</td><td><code>\`text\`</code></td></tr>
  <tr><td><kbd style="background:var(--background-modifier-border);padding:2px 8px;border-radius:4px;">Ctrl+Shift+H</kbd></td><td>高亮</td><td><code>==text==</code></td></tr>
  <tr><td><kbd style="background:var(--background-modifier-border);padding:2px 8px;border-radius:4px;">Ctrl+Shift+S</kbd></td><td>删除线</td><td><code>~~text~~</code></td></tr>
  <tr><td><kbd style="background:var(--background-modifier-border);padding:2px 8px;border-radius:4px;">Ctrl+K</kbd></td><td>链接</td><td><code>[text](url)</code></td></tr>
</tbody></table>`;
	}
}
