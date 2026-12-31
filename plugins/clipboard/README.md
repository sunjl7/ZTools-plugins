# 剪贴板历史管理

剪贴板插件支持搜索、分类、置顶、收藏、清理及复制和粘贴历史记录。[功能与用法](src-ztools/README.md)

界面截图：[浅色主题 · 紧凑列表](src-ztools/screenshot.png) · [深色主题 · 分栏预览](src-ztools/screenshot-dark.png)

[核心代码导读](docs/architecture.md) · [模块结构图](docs/architecture.png) · [查询与回写流程图](docs/flow.png)

[最新方案：布局切换、代码与链接分类](docs/layout-and-categories.md) · [代码背景示意图](docs/screenshots/code-layouts.png)

分栏下可在设置里开启「悬停预览」，临时查看记录，保留原选区。图像详情在弹窗和分栏中均显示来源应用、保存格式、像素尺寸和文件大小。[图片信息单测](tests/imageDetails.test.js)覆盖旧收藏和文件缺失，Electron 用临时目录里的 PNG 验证实际尺寸和字节数。

[历史清理单测](tests/historyCleanup.test.js)覆盖分页完整性、置顶收藏保护、日期边界、清理规则和定时调度。Chrome 冒烟测试还验证跨页置顶、自定义日期、后台清理和三档动画。

[宿主限制与插件清理规则](docs/architecture.md#宿主限制与插件清理规则)：Windows 版 ZTools 3.3.0 默认保留 180 天、最多 1,000 条，单张 PNG 上限 10 MiB，图片总量超过 500 MiB 后会清理旧文件。置顶和收藏只能让插件清理时跳过对应记录。

[前期优化分析与三版截图](docs/optimization.md) · [前期交互原型](docs/ui/index.html)（本地示例，尚未包含新增分类）

## 开发与构建

```bash
npm install
npm run dev
npm run build
npm test
```

开发时在 ZTools 导入 `src-ztools/plugin.json`，然后搜索「剪贴板」。构建后的页面在 `src-ztools/dist/`，安装或打包时使用整个 `src-ztools/`。

构建后，安装了 Chrome 的机器可运行 `node --test tests/layout.smoke.js`。该测试用模拟宿主验证连续搜索、乱序响应、输入法确认、布局切换、滚动、选区、分页和偏好存储，并检查浅深主题下的代码背景、自动换行、分段浏览、局部选择和整条复制。后台变更用例检查连续 5 次通知的查询次数、刷新前后的多选顺序与滚动位置、失效记录的写回保护，以及批量删除和清空后的查询次数。

[搜索框单测](tests/useSearchInput.test.js)覆盖首次进入回放、延迟注册、退出取消和异常日志。[preload 单测](tests/preload.test.js)检查隐私过滤、工具和偏好接口。Chrome 模拟累加监听的宿主，进出 5 次核对注册、输入、查询和聚焦次数。Electron 在同一插件实例中重新进入 3 次，直接用键盘输入，核对焦点、查询次数和 DevTools 日志对象。

[历史查询单测](tests/useClipboardData.test.js)覆盖宿主抛错、拒绝、失败标记、损坏的分页数据和未确认的空页。Chrome 验证首屏与翻页重试、滚动位置、选区顺序和日志隐私。Electron 测试在历史查询 IPC 中模拟第 2 页意外为空、搜索返回带关键词和正文的失败对象，检查恢复后的记录及插件控制台。

收藏用例会模拟保存延迟、返回失败和抛出异常，检查重复提交、失败后的备注与数量、修改备注后重试。连续新增、删除和排序的快照与回滚由[单测](tests/useFavorites.test.js)覆盖。

写回用例检查历史、反向多选和收藏代码预览，验证失败提示、选区顺序、键盘焦点及实际调用次数。删除用例检查部分失败、全部失败、延迟完成与刷新重试。[写回与删除单测](tests/useClipboardActions.test.js)覆盖宿主返回值、异常、失败计数、迟到响应及日志隐私。

运行 `npm run test:e2e` 前，设置 `ZTOOLS_E2E_EXECUTABLE_PATH` 为当前 ZTools 的可执行文件绝对路径。使用源码宿主时再提供 `ZTOOLS_E2E_APP_ROOT` 和已启动的 `ZTOOLS_SETTING_DEV_SERVER_URL`。

Electron 测试使用临时数据目录，从宿主搜索框发送模拟的中文输入法事件和连续输入。历史查询使用测试数据，拦截剪贴板写入和删除 IPC，模拟历史粘贴、收藏复制和批量删除失败，核对提示、重试及刷新次数，不改动系统剪贴板或真实历史。新增收藏使用临时目录中的宿主数据库，保存后读回核对历史 ID 和备注。
