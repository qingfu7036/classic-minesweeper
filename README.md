# 经典扫雷

保留经典窗口、数字雷区和笑脸按钮，支持初级、中级、高级和自定义棋盘。

**[下载 Windows x64 轻量版](https://github.com/qingfu7036/classic-minesweeper/releases/latest/download/ClassicMinesweeper-1.1.0-x64.exe)** · [查看版本说明与校验值](https://github.com/qingfu7036/classic-minesweeper/releases)

下载后双击即可运行。轻量版使用系统的 WebView2 运行时和 .NET Framework，首次打开会在当前用户的应用数据目录展开组件。安装包未签名。此处的 Windows 7 指界面风格，未验证 Windows 7 系统兼容性。

## 玩法

左键开格，右键插旗或标问号。按住右键可以连续标记。在已打开的数字上按下左键并松开，如果周围旗数与数字相同，会快速打开相邻格。旗插错时可能踩雷。

| 操作 | 快捷键 |
| --- | --- |
| 新游戏 | F2 |
| 暂停或继续 | P |
| 查看推理提示 | H |
| 重玩最近结束的一局 | Ctrl + R |
| 移动光标、开格、标记 | 方向键、空格或回车、F |

在**游戏**菜单开启无猜模式、回放上一局或收藏自定义难度。无猜模式从首格开始逐步验盘，极端密度下可能需要换首格或减少雷数。提示只根据已打开的数字推理。成功获取提示和原局重玩会转为练习，不影响正式成绩或成就。

未完成的对局自动保存，重新打开后按 P 继续。存档和成绩保存在本机，网页版、轻量版和旧 Electron 版各自独立。升级前请保留旧版及其数据。

## 开发

使用 Node.js 24，执行 `npm ci`。用 `npm run dev` 启动网页版，`npm test` 运行单元测试，`npx playwright install chromium` 后执行 `npm run test:e2e`。

Windows x64 下运行 `npm run windows:lite` 生成轻量版。构建脚本会下载并校验固定版本的 WebView2 SDK，需要 .NET Framework 4.8 和 PowerShell。也可用 `npm run electron:dev` 启动原 Electron 桌面版。

[MIT License](LICENSE)
