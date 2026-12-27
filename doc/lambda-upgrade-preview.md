# Lambda 大厅升级本地预览

## 目标和边界

在本地隔离目录检查锁定的大厅 0.5.1 资源和 Lambda 修复分支 0.7.3 的离线升级，不签名、不生成发布目录、不修改资源锁或游戏源码。单独替换独立页会打开旧的 v2 镜像，不能证明大厅 v4 或 v5 的进度可读。

## 存档设计与验收

- 延续已交付大厅的 v5 命名。存在 v5 时优先使用，包括损坏或明确清空的记录，不用旧存档覆盖。只有默认工作区可从旧版迁移。
- 对 0.5.1 的长会话，顺着已启用的安全工作区选择后续草稿。保存点遵守删除标记。只复制到空目标，不写原键，容量不足时撤回本次新写入。
- 超过 256 步的存档先打开草稿，避免启动时自动展开数千万步。原进度留在原存档，用户可明确选择重放。验证断网重启、持续编辑和刷新，检查原记录逐字节不变。
- 历史页面必须使用独立的历史存储视图，避免与大厅的不可重定义存储对象冲突。切回时回到 lambda-lab.html。

## 运行步骤

需要 Node.js 22 或更高版本、Playwright 与 Chromium、包含 a81363161ceb0ddf0133fc92b8f1b5fe45152bb6 的 Lambda 本地仓库，以及自带 storage-isolation.js、offline-manifest.json 和 sw.js 的既有离线 Pages 测试站点。这里使用曾通过原回归的 pages-omega7。脚本读取该站点离线清单列出的文件并检查摘要，仅在新的输出目录生成两份测试夹具。其他游戏及大厅界面仍为夹具基线，不能把该目录当作发布包。

```powershell
# SHELL_DIR、LAMBDA_CHECKOUT、NEW_PREVIEW_DIR 均为绝对路径，输出目录须尚不存在
node scripts/lambda-upgrade-preview.mjs $env:SHELL_DIR $env:LAMBDA_CHECKOUT $env:NEW_PREVIEW_DIR
$env:LAMBDA_OLD_SITE = Join-Path $env:NEW_PREVIEW_DIR issued
$env:LAMBDA_TEST_SITE = Join-Path $env:NEW_PREVIEW_DIR candidate
$env:LAMBDA_PREVIEW_073 = '1'
node scripts/lambda-upgrade-offline-test.cjs
node --test tests/*lambda*.test.mjs
```

预览入口只读取锁定提交的源与跟踪产物，利用精确匹配在内存里应用大厅 v5 键、长会话保护、运行前备份和历史页面存储适配。脚本校验上游 HTML 摘要，更新上游时应重新审查适配。历史回归则不设置 LAMBDA_PREVIEW_073，使用原有两个站点路径。

浏览器测试先在旧站点真实保存一步归约，再把测试自动存档步数设为 50,000,000。验证的是保存、迁移、延迟重放、离线冷启动、编辑和切换版本，未实际执行五千万次归约。测试夹具不涉及签名、上线、修改动态源锁或 Android 实机安装。
