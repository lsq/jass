# @bratel/coc-jass — JASS / vJass / Zinc for coc.nvim

`@bratel/coc-jass` 是本仓库的 coc.nvim 扩展。它通过 `coc/src/vscode-shim.ts` 把现有
`src/provider/**` 中的语言服务适配到 coc.nvim API，因此补全、悬停、跳转、
引用、大纲、诊断、格式化、代码操作等能力与 VS Code 扩展保持一致。

所有 coc.nvim 专属源码都放在仓库的 `coc/` 目录中；根目录的 VS Code 扩展保持不变。

## 功能

- 代码补全（vJASS、Zinc、字符串/数字/四字码等特殊字面量）
- 悬停提示（API 中文注释、函数/变量/结构体/模块/委托等）
- 跳转定义、跳转类型定义、查找引用、查找实现
- 文档大纲、工作区符号搜索
- 错误诊断、未定义/类型/未使用/数组越界检查
- 参数签名提示、函数参数内联提示（`jass.hint`，默认关闭）
- 代码格式化（vJASS + Zinc）
- 代码操作 / Quick Fix
- 颜色预览与颜色转换
- `#include` / `//! import` 文档链接
- 可选的 `ydwe-compiler --lsp` 语言服务器接管 hover / diagnostics
- Vim 语法高亮（JASS / vJass / Zinc，自动加入 `runtimepath`）

## 安装

### 方式一：使用 GitHub Actions 构建产物（推荐）

仓库的 `.github/workflows/build-coc.yml` 会在以下情况自动构建并打包：

- 手动触发 `workflow_dispatch`
- push 到 `master` / `main` 且修改了 `coc/**`、`src/**` 或内置资源
- push tag `coc-v*`：会额外上传到 GitHub Release，并在配置了 `NPM_TOKEN` 时发布 npm

构建产物为 `bratel-coc-jass-<version>.tgz`。下载后可以通过 coc.nvim 安装，例如：

```vim
:CocInstall https://github.com/lsq/jass/releases/download/coc-v1.9.25/bratel-coc-jass-1.9.25.tgz
```

如果当前 coc.nvim 版本不支持直接安装远程 tarball，可以手动安装到 coc 的扩展目录
（Linux/macOS 通常为 `~/.config/coc/extensions`，Windows 为
`%LOCALAPPDATA%\coc\extensions`）：

```sh
cd ~/.config/coc/extensions
npm install /path/to/bratel-coc-jass-1.9.25.tgz
```

### 方式二：npm（当 Release 发布到 npm 时）

```vim
:CocInstall @bratel/coc-jass
```

### 文件类型

本扩展只在以下 Vim filetype 下加载语言功能：

- `jass`
- `jass-zinc`
- `zinc`

**filetype 为空，或者不是上述 JASS 类型（例如 `.c` 文件）时，扩展不会为该文件加载或提供语言服务，也不会修改其 filetype。**

Vim 默认没有为 `.j` / `.jass` / `.ai` / `.zn` 设置 JASS filetype，因此需要自行在 vimrc 中配置（或在编辑器中手动 `:setfiletype jass`）：

```vim
autocmd BufRead,BufNewFile *.j,*.jass,*.ai setfiletype jass
autocmd BufRead,BufNewFile *.zn setfiletype jass-zinc
```

当扩展在 `jass` / `jass-zinc` / `zinc` 文件中激活时，会自动把扩展内置的 `coc/vim` 加入 Vim `runtimepath`，并提供 JASS / vJass / Zinc 语法高亮文件。

## 配置

配置写在 coc 的 `coc-settings.json`（`:CocConfig`）中，字段名与 VS Code 扩展保持一致：

```json
{
  "jass.lsp": true,
  "jass.lspTraceServer": "off",
  "jass.apiVersion": "off",
  "jass.hint": false,
  "jass.diagnostic": true,
  "jass.diagnostics.checkTypes": true,
  "jass.diagnostics.checkUndefined": true,
  "jass.diagnostics.checkUnused": false,
  "jass.diagnostics.checkArrayBounds": true,
  "jass.diagnostics.severity.errors": "error",
  "jass.diagnostics.severity.warnings": "warning",
  "jass.literal.completion": false,
  "jass.literal.hover": true,
  "jass.additionalExtensions": []
}
```

