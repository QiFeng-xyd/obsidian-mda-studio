import { PluginSettingTab, Setting } from 'obsidian'

export const DEFAULTS = {
  /** xelatex 可执行文件名或完整路径 */
  latexPath: 'xelatex',
  /** PDF 落在哪：beside = 笔记旁边（与书名同名）；temp = 只在临时目录打开 */
  pdfOutput: 'beside',
  /** 编辑后自动保存 */
  autoSave: true,
  /** 自动保存防抖（毫秒） */
  autoSaveDelay: 1600,
  /** 预览渲染防抖（毫秒） */
  renderDelay: 180,
  /** 默认视图模式：split / editor / preview */
  defaultMode: 'split',
  /** 编辑与预览滚动同步 */
  scrollSync: true,
  /** 分栏比例（编辑区占宽度的比例） */
  splitRatio: 0.5,
  /** 左侧大纲是否展开 */
  outlineVisible: true
}

export class MdaSettingsTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin)
    this.plugin = plugin
  }

  display() {
    const { containerEl } = this
    containerEl.empty()

    new Setting(containerEl)
      .setName('xelatex 路径')
      .setDesc('留空或填 xelatex 即在 PATH 里查找；编译失败时可在设置里改成绝对路径。')
      .addText((t) => t
        .setPlaceholder('xelatex')
        .setValue(this.plugin.settings.latexPath)
        .onChange(async (v) => {
          this.plugin.settings.latexPath = v.trim() || 'xelatex'
          await this.plugin.saveSettings()
        }))

    new Setting(containerEl)
      .setName('PDF 保存位置')
      .setDesc('编译在系统临时目录里进行，只有最终的 PDF 会被拷进 vault。')
      .addDropdown((d) => d
        .addOption('beside', '笔记旁边（与笔记/书名同名）')
        .addOption('temp', '不落盘，只打开临时文件')
        .setValue(this.plugin.settings.pdfOutput)
        .onChange(async (v) => {
          this.plugin.settings.pdfOutput = v
          await this.plugin.saveSettings()
        }))

    new Setting(containerEl)
      .setName('自动保存')
      .setDesc('停止输入或离开笔记时保存。关闭自动保存后，可用 Ctrl/Cmd+S 保存，离开时的未保存改动仍可通过命令恢复。')
      .addToggle((t) => t
        .setValue(this.plugin.settings.autoSave)
        .onChange(async (v) => {
          this.plugin.settings.autoSave = v
          await this.plugin.saveSettings()
        }))

    new Setting(containerEl)
      .setName('默认视图')
      .addDropdown((d) => d
        .addOption('split', '分栏（编辑 + 预览）')
        .addOption('editor', '仅编辑')
        .addOption('preview', '仅预览')
        .setValue(this.plugin.settings.defaultMode)
        .onChange(async (v) => {
          this.plugin.settings.defaultMode = v
          await this.plugin.saveSettings()
        }))

    new Setting(containerEl)
      .setName('滚动同步')
      .setDesc('按标题锚点对齐编辑区与预览区的滚动位置。')
      .addToggle((t) => t
        .setValue(this.plugin.settings.scrollSync)
        .onChange(async (v) => {
          this.plugin.settings.scrollSync = v
          await this.plugin.saveSettings()
        }))

    containerEl.createEl('p', {
      cls: 'setting-item-description',
      text: '提示：.mda 文件需要在「设置 → 文件与链接 → 检测所有文件扩展名」打开后才会出现在文件树里。'
    })
  }
}
