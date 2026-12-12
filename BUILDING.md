# 构建说明

以下命令在本源码根目录执行。源码版本为 1.0.1，电脑版与 Android 版共用；本文提供可复现的操作步骤，不表示已在所有平台构建成功，也不表示已完成手机真机验证。

## 环境要求

| 工具 | 要求 |
| --- | --- |
| Node.js | 22.12.0 或更新版本，建议 Node.js 24 LTS |
| npm | 使用所选 Node.js 随附版本，按 `package-lock.json` 安装 |
| Java | JDK 21，`JAVA_HOME` 指向自己的 JDK 安装位置 |
| Android SDK | Platform 36（`platforms;android-36`）、Build Tools 35.0.0（`build-tools;35.0.0`）及 platform-tools |
| Android 最低系统 | 配置为 minSdk 24，即 Android 7.0 |

Android SDK 位置通过本机 `ANDROID_HOME` 或未入库的 `android/local.properties` 配置；不要提交个人机器的绝对路径。Gradle 使用项目自带 Wrapper，首次构建需要联网下载 Gradle、Android Gradle Plugin 和 Maven 依赖。SDK 组件许可由构建者按 Android SDK 官方工具提示接受。

当前 `android/app/build.gradle` 已声明 Build Tools 35.0.0，Android 版本配置为 compileSdk / targetSdk 36。构建时仍以最终发布源码的配置和实际构建日志为准；具备上述工具不代表产物已经通过设备测试。

官方环境参考：<https://nodejs.org/>、<https://developer.android.com/studio>、<https://adoptium.net/>。这些公开 URL 不需要附带私钥或 token。

## 安装依赖与静态检查

```sh
npm ci
npm run check
```

`npm ci` 按锁文件安装依赖，可能运行 Electron 等构建依赖所需的安装步骤并下载运行时；请在受信任的项目副本中执行。它不会自动下载可选 AI 模型权重。`npm run check` 检查 Web 文件白名单、桌面打包资源配置和 JavaScript 语法，不能替代启动测试、手机权限测试或数据迁移测试。

## 桌面端

启动开发版：

```sh
npm run start:desktop
```

构建 Windows x64 便携包：

```sh
npm run build:win
```

预期输出目录为 `desktop-dist/`，按当前脚本生成 `WorldForge-Desktop-1.0.1-portable.exe`。便携包是可直接运行的桌面分发形式，不应据此称为已完成系统安装器测试。`npm run dist:win` 是同一构建的别名。

其他平台：

```sh
npm run build:mac
npm run build:linux
```

macOS 目标为 DMG，Linux 目标为 AppImage，输出同在 `desktop-dist/`。建议在目标系统上构建和验证；macOS 签名、公证及平台发布凭据需要发布者另行在本地配置，本文不提供或预设这些凭据。桌面会启动仅监听回环地址的本地服务，并使用独立 Electron 会话存储；数据备份应从应用功能完成。

## Android Capacitor 混合版

同步 Web 资源与原生工程：

```sh
npm run sync:android
```

构建未签名 Release APK：

```sh
npm run build:android
```

预期产物为 `android/app/build/outputs/apk/release/app-release-unsigned.apk`。现有脚本先静态检查，再执行 `cap sync android`，最后通过 Gradle Wrapper 调用 `assembleRelease`。没有发布签名配置时，这个 APK 不能直接当作可安装的正式更新包。

生成用于发布流程的 AAB：

```sh
npm run build:android:bundle
```

预期输出为 `android/app/build/outputs/bundle/release/app-release.aab`，发布前仍需配置合适的签名和完成相应平台检查。

如需独立测试调试包：

```sh
npm run build:android:debug
```

调试包输出为 `android/app/build/outputs/apk/debug/app-debug.apk`。调试签名通常与正式签名不同；已有正式版的设备应保留现有数据，不要卸载后改装调试包。

## 签名、覆盖更新与旧原生数据

应用标识必须保留为 `com.worldforge.app`；桌面标识为 `com.worldforge.desktop`。Android 正式更新还必须使用原发布签名身份，并采用可覆盖设备当前安装版本的 `versionCode`。源码当前版本号应与发布工程一起核对，显示版本名相同不保证可以覆盖更新。

签名私钥、签名口令、API Key 仅在本地保存，不进入仓库或公开分发材料。使用 Android SDK 的 `zipalign` 和 `apksigner` 或受信任的本地签名流程处理 Release APK，验签通过后再形成最终分发文件；不要将口令写入公开命令示例、构建日志或下载 URL。本文没有提供旧签名密钥。

Capacitor 数据使用 Web 存储，旧原生数据需要专门读取和迁移。源码现已加入只读 `LegacyData` 和设置中的“从原生测试版迁移数据”入口，提供旧世界列表、原始备份与用户发起迁入副本；Android 15 独立模拟器已验证复制迁移及旧库不变，实体手机仍需备份后验证，不会自动转换。旧版可能已丢失的 meta 和封面无法恢复。保留应用标识与签名、更新前备份、覆盖安装且不清除数据，是保护旧数据的必要步骤；若更新失败，先查明签名与版本原因，禁止把卸载作为常规修复步骤。

## 公开分发准备与验证边界

公开分发同时包括源码和安装包。准备最终材料时随附根目录 `LICENSE`、`THIRD_PARTY_NOTICES.md` 和整个 `LICENSES/`，并保留原有 `www/js/vendor/three-LICENSE.txt`。如果打包白名单未把许可目录嵌入二进制资源，必须在同一分发压缩包或下载材料中向接收者提供这些许可；不能假定新增文档会自动被 Electron 或 Capacitor 打包。

Electron 运行时附带的 `LICENSE`、`LICENSES.chromium.html` 等文件应随最终桌面发行物保留，若单文件打包改变可见性，也应提供可取得的配套副本。AndroidX 及其他 Gradle 传递依赖应以最终解析结果补充告知，当前材料覆盖边界详见第三方说明。

发布者应分别确认桌面启动、Android 签名和覆盖更新、核心功能、可选联网 AI、旧数据只读入口与导出迁移，再对最终源码及二进制做隐私检查。特别检查 API 配置、签名材料、个人备份和设备数据未被带入。只报告实际完成的测试；尚未完成的测试保留“待验证”，不要写成真机实测通过。

## 版本号

版本只在 `package.json` 的 `version` 中手工填写，其余位置由脚本同步：

```sh
npm run version:sync
```

该脚本把版本写入 `www/index.html` 的资源版本参数与侧栏显示、`www/js/util.js` 的备用版本、`android/app/build.gradle` 的 `versionName` 与 `versionCode`，以及 `package-lock.json`。`npm run check` 会校验这些位置与 `package.json` 一致，不一致时直接失败。

`versionCode` 按 `主版本 × 1000000 + 次版本 × 1000 + 修订号` 计算，次版本和修订号须小于 1000。公开发布过的 Android 版本使用 1 到 99（1.0.99 为 99），1.0.1 从 1000001 开始，因此已安装旧版的设备仍可直接覆盖安装。