### `jass.lsp`（coc 端默认开启）

- 默认值：`true`
- 开启时使用扩展内置的语言服务器：
  - Windows：`coc/static/ydwe-compiler.exe`
  - Linux/macOS：`coc/static/ydwe-compiler`（首次使用时复制到扩展存储目录并 `chmod 755`）
  - 启动参数固定为 `--lsp`
- 开启且启动成功时，由语言服务器提供诊断和悬停；其余功能仍由内置 TypeScript provider 提供。
- 启动失败、二进制缺失或服务端意外退出时，自动回落到内置 TypeScript 的 hover / diagnostics，
  并在 coc 输出通道 `JASS Language Server` 中记录原因。
- 切换 `jass.lsp` 会自动重启语言服务器，无需重启编辑器。
- LSP 日志级别使用 `jass.lspTraceServer`（`off` / `messages` / `verbose`）。
  由于 coc.nvim 配置模型不允许在布尔配置项 `jass.lsp` 下再声明子键 `jass.lsp.trace.server`
  （会报 `Conflict configuration: Ignoring jass.lsp.trace.server as jass.lsp is true`），
  coc 端不使用 VS Code 的 `jass.lsp.trace.server` 键名。

### `jass.config.json`

与 VS Code 扩展相同，工作区根目录的 `jass.config.json` 也会被读取，支持
`excludes`、`includes`、`standardLibraries`、`diagnostics` 等字段。

## 命令

```vim
:CocCommand jass.restartLspServer   " 重启 ydwe-compiler 语言服务器
:CocCommand jass.showLspOutput      " 查看语言服务器日志
:CocCommand jass.showCacheStats     " 显示当前缓存统计
:CocCommand jass.createConfigFile   " 在工作区根目录创建 jass.config.json
```

## 目录结构

```text
coc/
├── package.json                 # coc.nvim 扩展清单与配置 schema
├── src/
│   ├── index.ts                 # 激活入口：注册所有 provider、命令、配置监听
│   ├── vscode-shim.ts           # VS Code API -> coc.nvim API 适配层
│   └── lsp-client.ts             # ydwe-compiler --lsp 客户端
├── vim/
│   ├── ftdetect/jass.vim         # filetype 检测
│   └── syntax/                    # jass.vim / zinc.vim / jass-zinc.vim
├── scripts/
│   ├── build.js                  # esbuild 打包（将 vscode 映射到 vscode-shim.ts）
│   ├── stage-assets.js           # 同步根目录 static/ 与版本号
│   ├── verify-package.js         # 校验构建产物与 tarball
│   └── smoke-test.js             # coc.nvim 运行时 mock 冒烟测试
└── README.md
```

构建产物（不提交到 Git）：

```text
coc/lib/provider/index.js        # 打包后的扩展入口
coc/static/                      # 从根目录 static/ 同步的资源
coc/node_modules/
coc/bratel-coc-jass-<version>.tgz
```

## 本地构建（可选）

GitHub Actions 是正式的构建方式；本地调试可以执行：

```sh
cd coc
npm install
npm run stage      # 同步根目录 static/ 并校验版本号
npm run build      # 生成 lib/provider/index.js
npm run verify
npm run smoke      # 内置 provider 冒烟测试
SMOKE_LSP=1 npm run smoke   # LSP 模式冒烟测试
npm pack             # 生成 bratel-coc-jass-<version>.tgz
```

## 与 VS Code 扩展的差异

- VS Code 专属的 UI 能力（Webview 支持作者弹窗、状态栏图标、未使用符号的编辑器装饰器
  淡化效果、终端式 pjass 编译检查右键菜单）未在 coc 中复刻；未使用符号仍会以诊断形式报告。
- `jass.lsp` 在 VS Code 扩展中默认 `false`；coc 端按设计默认 `true`。
- Vim 语法高亮由扩展内置的 `coc/vim/syntax/*.vim` 提供，激活时会自动加入
  `runtimepath`；如果未开启 Vim 的 `syntax on`，高亮不会显示。
