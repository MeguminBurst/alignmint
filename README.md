# AlignMint

[下载 v0.1.0](https://github.com/MeguminBurst/alignmint/releases/tag/v0.1.0)　·　下载单个 HTML 后可在本地浏览器离线打开。源码与预构建版本包含在 ZIP 文件中。

**An offline JSON localization checker for open-source maintainers.** Compare one source catalog against up to eight translations, inspect placeholder drift and repair the exact key. Run the same checks in CI with a zero-dependency Node.js CLI.

在合并翻译 PR 前，找出漏翻的键、丢失或重复的变量、意外改动的类型与数组结构。页面和命令行共用同一份 TypeScript 检查器。浏览器版没有外部字体、脚本、遥测或后端。

![AlignMint 检查种子图书馆的中文、法语和日语语言包](docs/preview.jpg)

## 两分钟试一次

1. 下载项目并直接打开 [dist/AlignMint.html](dist/AlignMint.html)。所有数据随文件提供，可以断网运行。
2. 内置样例来自虚构的社区种子图书馆。以 `en.json` 为基线，`zh-CN.json` 有 6 项问题、`fr.json` 有 3 项，`ja.json` 通过。
3. 在 `/library/welcome` 把 `欢迎回来，{user}` 改为 `欢迎回来，{name}`，点击「保存并复查」。总数由 9 变成 8。「撤销」可撤回最近一次已保存的修改。
4. 选择「导出当前译文」下载这一份完整 JSON。切换文件逐个导出。「导出诊断」包含所有译文的键路径和占位符差异，筛选和翻页不改变导出范围。
5. 使用自己的数据时，点「导入语言包」，选择一个基线文件和一至八个名字互不相同的译文文件。导入失败会保留当前工作区。刷新或关闭会丢失本页的修改。

字符串在编辑框内直接输入，无需 JSON 引号。基线是对象、数组、数字、布尔或 null 时，用 JSON 编辑。「填入基线」只填充草稿，请完成翻译再保存。多余的键可以删除，若键对应子树，其内容也会被删除。保存只修改内存里的译文副本。下载前请自行复核，结构通过不代表语义正确。

## 在 CI 中使用

需要 Node.js 24.14 或更高版本，运行已构建的 CLI 无需安装依赖。从项目根目录执行以下命令。

```sh
node dist/alignmint.mjs examples/en.json examples/ja.json --check
node dist/alignmint.mjs examples/en.json examples/zh-CN.json examples/fr.json examples/ja.json --json
node dist/alignmint.mjs examples/en.json examples/fr.json --ignore=/library --ignore=/seed/save --check
```

第一个文件始终是基线。支持多个文件名相同、路径不同的译文，此时报告在所有文件名前加上从 1 开始的参数序号。使用 `--` 分隔文件名和前面的选项。重复文件、未知选项或重复的 `--check`、`--json` 会报错。

| 选项 | 行为 |
| --- | --- |
| `--json` | 机器可读的 `base`、`ignored`、`total` 和 `results`。每个结果有文件名及 `issues` 列表 |
| `--check` | 发现问题以 2 退出。通过时退出 0。不传此参数时只生成报告 |
| `--ignore=/path` | 可重复。精确跳过该 JSON Pointer 及其后代，对所有译文生效。仅 CLI 支持 |
| `--help` | 单独使用，显示命令格式 |

文件读取、格式、容量或参数错误以 1 退出，错误写到 stderr。CI 可直接把 `node dist/alignmint.mjs locales/en.json locales/fr.json --check` 作为检查步骤。将 `--json` 的 stdout 重定向到新文件时，请避开原语言包路径。报告不包含整段原文，但会保留文件名、键名和占位符，公开分享前请检查。

## 规则和范围

- 路径采用 JSON Pointer。`{"a.b":"flat","a":{"b":"nested"}}` 中两项分别为 `/a.b` 和 `/a/b`。键里的 `~` 写成 `~0`，`/` 写成 `~1`，空字符串键写成 `/`。数组下标从 0 起算。页面会额外转义控制字符供阅读。
- 逐层匹配对象。缺少或多出的整棵子树只报告一条 `missing` 或 `extra`。字符串、数字、布尔、null、数组、对象之间改变类型记为 `type`。数组长度不一致记为 `length`，长度相等时按位置递归。忽略下层路径不会隐藏上层错误。
- 字符串只比较占位符的写法与出现次数，允许重排。`{name}`、`{{name}}`、`{0}`、`{{0}}` 都支持。变量首字符需为字母或下划线，后续可用字母、数字、下划线、点、短横线，或直接使用纯数字编号。区分大小写，忽略花括号和名字间的空白。两个同名参数丢掉一个也会报告。每个有差异的字符串只产生一项 `tokens` 诊断。
- 不处理 ICU MessageFormat、转义规则、printf 或表达式语法。嵌入复杂消息的简单占位符仍可能匹配。无占位符的空字符串、正常的数字或布尔值更改、日期格式和翻译质量不在检查范围内。按语言变化的复数分支可用 CLI 显式忽略。
- 每个输入为 UTF-8 JSON 对象，可有 BOM。每个文件最多 1 MiB、10,000 个值（含根节点及容器）、20 层容器，单个键名最多 128 个 UTF-16 码元。拒绝重复键、非有限数值和绝对值超过 `Number.MAX_SAFE_INTEGER` 的数字。JSON 数字按 JavaScript 双精度处理，高精度标识请写为字符串。下载的 JSON 重新序列化，不保留原排版、BOM 或原始转义形式。

## 本地开发

```sh
npm ci
npm run verify
npm run format:check
```

- `npm run build` 先执行 TypeScript 严格检查，再用 esbuild 生成离线 HTML 和 CLI。
- `node test/suite.ts` 验证路径、占位符、边界、不可变修改和进程退出码。
- `npm run test:browser` 通过 playwright-core 启动本机 Chrome、Edge 或 Chromium。可设置 `CHROME_PATH` 指定程序。测试在离线环境操作页面，修复全部 9 项，导出两份修正后的语言包，再调用已打包的 CLI 校验；同时覆盖上传失败、撤销、恶意文本、移动端布局和报告下载。测试会更新 `docs/preview.jpg`。
- `npm run fmt` 格式化代码。GitHub Actions 在 push 与 pull request 时执行构建、测试和格式检查。

## License

[MIT](LICENSE) · AlignMint contributors
