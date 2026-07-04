# iCodex

A lightweight Codex companion tool (Windows / macOS) — subscription usage tracking, custom model switching, and local conversation file management.

小而美的 Codex 桌面工具(Windows / macOS),三个功能:

1. **订阅额度显示** — 5 小时 / 7 天额度百分比与重置时间(通过 `codex app-server` 官方接口读取),加上本机 token 用量统计(今日 / 近 7 天 / 本月 / 累计,解析 `~/.codex/sessions`)
2. **自定义模型切换** — 保存多个第三方模型预设(DeepSeek、Kimi、GLM、任意 OpenAI 兼容中转),一键写入 `~/.codex/config.toml` 生效;CLI 新会话立即生效,Codex App 重启后生效;每次写入前自动备份
3. **本地对话文件管理** — 浏览、搜索、预览所有本地会话,导出 Markdown,删除(移入回收站,可恢复)

## 运行要求

- Node.js 18+(建议 20+)
- 本机已安装并登录 Codex(CLI 或桌面 App)

## 快速开始

```bash
cd codex-mate
npm install
npm run dev        # 开发模式(vite + electron)
```

生产构建与打包:

```bash
npm run start      # 构建后直接运行
npm run dist       # electron-builder 打安装包(win: nsis / mac: dmg)
npm test           # 单元测试(node --test,零依赖)
```

## 模型切换原理

iCodex 不改 Codex 程序本体,只管理 `~/.codex/config.toml`:

- 自定义 provider 统一放在标记区块内(`# >>> codex-mate providers >>>` … `# <<< codex-mate providers <<<`),整块重生成,**不动你手写的其它配置和注释**
- 切换 = 设置顶层 `model` / `model_provider`(+ 可选 `model_reasoning_effort`)
- 切回官方 = 移除顶层 `model_provider`
- 每次写入前备份到 `~/.codex/codex-mate/backups/`(保留最近 30 份)

API Key 两种方式:推荐填**环境变量名**(`env_key`,如 `DEEPSEEK_API_KEY`,需在系统环境变量中配置);也可直接填 Key(以 `http_headers` 明文写入 config.toml,注意安全)。

> 与 [CodexPlusPlus](https://github.com/BigPizzaV3/CodexPlusPlus) 的差异:Codex++ 用本地协议代理 + CDP 注入实现 App 内切换;iCodex 选择只写官方配置文件,更简单稳妥,代价是 Codex App 需重启生效。

## 额度读取说明

优先通过 `codex app-server` 官方 JSON-RPC 读取实时额度;Windows 桌面版会自动搜索 App 内置的 codex 二进制。若拿不到,则回退到本机会话文件里最近一次的 `rate_limits` 快照(会标注"来自本地缓存")。

## 会话删除说明

删除不会直接抹掉文件,而是移入 `~/.codex/codex-mate/trash/`,可从"回收站"按钮打开该目录手动恢复。

## 目录结构

```
codex-mate/
  electron/
    main.cjs            Electron 主进程 + IPC
    preload.cjs         contextBridge API
    lib/
      codexHome.cjs     ~/.codex 路径与 codex 可执行文件定位
      appServer.cjs     codex app-server JSON-RPC(额度/账户)
      usage.cjs         sessions JSONL token_count 解析与分桶
      sessions.cjs      会话列表/预览/导出/回收站
      config.cjs        config.toml 外科手术式编辑 + 预设管理
  src/                  React 渲染层(额度 / 模型 / 会话 三个面板)
  tests/core.test.mjs   单元测试(node --test)
```

## 致谢

- 额度读取方式参考 [codexU](https://github.com/brookzoo)(macOS 桌面小组件)
- 模型切换思路参考 [CodexPlusPlus](https://github.com/BigPizzaV3/CodexPlusPlus)
