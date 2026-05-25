# DeskNotes - 桌面笔记 iOS App

基于 Web 技术的 iOS 笔记应用，支持 Markdown。

## 构建 .ipa 方式

### 方式一：GitHub Actions（推荐）

1. 把此仓库推送到你的 GitHub
2. 进入仓库 Actions 页面，手动运行 `Build iOS IPA`
3. 运行完成后下载 `DeskNotes-iOS` 产物（即 .ipa 文件）

### 方式二：本地 Mac 构建

```bash
npm install
npx cap sync ios
npx cap open ios
```

然后在 Xcode 中连接 iPhone → 运行 或 Product → Archive → 导出 .ipa

## 安装 .ipa 到 iPhone

### 方法 A：有 Apple 开发者账号（$99/年）
用 Xcode Organizer 导出 .ipa 并通过 TestFlight 或 Ad Hoc 分发

### 方法 B：免费侧载（无需 $99）
1. 电脑安装 AltStore (https://altstore.io)
2. iPhone 安装 AltStore
3. 电脑上用 AltStore 安装 .ipa
4. 每 7 天需刷新一次签名
