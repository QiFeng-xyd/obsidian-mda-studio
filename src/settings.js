import { PluginSettingTab, Setting } from 'obsidian'

export const DEFAULTS = {
  /** 界面语言：auto / zh / en */
  language: 'auto',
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
    const t = this.plugin.t()
    containerEl.empty()

    new Setting(containerEl)
      .setName(t.settingLanguageName)
      .setDesc(t.settingLanguageDesc)
      .addDropdown((d) =>
        d
          .addOption('auto', t.settingLanguageAuto)
          .addOption('zh', t.settingLanguageZh)
          .addOption('en', t.settingLanguageEn)
          .setValue(this.plugin.settings.language || 'auto')
          .onChange(async (v) => {
            this.plugin.settings.language = v
            await this.plugin.saveSettings()
            this.plugin.refreshLocale?.()
            this.display()
          }))

    new Setting(containerEl)
      .setName(t.settingLatexName)
      .setDesc(t.settingLatexDesc)
      .addText((input) => input
        .setPlaceholder('xelatex')
        .setValue(this.plugin.settings.latexPath)
        .onChange(async (v) => {
          this.plugin.settings.latexPath = v.trim() || 'xelatex'
          await this.plugin.saveSettings()
        }))

    new Setting(containerEl)
      .setName(t.settingPdfOutputName)
      .setDesc(t.settingPdfOutputDesc)
      .addDropdown((d) =>
        d
          .addOption('beside', t.settingPdfBeside)
          .addOption('temp', t.settingPdfTemp)
          .setValue(this.plugin.settings.pdfOutput)
          .onChange(async (v) => {
            this.plugin.settings.pdfOutput = v
            await this.plugin.saveSettings()
          }))

    new Setting(containerEl)
      .setName(t.settingAutoSaveName)
      .setDesc(t.settingAutoSaveDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoSave)
          .onChange(async (v) => {
            this.plugin.settings.autoSave = v
            await this.plugin.saveSettings()
          }))

    new Setting(containerEl)
      .setName(t.settingDefaultModeName)
      .addDropdown((d) =>
        d
          .addOption('split', t.settingModeSplit)
          .addOption('editor', t.settingModeEditor)
          .addOption('preview', t.settingModePreview)
          .setValue(this.plugin.settings.defaultMode)
          .onChange(async (v) => {
            this.plugin.settings.defaultMode = v
            await this.plugin.saveSettings()
          }))

    new Setting(containerEl)
      .setName(t.settingScrollSyncName)
      .setDesc(t.settingScrollSyncDesc)
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.scrollSync)
          .onChange(async (v) => {
            this.plugin.settings.scrollSync = v
            await this.plugin.saveSettings()
          }))

    containerEl.createEl('p', {
      cls: 'setting-item-description',
      text: t.settingExtTip
    })
  }
}
