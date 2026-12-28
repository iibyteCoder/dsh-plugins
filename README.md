# dsh-plugins

个人 [DeepSeek Harness](https://github.com/deepseek-ai)（DSH）插件集合，使用 pnpm workspace 管理。`control-hub` 以 [`dsh-control-hub`](https://www.npmjs.com/package/dsh-control-hub) 发布到 npm，本仓库同时保留源码与本地开发工作区。

## 项目定位

- 目标宿主：DSH `0.3.0-rc.5`（插件的 `devDependencies` 与宿主版本一一对应，见 [control-hub 文档的「宿主版本对应」](./packages/control-hub/README.md#宿主版本对应)）；运行时要求 Node.js >= 20。
- 每个插件是一个独立包：独立源码、独立构建、独立测试、独立安装。
- 插件可从 npm / 插件市场安装，也可以 `link:` 方式装进指定 DSH profile 进行本地开发；源码改动后重新构建并在 DSH 中重启即可生效。

## 目录结构

```text
dsh-plugins/
├── .github/
│   └── workflows/
│       └── ci.yml               # Node 20/22：install → check → build → test
├── packages/
│   └── control-hub/             # 跨会话与工作区工具插件（dsh-control-hub）
│       ├── src/                 # TypeScript 源码（唯一事实来源）
│       ├── lib/                 # tsc 构建产物（gitignore；安装前必须构建）
│       ├── test/                # tsx --test 测试（聚合入口 test/index.test.ts）
│       ├── cordis.patch.yml     # 向 profile 插入 tool-control-hub 的挂载补丁
│       ├── tsconfig.json        # 类型检查配置（noEmit，覆盖 src + test）
│       ├── tsconfig.build.json  # 构建配置：src/ → lib/
│       ├── icon.png             # 插件图标（奶蛙；来源与许可见 THIRD-PARTY-NOTICES.md）
│       ├── assets/naiwa/        # 配置页 / 简介横幅使用的奶蛙姿势素材
│       ├── docs/                # 插件简介横幅（naiwa-banner.png）
│       ├── locale/              # 插件管理器的说明文案（en / zh）
│       ├── THIRD-PARTY-NOTICES.md
│       ├── package.json
│       └── README.md            # 插件详细文档
├── scripts/
│   └── check-host-contracts.mjs # 宿主契约漂移 + 依赖版本对齐检查（只读比对 app.asar）
├── package.json                 # 根脚本：build / check / check:contracts / test
├── pnpm-workspace.yaml
├── LICENSE
└── README.md
```

`src/` 与 `lib/` 的关系：

- `src/` 是唯一事实来源；`lib/` 由 `pnpm build`（`tsc -p tsconfig.build.json`）生成，包含编译后的 `.js` 与 `.d.ts`。
- 包入口（`main` / `exports`）指向 `lib/index.js`（类型入口 `lib/index.d.ts`），因此没有构建产物的 `link:` 安装会加载失败。
- `lib/` 已被 `.gitignore` 忽略：克隆仓库或拉取新代码后，必须先 `pnpm build` 再安装/更新插件。

## 构建与测试

```bash
pnpm install   # 安装 workspace 依赖（TypeScript、tsx、宿主类型包）
pnpm check     # tsc --noEmit，检查 src 与 test 的类型
pnpm build     # tsc -p tsconfig.build.json，产出 packages/control-hub/lib
pnpm test      # tsx --test，运行全部测试
```

根脚本通过 `pnpm -r --if-present` 递归执行各包的同名脚本，也可以在单个包目录内执行。测试使用伪造的宿主 context，不依赖真实 DSH 进程。

CI 在 `ubuntu-latest` 上使用 Node 20 与 22，依次执行 `pnpm install --frozen-lockfile`、`pnpm check`、`pnpm build`、`pnpm test`。

## 宿主契约漂移检查

`packages/control-hub` 不 import 宿主运行时包，只在 [`src/host/contracts.ts`](./packages/control-hub/src/host/contracts.ts) 里手写声明「我只用到哪些宿主方法」。`tsc` 只能保证插件内部自洽，测试又全部跑在伪造的 `ctx` 上，**两者都发现不了宿主签名漂移**。

`scripts/check-host-contracts.mjs` 直接读取本机安装的 `app.asar`（宿主把每个包的 `src/*.ts` 和 `package.json` 也一起打包了），分两组检查：

1. **契约面（40 条：32 方法 + 8 字段）**：把 `contracts.ts` 声明的方法和字段逐条与真实源码比对——方法存在性、参数个数、同步/异步，以及投影字段名与取值集合。
2. **依赖版本对齐（6 条）**：把 `packages/control-hub/package.json` 的 `devDependencies` 里每个 `@deepseek-ai/*` 与宿主实际发布的版本比对。`tsc` 只认 `devDependencies` 里的声明文件，插件运行时用的却是宿主里的包，两者不一致时类型系统看不到任何差异——本次升级就发生过宿主已经是 `0.3.0-rc.1`，插件还锁着 `0.2.2`。

两组检查**分开计数、分开汇总**，任何一组都不会影响另一组的条数。

**什么时候跑**：每次升级 DSH 之后、每次发布插件之前。

```bash
pnpm check:contracts                # 用默认的本机安装路径
pnpm check:contracts --asar <path>  # 非默认安装路径；也可以设 DSH_ASAR 环境变量
```

**输出怎么读**：

- 前两张表逐条给出 契约方法 / 期望签名 / 宿主签名 / 结果 / 宿主源码位置，以及每个字段检查的结果。
- `Dependency alignment` 表给出每个开发依赖的声明版本、宿主实际版本、结果和原因。
- `BREAKING`：方法不存在、参数个数不匹配，依赖了宿主不提供的包，或 devDependency 与宿主不在同一个 major/minor——**必须修**，否则下次真实调用（或类型检查）就会出错。
- `DRIFT`：字段名、同步/异步语义或取值集合变了，或 devDependency 与宿主同 minor 但 patch/预发布号不同——**需要确认**，先对照宿主源码再决定改契约、改调用点还是同步版本。
- 汇总行分开统计：`Summary:` 是契约面，`Dependency summary:` 是版本对齐。
- 退出码：没有 `BREAKING` 为 0（只有 `DRIFT` 也是 0——DRIFT 需要人工确认，但不阻断构建）；出现 `BREAKING` 为 1；读不到宿主安装（路径错误、asar 损坏）为 2。

附加选项：`--json` 输出机器可读结果（契约面在 `checks` / `summary`，版本组在 `dependencyAlignment.checks` / `.summary`）；`--dump <dir>` 把提取到的宿主源码另存一份，便于人工复核。

**为什么需要它**：手写契约 + 假 ctx 测试是一个自证循环。S31 的人工核查就发现 5 处不一致，其中 `modelSelection` 投影的线上字段是 `next`，契约却按内部 state 名读 `pending`——线上恒为 `undefined`，会话列表和详情里静默显示 `-`，既不抛错也不被任何测试覆盖。这类错误只能对着宿主真实源码发现；同样，`devDependencies` 落后于宿主时 `tsc` 依然全绿，只有把两边的版本摆在一起才看得出来。

## 安装（本地源码 link）

已发布到 npm 的版本见 [`dsh-control-hub`](https://www.npmjs.com/package/dsh-control-hub)，也可从 [Releases](https://github.com/iibyteCoder/dsh-plugins/releases) 下载预构建的 `.tgz`。以下为本地源码开发时的 link 安装步骤：

```bash
# 1. 先构建：link 安装只引用目录，lib/ 不会自动生成
pnpm build

# 2. 以 link 方式加入指定 profile
dsh plugin --profile <name> add link:D:\myprojects\code\dsh-plugins\packages\control-hub

# 3. 重启 DSH 使插件生效
```

- 安装后目标 profile 的 `cordis.patch.yml` 中会出现 `tool-control-hub` 行；权限与行为策略写在该行的 `config` 下：`tools` 按 19 个工具分别配置（`enabled` / `scope` / `targets` / `confirm` / …），另有 `ownership` / `permission` / `filters` 三个顶层节点，见 [control-hub 文档的「配置」](./packages/control-hub/README.md#配置)。
- 插件包不声明 `dependencies` / `peerDependencies`，宿主包由 DSH 的 runtime resolution 在运行时提供。
- 更新代码后需要重新 `pnpm build` 并重启 DSH。

## 插件列表

| 插件 | 说明 |
| --- | --- |
| [`control-hub`](./packages/control-hub) | 跨会话与工作区工具：查看、创建、管理会话，在会话之间投递、唤醒、等待和搜索，并管理工作区登记、排序、置顶与批量归档。 |

### control-hub 的 19 个工具

| 工具 | 一句话说明 |
| --- | --- |
| `session_list` | 按 workspace、cwd、标题、所有者、状态筛选并列出会话。 |
| `session_get` | 查看单个会话的元数据，可选附带最近消息。 |
| `session_create` | 创建会话（`message` 默认必填，创建后立即启动新会话）。 |
| `session_update` | 修改会话标题、模型、权限预设与工作区分组。 |
| `session_close` | 归档并停止会话活动；不能关闭自己。 |
| `session_open` | 恢复已归档的会话（幂等）。 |
| `session_send` | 向目标会话投递消息（inject），不唤醒、不等回复。 |
| `session_wake` | 请求目标会话立即处理消息：空闲时 followup，运行中 steer。 |
| `session_wait` | 等待目标会话空闲，并取回其最新 assistant 回复。 |
| `session_search` | 复用宿主 `sessionQuery` 服务搜索会话正文。 |
| `workspace_list` | 按侧栏顺序列出工作区（标题、路径、会话数与当前标记）。 |
| `workspace_create` | 把已存在的目录登记为工作区（不创建目录），可同时指定标题。 |
| `workspace_rename` | 修改工作区标题（非空、不重名）。 |
| `workspace_move` | 调整工作区在侧栏中的顺序。 |
| `workspace_delete` | 删除工作区**登记**（不删目录与会话日志），默认需要确认。 |
| `workspace_move_session` | 调整会话在工作区内的顺序。 |
| `workspace_pin_session` | 置顶会话。 |
| `workspace_unpin_session` | 取消会话置顶。 |
| `workspace_archive_sessions` | 归档该工作区全部未归档会话（工作区保留），默认需要确认。 |

权限规则、消息语义、工作区管理、所有权索引和已知限制见 [control-hub 文档](./packages/control-hub/README.md)。

## 许可证

[MIT](./LICENSE)
