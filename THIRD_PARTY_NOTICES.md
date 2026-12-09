# 第三方组件与许可证说明

本项目自身代码沿用根目录 [ISC License](LICENSE)。以下组件的版权和许可由其权利人保留，项目 ISC 许可不替代第三方许可。本文按当前源码和浏览器捆绑文件核对，**不宣称已完成所有构建、平台依赖、素材和模型的完整权利清查**。

## 已收集的直接分发组件

| 组件 | 版本与用途 | 许可与本地正文 |
| --- | --- | --- |
| three.js | 0.160.1，`www/js/vendor/three-0.160.1.min.js`，地图/三维相关前端功能 | MIT；原有 `www/js/vendor/three-LICENSE.txt` 保持原样，另复制至 [LICENSES/three-0.160.1-LICENSE.txt](LICENSES/three-0.160.1-LICENSE.txt) |
| Mammoth | 1.8.0，`www/js/mammoth.min.js`，DOCX 导入 | BSD-2-Clause；[完整 LICENSE](LICENSES/mammoth-1.8.0/LICENSE) |
| Capacitor Core | 8.5.3，混合应用 Web 运行时 | MIT；[LICENSE](LICENSES/capacitor-core-8.5.3/LICENSE) |
| Capacitor Android | 8.5.3，Android 容器 | MIT；[LICENSE](LICENSES/capacitor-android-8.5.3/LICENSE) |
| tslib | 2.8.1，锁文件中 Capacitor Core 所需运行时辅助库 | 0BSD；[LICENSE](LICENSES/tslib-2.8.1/LICENSE.txt) |
| Cordova Android | 14.0.1，Android 工程所声明的兼容层版本 | Apache-2.0；[LICENSE](LICENSES/cordova-android-14.0.1/LICENSE) 和 [NOTICE](LICENSES/cordova-android-14.0.1/NOTICE) |
| AndroidX | 当前 Android 构建声明的 AndroidX 模块与传递依赖 | AndroidX 项目主要采用 Apache-2.0；通用条款见上述 Apache 正文，最终逐 artifact 的版权/NOTICE 尚未收齐，见下文 |
| Electron / Chromium | Electron 45.5.0 桌面运行时及其内置 Chromium、Node.js 等 | Electron 自身 MIT；Chromium 及内置组件采用多种许可。以 Electron 发行物随带 `LICENSE`、`LICENSES.chromium.html` 等完整告知为准，须随桌面发行物保留；此目录没有重建或替代这份组件清单 |

## Mammoth 浏览器捆绑依赖

`www/js/mammoth.min.js` 与官方 npm `mammoth@1.8.0` tarball 中 `mammoth.browser.min.js` 逐字节一致。其未压缩浏览器发行物的文件头明确列出以下 16 个模块；这是实际浏览器包清单，不等同于 Mammoth 在 Node.js 环境中的全部依赖树。

