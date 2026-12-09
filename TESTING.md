# 测试范围与限制

发行版本：Web/Windows 1.0.75，Android 1.0.99 (versionCode 99)。

## 环境

Windows x64、JDK21、SDK36；独立新建 MuMu Android15 实例。未修改原有模拟器实例或用户世界数据库。

## 通过

- 上一轮68项隔离回归测试；本轮69项混合版mock测试，含旧库迁移防重、返回键优先级、原生HTTP/取消/超时、地图Worker生命周期。
- Android发行签名包（1.0.99，versionCode 99）成功启动完整Web界面；覆盖更新路径仍需在同签名旧安装上由发布者复验。
- 设备端：四插件可用、无旧库读取不建库、1600×1000地图真实Worker生成及UI心跳、取消清理、原生返回、只读SQLite fixture导出迁入并保留原库字节、无CORS头的本机模拟API原生请求、系统保存取消。
- 文件下载兜底返回真实fallback标记，UTF8字节与哈希一致。

## 仍未通过或未覆盖

- 严格SAF直接写入：MuMu DocumentsUI以系统UID运行，系统拒授URI写权限；触发MediaStore下载兜底。不能把兜底当SAF直接成功。实体手机/其他Provider需验证。
- 实际键盘resize：此模拟器输入法在横/竖屏都上报IME可见但遮挡Insets=0，viewport缩小断言失败；不伪造键盘高度。待有停靠键盘和正常Insets的实体设备复验。
- 未测试Android7/10/16实体设备、iOS、macOS/Linux、真实服务商AI额度、WebDAV真实账户。

源码中保留严格设备用例。普通CI或实体手机不得启用legacyFixtureInstance等构造数据库参数；只可在专用空白模拟器执行。
