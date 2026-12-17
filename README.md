# 世界锻造 WorldForge

用于世界观设定、资料管理与写作的本地应用。本源码版本为 **1.0.1**，电脑版与 Android 版共用同一版本号；桌面端使用 Electron，Android 端采用 Capacitor 加载同一套 Web 功能。

本仓库是面向公开分发的源码，与 [Releases](https://github.com/sislives/World-Forging/releases) 中的安装包对应。手机端已恢复 Capacitor 混合界面。Android 15 MuMu 独立实例已验证启动、四个插件、原生HTTP、地图Worker生成与取消、返回、旧库只读迁移及下载兜底。系统SAF直接写入与实际软键盘避让仍有环境限制，详见 [TESTING.md](TESTING.md)；未覆盖所有实体手机。

## 下载安装 / Downloads

前往 [Releases](https://github.com/sislives/World-Forging/releases) 下载安装包。当前为公开测试版，使用前请先备份资料。

Download installers from [Releases](https://github.com/sislives/World-Forging/releases). This is a public test release; please back up your data first.

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Windows | `WorldForge-Desktop-1.0.1-portable.exe` | 64 位便携版，无需安装，下载后直接运行 |
| Android | `WorldForge-Android-1.0.1.apk` | 系统要求 Android 7.0 及以上，下载后打开文件安装 |

Windows 版未做代码签名，首次运行时系统可能弹出安全提示。Android 1.0.1 正式 APK 已使用与旧正式版相同的证书签名，versionCode 为 1000001；调试包签名不同，不能与正式包直接互相覆盖。覆盖安装旧版前请先导出备份，并阅读下文“手机升级与旧数据”。发布附件中的 SHA-256 清单用于检查下载完整性，实际可用文件以 Releases 页面为准。

## 功能与数据

- 世界观资料、人物与关系、时间线、地图、写作及文档导入等功能使用随包的 Web 页面。
- 主要业务数据保存在当前设备的 IndexedDB 等本地存储中。请定期使用应用的导出、备份功能保存副本；更换设备或运行环境不等于自动迁移数据。
- 云端 AI 为可选功能，需要自行填写服务地址、模型和 API Key。API 设置在设备本地保存；调用时会向所配置的服务商发送必要的认证信息、提示词及所选上下文。请只填写自己信任的 HTTPS 服务地址。
- 可选的设备端 AI 会联网获取 Transformers.js、运行时文件及所选模型。源码和安装包不捆绑模型权重，下载地址及镜像可能受网络条件影响；模型下载和使用须遵守相应模型条款。普通资料编辑不要求启用 AI。

## 界面语言 / Interface language

在 **设置 → 语言** 中选择 **中文 / English / 跟随系统**。切换后页面会重新载入；已保存的世界数据不会被转换或重写。自动模式优先采用系统语言列表中的中文或英文，均不匹配时使用英文。

Choose **Chinese / English / Follow system** under **Settings → Language**. Changing the language reloads the interface without rewriting saved worlds. Automatic mode follows the first supported language in the system preferences and falls back to English.

- 英文模式提供英文界面、新建条目模板、灵感工坊词库、新建历法、示例世界与 AI 提示词；导出的文稿及分享页界面标签使用导出时的语言。
- 已有条目正文、名称、标签、自定义类型与字段、历法名称不会自动翻译。中文世界切换到英文界面后仍保留中文内容。
- 英文规则分析主要支持 Markdown 标题、字段名与关键词，不等同于完整的自然语言实体识别。内置小型本地模型偏重中文，英文质量未作保证；云端 AI 质量取决于用户配置的服务与模型。
- English mode includes interface labels, new entry templates, Studio word banks, new calendars, sample content and AI prompts. Existing world content is not translated. English rule-based import uses headings, fields and keywords; the small on-device models are Chinese-oriented and their English output quality is not guaranteed.

开发者可在 `www/js/i18n-en.js` 中补充英文词条；`@content` 保存随语言切换的新建内容。用户内容应显式标注为不参与界面翻译，不能用词库替换用户数据。

## 手机升级与旧数据

Android 应用标识保留为 `com.worldforge.app`。已有安装应使用**相同应用标识、同一签名身份和符合 Android 升级规则的 versionCode**覆盖更新；不要为了安装而卸载旧版、清除应用数据或更换签名。源码的 `versionName` 与设备已有版本的显示名称不能代替 `versionCode` 判断升级条件。

旧原生版本的数据库与 Capacitor Web 数据库结构不同，保留应用标识只能保留升级身份，不能保证自动转换数据。源码现已加入只读 `LegacyData` 访问与设置中的“从原生测试版迁移数据”入口，提供查看旧世界、保存原始备份和由用户发起迁入副本的支持；已在独立 Android 15 模拟器测试库验证，迁移由用户主动发起，不是自动迁移。旧版可能已丢失的大纲、设置等 meta 或封面数据无法凭此恢复。更新前先从旧版导出备份；如签名不匹配或版本号不满足升级条件，应停止安装并检查发布配置，保留原应用。

## 开发与构建

需要 Node.js **22.12.0 或更新版本**，建议使用 **Node.js 24 LTS**。Android 还需要 **JDK 21、Android SDK Platform 36、Build Tools 35.0.0**。构建步骤、产物位置和签名说明见 [BUILDING.md](BUILDING.md)。

在源码根目录运行：

```sh
npm ci
npm run check
npm run start:desktop
```

生成 Windows 桌面便携包：

```sh
npm run build:win
```

生成 Android 未签名 Release APK：

```sh
npm run build:android
```

Release APK 需要由发布者在本地另行签名才能安装或覆盖更新；本源码不提供发布私钥、口令或已有 API Key。调试包与正式包的签名通常不同，不应用调试包覆盖已有正式安装。其他平台及 AAB 构建方法见 [BUILDING.md](BUILDING.md)。

## 隐私与公开分发

发布私钥、签名口令、API Key 及个人数据应仅留在发布者或使用者的本地环境，不应复制到源码、安装包附属资料、日志或截图。本仓库不应包含旧密钥；发布前仍应对最终源码和安装包逐件检查，不能仅凭本文认定所有产物已完成扫描。安装包无需预置个人 API 配置。

本文和许可来源记录中的官方 URL 仅用于查阅和获取公开依赖，不应附带账号、密码、token 或其他 secret。发布状态以实际的 [Releases](https://github.com/sislives/World-Forging/releases) 页面为准。

## 许可证

项目自身代码采用已有的 [ISC License](LICENSE)。第三方组件保留各自许可证，不由项目 ISC 许可替代。已收集的正文见 [LICENSES](LICENSES/)，对应版本、用途和覆盖限制见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

源码和二进制分发均应随附 `LICENSE`、`THIRD_PARTY_NOTICES.md` 与完整 `LICENSES/`。Electron 的 `LICENSE`、Chromium 的 `LICENSES.chromium.html` 等运行时自带告知也必须保留。当前许可材料存在明确记录的缺口，不代表已完成全部第三方权利清查。