| 模块 | 捆绑标记版本 | 许可 | 保存的材料 |
| --- | --- | --- | --- |
| `@xmldom/xmldom` | 0.8.6 | MIT | [LICENSE](LICENSES/xmldom-xmldom-0.8.6/LICENSE) |
| `base64-js` | 1.5.1 | MIT | [LICENSE](LICENSES/base64-js-1.5.1/LICENSE) |
| `bluebird` | 3.4.7 | MIT | [LICENSE](LICENSES/bluebird-3.4.7/LICENSE) |
| `buffer` | 4.9.1 | MIT | [LICENSE](LICENSES/buffer-4.9.1/LICENSE) |
| `dingbat-to-unicode` | 1.0.1 | BSD-2-Clause（包声明） | [官方包声明](LICENSES/dingbat-to-unicode-1.0.1/package-license-declaration.json)；[上游 2026-09-19 后补的完整版权与许可（含来源及限制）](LICENSES/dingbat-to-unicode-1.0.1/LICENSE-upstream-2026-09-19.txt)；npm 归档及 js-1.0.1 标签均无 LICENSE，尚未证实后补正文适用于原始 1.0.1，历史版本缺口仍保留 |
| `ieee754` | 1.1.8 | BSD-3-Clause | [LICENSE](LICENSES/ieee754-1.1.8/LICENSE) |
| `inherits` | 2.0.1 | ISC | [LICENSE](LICENSES/inherits-2.0.1/LICENSE) |
| `isarray` | 1.0.0 | MIT | 官方包没有独立 LICENSE；[README 许可节全文](LICENSES/isarray-1.0.0/LICENSE-from-README.txt) |
| `jszip` | 3.7.1 | MIT 或 GPL-3.0-or-later；本项目选择 MIT 路径 | [上游完整双许可文件](LICENSES/jszip-3.7.1/LICENSE.markdown)，包含 MIT 与 GPL 正文，保留原文不代表本项目选择 GPL |
| `lop` | 0.4.1 | BSD-2-Clause | [LICENSE](LICENSES/lop-0.4.1/LICENSE) |
| `mammoth` | 1.8.0 | BSD-2-Clause | [LICENSE](LICENSES/mammoth-1.8.0/LICENSE) |
| `option` | 0.2.4 | BSD-2-Clause | [LICENSE](LICENSES/option-0.2.4/LICENSE) |
| `process` | 0.11.9 | MIT | [LICENSE](LICENSES/process-0.11.9/LICENSE) |
| `underscore` | 1.13.1 | MIT | [LICENSE](LICENSES/underscore-1.13.1/LICENSE) |
| `util` | 0.10.3 | MIT | [LICENSE](LICENSES/util-0.10.3/LICENSE) |
| `xmlbuilder` | 10.0.0 | MIT | [LICENSE](LICENSES/xmlbuilder-10.0.0/LICENSE) |

### JSZip 内嵌组件

Mammoth 中嵌入的 JSZip 压缩文件也与官方 `jszip@3.7.1` 的 `dist/jszip.min.js` 完整匹配。该 JSZip 浏览器发行物又包含下列代码，不能仅凭外层文件头认为许可已经全部覆盖。

| 组件 | 版本识别依据 | 许可与材料 |
| --- | --- | --- |
| pako | 内嵌的 15 个 `lib/` 模块与官方 1.0.5 源码去除首尾空白后逐项匹配；这是源码识别，不是恢复出的原始锁文件 | MIT AND Zlib；[MIT LICENSE](LICENSES/pako-1.0.5/LICENSE)；另将源码中 Jean-loup Gailly、Mark Adler 等人的完整 zlib 告知原样保存为 [ZLIB-NOTICE.txt](LICENSES/pako-1.0.5/ZLIB-NOTICE.txt) |
| lie | JSZip 的范围为 `~3.3.0`，浏览器代码经转换；许可采用官方 3.3.0 版本作来源，未证明原始构建精确解析版本 | MIT；[license.md](LICENSES/lie-3.3.0/license.md) |
| immediate | lie 依赖范围 `~3.0.5`，内嵌代码存在浏览器分支转换；以官方 3.0.6 作为许可参考版本，未证明原始构建精确解析版本 | MIT；[LICENSE.txt](LICENSES/immediate-3.0.6/LICENSE.txt) |
| set-immediate-shim | 内嵌源码与官方 1.0.1 `index.js` 匹配 | MIT；官方包仅给出 [README 许可声明](LICENSES/set-immediate-shim-1.0.1/LICENSE-from-README.txt)。另保存 [上游当前完整 MIT](LICENSES/set-immediate-shim-1.0.1/LICENSE-upstream-current.txt)，明确它来自当前 master，未认定为该旧版本原始许可 |

JSZip 的 Node.js 依赖还声明 `readable-stream`，但所核对的浏览器发行物把它映射到内部的 `stream` 适配模块；没有据此把完整 Node.js `readable-stream` 依赖树列作已捆绑内容。同理，`argparse`、`path-is-absolute`、`duck` 及 Browserify 工具本身未出现在核对出的外层 16 项实际模块清单中；其构建/Node.js 用途不等同于随浏览器包分发。

## Android 与桌面构建依赖的覆盖边界

Android 配置声明了 Activity 1.11.0、AppCompat 1.7.1、CoordinatorLayout 1.3.0、Core 1.17.0、Fragment 1.8.9、Core SplashScreen 1.2.0、WebKit 1.14.0 等 AndroidX 版本变量。Gradle 实际解析结果可能包含其他模块和不同的传递版本。这里提供 Apache-2.0 条款与 Cordova NOTICE，并未逐一下载 AndroidX AAR/JAR 内的 `META-INF` 版权材料，也未生成最终 Android runtime 依赖清单。构建工具、测试依赖及 Gradle 插件也不构成已完整收集的许可集。

`npm ci` 安装的 Capacitor CLI、electron-builder 等工具及其依赖有各自许可，多数属于构建环境。当前收集不覆盖整个 `package-lock.json` 的开发依赖闭包，也不替代 Electron 自带的 Chromium/Node.js 第三方告知。不要在重新封装、单文件压缩或精简发行物时删除运行时许可文件。

## 可选联网 AI 与模型

Web 代码可按需联网加载 `@huggingface/transformers` 3.4.1（Transformers.js，Apache-2.0）及其所需运行时，如 ONNX Runtime（MIT）相关文件；这些外部 AI 库和模型权重未作为当前源码中的本地库文件收集到 `LICENSES/`，也未捆绑模型权重。首次启用可能从 CDN、Hugging Face、ModelScope 或所选镜像下载，网络可用性与下载源策略可能变化。

模型权重、分词器、配置和运行时文件分别受其提供方条款约束，不能推定都采用项目 ISC 或同一种开源许可。离线再分发这些文件时应重新核对具体版本、完整许可证、NOTICE 和模型卡；本说明没有为所有可选模型取得分发授权。云端 AI 服务另按用户所选服务商条款使用，API Key 由用户在本地配置并在调用时提交至相应服务商。

参考官方项目：<https://github.com/huggingface/transformers.js>、<https://github.com/microsoft/onnxruntime>、<https://capacitorjs.com/>、<https://cordova.apache.org/>、<https://developer.android.com/jetpack/androidx>、<https://www.electronjs.org/>。许可核查请求只访问公开 URL，不传递个人 API Key 或其他 secret。

## 取证方式、已知缺口与分发要求

2026-12-03 从官方 `https://registry.npmjs.org/` 获取明确版本的 npm tarball，在独立下载目录中保存，并核对 registry SHA-1 与可用的 SHA-512 integrity。归档仅作为数据读取；没有运行下载包的脚本、安装钩子或构建代码。获取的官方包共 24 个，出处、tarball URL、SHA-256、已保存文件及验证结论见 [registry-provenance.json](LICENSES/registry-provenance.json)。上游补充许可及原有 three.js 副本也在该记录中注明。

当前主要缺口是：`dingbat-to-unicode@1.0.1` 仅取得 BSD-2-Clause 声明，未找到该版本完整许可正文；`set-immediate-shim@1.0.1` 的历史包只有 MIT 声明，完整正文取自上游当前版本；lie/immediate 未恢复原始精确解析版本；AndroidX 与 Gradle 传递依赖告知、全部 npm 构建工具依赖、Electron 运行时告知与最终产物一致性、其他素材的独立来源及可选 AI 下载内容未逐项完成。**这些限制意味着不能宣称第三方 notice 已经全面完备或全部发布许可条件已经核清。**

公开源码应保留 `LICENSE`、本文、完整 `LICENSES/` 及已有 three.js 原文。分发桌面或 Android 二进制时也应在同一分发材料中提供相应告知；当前打包白名单未必自动包含新增许可目录。Electron 自带许可材料应一起保留；最终构建新增依赖应据实际解析结果继续补充。许可原文保留英文以免翻译改变条款，本文中文说明只用于导航和解释覆盖范围。
