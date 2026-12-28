# dsh-control-hub

![dsh-control-hub 简介横幅：2024 年最初的奶蛙与托腮的奶蛙](docs/naiwa-banner.png)

DeepSeek Harness（DSH）的跨会话与工作区工具插件：查看、创建、管理会话，在会话之间**投递消息、请求处理、等待空闲、搜索内容**，并管理侧栏中的**工作区**（登记、改名、排序、删除登记、会话置顶与批量归档）。

以 DSH `0.3.0-rc.5` 为目标宿主版本（开发依赖与宿主版本一一对应，见「[宿主版本对应](#宿主版本对应)」），TypeScript 源码；运行时依赖只有宿主 runtime resolution 提供的 `@deepseek-ai/dsh-tools` 与 `@deepseek-ai/schemastery`。测试使用 `tsx --test`。

## 概述

插件（`dsh-control-hub` 0.2.0）向宿主注册 19 个工具，覆盖四类能力：

- **查看**：列出会话（workspace、cwd、状态、模型、权限预设、所有者），读取单个会话的元数据与最近消息，按正文搜索会话。
- **管理**：创建会话、修改标题、切换模型、切换权限预设、归档关闭、恢复归档。
- **通信**：向其它会话投递消息（不唤醒）、请求目标立即处理消息（空闲 followup / 运行中 steer）、等待目标空闲并取回最新回复。
- **工作区**：按侧栏顺序列出工作区；把已存在目录登记为工作区、改名、调整顺序、删除登记；调整工作区内的会话顺序与置顶；按工作区批量归档会话。

会话工具都有独立的细粒度策略（`scope` / `targets` / `confirm` / `allowSelf` / `limit` …）；工作区工具只读 `enabled`（`workspace_delete` 与 `workspace_archive_sessions` 另读 `confirm`）。策略都在目标 profile 的 `cordis.patch.yml` 中配置，未配置时使用下文的历史默认行为。

## 设计原则：会话是独立个体

- **只留言、不指挥**：`session_send` 只把消息注入目标收件箱（inject），不启动目标、不产生回合、不返回回复。目标是否、何时处理由目标自己的调度决定。
- **需要处理时显式唤醒**：`session_wake` 才请求目标处理消息——空闲时 `followup` 开启新回合，运行中默认 `steer` 在下一步生效（可配置为排队）；它不会强杀当前回合。
- **创建时才启动**：`session_create` 的 `message` 默认必填，创建后立即作为初始任务投递并启动新会话；配置 `task: optional` 后可创建不启动的空会话。
- **等待是独立动作**：`session_wait` 只等待目标空闲并读取其最新 assistant 消息，不是请求/响应关联，也不产生消息。
- **读操作默认不设确认**：`session_list`、`session_get`、`session_search` 不读 `confirm`；`session_wait` 默认也不需要确认，但配置为 `confirm: non-owned` / `always` 时会要求。

## 配置

配置写在**目标 profile 的** `cordis.patch.yml`，覆盖 `tool-control-hub` 这一行的 `config`：

```text
~/.dsh/profiles/desktop/cordis.patch.yml
```

（设置了 `DSH_HOME` 时为 `$DSH_HOME/profiles/<name>/cordis.patch.yml`。）

```yaml
- id: tool-control-hub
  config:
    tools:
      session_list:
        scope: workspace      # 只看调用方 cwd 的会话
        limit: 50
        status: running
      session_search:
        scope: owned          # 只看自己创建的会话
        limit: 10
      session_send:
        confirm: non-owned    # 非自己创建的会话需要 confirm: true
        allowArchived: false
      session_wake:
        whenRunning: queue    # 运行中的目标改为排队，而不是 steer
        attribution: false    # 正文不加 "Agent <id> sent a message:" 前缀
      session_create:
        task: optional
        workspace: allowlist
        allowTitle: false
        allowModel: false
      session_wait:
        timeoutMaxMs: 60000
        reply: true
        replyMaxChars: 4000
      workspace_list:
        enabled: true
      workspace_delete:
        confirm: always        # 默认值：删除工作区登记前要求 confirm: true
      workspace_archive_sessions:
        confirm: always        # 默认值：批量归档工作区会话前要求 confirm: true
    ownership:
      record: true
    permission:
      inherit: true           # 新会话继承创建者会话当前的权限预设
      defaultPreset: ''       # 继承不可用时用哪个；'' 表示不干预，交回宿主默认
    filters:
      denyWorkspaces: ["scratch", "tmux"]
      allowWorkspaces: ["dsh-plugins"]  # create.workspace: allowlist 的放行名单
      allowSessions: []
```

- **HMR 热重载**：DSH 监听 profile 配置变化，修改 `cordis.patch.yml` 后无需重启；若宿主没有拾取到，再重启 DSH。
- **策略字段热更新**：`tools` / `ownership` / `permission` / `filters` 四个节点是 schemastery 的 volatile 字段，DSH 设置服务因此可以把它们渲染成可编辑表单，并把修改就地提交给运行中的插件；**下一次工具调用**即使用新值，无需重载。`enabled` 是例外：它决定“注册哪些工具”，在插件挂载时确定，改动后需要重载插件才增减工具。
- **`tools` 是 19 个工具的固定键对象，不是 dict**：`session_list` … `workspace_archive_sessions` 每个工具名在 schema 里各有一个固定键，写错或写不存在的工具名不会生效（校验时被丢弃），也不会被当成新工具；`tools` 用对象而不是 `z.dict(...)` 是 volatile 的要求——schemastery 不允许在 dict 内部标记 volatile 字段，设置服务也只递归 `object` 节点。
- **`enabled: false` 的工具直接消失**：模型工具表里不再出现该工具，调用会得到“未知工具”，而不是运行时报错。
- **配置来源仍是 profile**：设置页的修改写回同一份 profile 配置；插件没有独立于 profile 的私有配置文件。
- **非法值回退默认，不抛异常**：字段类型或取值不合法时，该字段回退到该工具的默认值，其余字段不受影响。
- 构建后的 `lib/` 会保留两条运行时 import：`@deepseek-ai/dsh-tools`（`defineTool`）与 `@deepseek-ai/schemastery`（配置 schema），都由 DSH runtime resolution 提供；其它 `@deepseek-ai/*` 仍然只是类型 import，不出现在编译产物里。

### 每工具字段

| 字段 | 取值 | 默认 | 作用 |
| --- | --- | --- | --- |
| `enabled` | boolean | `true` | `false` 时不注册该工具 |
| `scope` | `all` / `workspace` / `owned` | `all` | 读范围：全部 / cwd 与调用方相同 / owner 为调用方 |
| `targets` | `owned` / `any` | `any` | 写目标：必须是调用方创建的 / 任意 |
| `confirm` | `never` / `non-owned` / `always` | `never` | 何时要求 `confirm: true` |
| `allowSelf` | boolean | `false` | 是否允许目标是调用方自己（`send` / `wake` / `close` / `update`） |
| `allowArchived` | boolean | `false` | 是否允许 `send` / `wake` 直接作用于归档会话 |
| `attribution` | boolean | `true` | 消息正文是否加 `Agent <id> sent a message:` 前缀 |
| `whenRunning` | `steer` / `queue` | `steer` | `wake` 遇到运行中目标：steer 下一步 / followup 排队 |
| `task` | `required` / `optional` | `required` | `create` 是否必须提供初始 `message` |
| `workspace` | `any` / `same` / `allowlist` | `any` | `create` 允许的工作区范围 |
| `allowTitle` | boolean | `true` | `false` 时 `create` 不暴露/不应用 `title` |
| `allowModel` | boolean | `true` | `false` 时 `create` 不暴露/不应用模型参数 |
| `limit` | 1–200 | `30` | `session_list` / `session_search` 的默认条数（`session_search` 默认 `20`） |
| `recent` | 0–50 | `10` | `session_get` 默认包含的最近消息条数 |
| `status` | `all` / `running` / `idle` / `blank` / `archived` | `all` | `session_list` 默认状态过滤 |
| `timeoutMaxMs` | 1000–600000 | `120000` | `session_wait` 的默认等待预算，也是单次上限 |
| `reply` | boolean | `true` | `false` 时 `session_wait` 不读取回复 |
| `replyMaxChars` | 1–10000 | `2000` | `session_wait` 回复截断长度 |

数值字段还有各工具自己的运行上限：`session_search.limit` 最多 50（后端只取一页），`session_list.limit` 最多 200，`recent` 最多 50。

### 工作区工具字段

工作区工具的字段映射是冻结的（`src/client/model/tool-fields.ts`）：设置台只显示、运行时也只读下面这些字段。

| 工具 | 读取的字段 |
| --- | --- |
| `workspace_list`、`workspace_create`、`workspace_rename`、`workspace_move`、`workspace_move_session`、`workspace_pin_session`、`workspace_unpin_session` | `enabled` |
| `workspace_delete`、`workspace_archive_sessions` | `enabled`、`confirm` |

其余策略字段（`scope` / `targets` / `allowSelf` / `allowArchived` / `attribution` / `whenRunning` / `task` / `workspace` / `allowTitle` / `allowModel` / `limit` / `recent` / `status` / `timeoutMaxMs` / `reply` / `replyMaxChars`）对工作区工具既不显示也不读取；在 `cordis.patch.yml` 里写了也不会改变这些工具的行为。

### 会话权限预设

`permission` 是全局配置（不在 `tools` 下），只影响**新建**会话的初始权限：

| 字段 | 取值 | 默认 | 作用 |
| --- | --- | --- | --- |
| `inherit` | boolean | `true` | 创建时继承调用方会话当前的权限预设 |
| `defaultPreset` | 预设名字符串 | `''` | 继承不可用时使用的预设；`''` 表示不干预 |

- 优先级：`session_create` 的 `permission_preset` 参数（显式指定）> 继承调用方会话（`inherit: true` 且能读到调用方预设）> `defaultPreset` > 都不适用（不干预，新会话保持宿主默认）。
- 预设名是**运行时动态**的，来自宿主 `@deepseek-ai/dsh-permission-presets` 的目录（当前为 `read-only` / `workspace-write` / `danger-full-access` / `auto`）。插件不写死枚举，每次创建/更新都重新读取目录；`defaultPreset` 也按调用时校验，不合法时该次创建只报错、不改变新会话。
- 应用通道是宿主命令 `/permission <preset>`（与 UI 切换预设同一条路径），因此权限变更同样写入会话事件、遵守宿主的审批策略。
- `session_create` 结果行的文案区分来源：`- permission: <preset>（显式指定）`、`（继承自创建者会话）`、`（配置默认）`；都不适用时不出现该行。
- 任何权限失败都不影响创建本身：新会话照常创建，失败原因写在 `- permission: 失败（...）` 行。

### 每工具默认行为

未配置时，各工具等价于：

| 工具 | 默认 |
| --- | --- |
| `session_list` | enabled，`scope: all`，`limit: 30`，`status: all` |
| `session_get` | enabled，`scope: all`，`recent: 10` |
| `session_search` | enabled，`scope: all`，`limit: 20` |
| `session_create` | enabled，`task: required`，`workspace: any`，`allowTitle/allowModel: true` |
| `session_update` | enabled，`targets: any`，`confirm: never`，`allowSelf: true` |
| `session_close` | enabled，`targets: any`，`confirm: never`，`allowSelf: false` |
| `session_open` | enabled，`targets: any`，`confirm: never` |
| `session_send` | enabled，`targets: any`，`confirm: never`，`allowSelf: false`，`allowArchived: false`，`attribution: true` |
| `session_wake` | enabled，`targets: any`，`confirm: never`，`allowSelf: false`，`allowArchived: false`，`whenRunning: steer`，`attribution: true` |
| `session_wait` | enabled，`timeoutMaxMs: 120000`，`reply: true`，`replyMaxChars: 2000` |
| `workspace_list` | enabled |
| `workspace_create` | enabled |
| `workspace_rename` | enabled |
| `workspace_move` | enabled |
| `workspace_delete` | enabled，`confirm: always` |
| `workspace_move_session` | enabled |
| `workspace_pin_session` | enabled |
| `workspace_unpin_session` | enabled |
| `workspace_archive_sessions` | enabled，`confirm: always` |
| `ownership.record` | `true` |
| `permission.inherit` | `true` |
| `permission.defaultPreset` | `''`（不干预） |
| `filters` | 全空 |

### 语义细节

- **`targets: owned`**：目标必须出现在插件所有权索引里且 `ownerSessionId` 等于调用方；否则返回 `control-hub: TARGET_NOT_ALLOWED: ...`。`targets: any` 不检查所有权。
- **`confirm`**：`never` 从不要求；`non-owned` 在目标 owner 不等于调用方（含所有权未知）时要求；`always` 总是要求。只有布尔 `true` 算确认，字符串 `"true"`、数字 `1` 都不算。
- **`allowSelf: false`**：目标是调用方自己时直接拒绝。`send` / `wake` / `update` 返回 `SELF_TARGET`，`close` 返回 `SELF_CLOSE_FORBIDDEN`；`wait` / `open` 不读该字段。
- **`allowArchived: false`**：`send` / `wake` 对归档会话返回 `SESSION_ARCHIVED`，需先 `session_open`；`wait` 不读该字段，仍返回「已归档，不会运行」。
- **`scope`**（读）：`all` 全部；`workspace` 只保留 cwd 与调用方 cwd 相同的会话（调用方 cwd 未知时为空）；`owned` 只保留 owner 为调用方的会话（调用方自己的会话若没有索引记录，也不在 `owned` 范围内）。`session_get` 目标不在范围内时返回 `control-hub: SCOPE_DENIED: ...`；`session_list` / `session_search` 直接不返回该会话。
- **`filters`**：`denySessions` / `denyWorkspaces` 优先，命中即排除；设置了任一 allow 列表时，会话必须命中 `allowSessions` 或位于 `allowWorkspaces` 中的工作区才放行；两个 allow 列表都为空表示不限制。工作区匹配支持 id、大小写不敏感的标题、归一化路径。
- **`create.task: optional`**：`message` 可省略；省略时创建会话但不投递、不唤醒，返回 `- started: 未提供初始任务（未唤醒）`。
- **`create.workspace`**：`any` 任意；`same` 目标 cwd 必须等于调用方 cwd；`allowlist` 的目标工作区或 cwd 必须落在 `filters.allowWorkspaces` 中（工作区按 id/标题/路径匹配，cwd 按路径包含判断）。
- **`create.allowTitle` / `allowModel`**：为 `false` 时参数不出现在工具 schema 中；调用方即使传入也会被忽略。
- **`attribution: false`**：消息正文不再加前缀，但 `source` 仍保留 `{ kind: "agent-message", form: "relay", senderSessionId }`。
- **`whenRunning`**：`steer`（默认）在目标下一步插入消息；`queue` 走 `followup`，排队到下一轮。空闲目标始终 `followup`。
- **`wait.timeoutMaxMs`**：既是默认等待预算，也是单次上限；`timeout_ms` 会被夹到 `1000..timeoutMaxMs`。`reply: false` 时完全不读目标日志；`replyMaxChars` 控制返回回复的截断长度。
- **`ownership.record`**：`false` 时 `session_create` 不写 `owners.json`，返回 `- owner: 未记录（ownership.record 已关闭）`。
- **`permission`**：见上文「会话权限预设」。`session_update` 的 `permission_preset` 只作用于该次调用，不受 `permission.inherit` / `defaultPreset` 影响（inherit 只用于创建）。
- **权限的显示口径**：`session_list` 的 `PERMISSION` 列与 `session_get` 的 `- permission:` 都读宿主 `permissions` 投影的 `currentValue`（沙箱模式下限 + 审批策略折叠成的一个预设名），读不到时显示 `-`；该列只显示、不支持过滤。

## 工具

所有工具成功时返回纯文本；失败时返回以 `control-hub: ` 开头的文本，不会把异常抛给 agent。

| 工具 | 参数 | 是否唤醒 | 默认 `confirm` |
| --- | --- | --- | --- |
| `session_list` | `workspace`（id/标题/路径）、`cwd`、`title_contains`、`owner`（`self`/`any`/会话 id，默认 `any`）、`status`（枚举，默认取配置）、`limit`（默认取配置，最大 200）、`offset`（默认 0，跳过多少条） | 否 | 不需要 |
| `session_get` | `session_id`（必填）、`include_recent`（默认取配置，0–50） | 否 | 不需要 |
| `session_create` | `message`（默认必填）、`workspace` 或 `cwd`（互斥）、`title`、`agent_preset`、`model`、`provider`、`reasoning_effort`、`permission_preset`（默认继承调用方） | 是（创建即启动） | 不需要 |
| `session_update` | `session_id`（必填）、`title`、`model`、`provider`、`reasoning_effort`、`permission_preset`、`workspace`（id/标题/路径；`''` 表示移出所有分组）、`confirm`（按策略出现） | 否 | `never` |
| `session_close` | `session_id`（必填）、`confirm`（按策略出现） | 停止活动（归档） | `never` |
| `session_open` | `session_id`（必填）、`confirm`（按策略出现） | 否（仅恢复归档） | `never` |
| `session_send` | `session_id`、`message`（均必填）、`confirm`（按策略出现） | 否（inject） | `never` |
| `session_wake` | `session_id`、`message`（均必填）、`confirm`（按策略出现） | 是（`followup` / `steer`） | `never` |
| `session_wait` | `session_id`（必填）、`timeout_ms`（默认/上限取配置）、`confirm`（按策略出现） | 否（只等待） | `never` |
| `session_search` | `query`（必填）、`limit`（默认取配置，最大 50）、`cwd` | 否 | 不需要 |
| `workspace_list` | 无 | 否（只读） | 不需要 |
| `workspace_create` | `path`（必填）、`title` | 否 | 不需要 |
| `workspace_rename` | `workspace`、`title`（均必填） | 否 | 不需要 |
| `workspace_move` | `workspace`（必填）、`before` | 否 | 不需要 |
| `workspace_delete` | `workspace`（必填）、`confirm`（按策略出现） | 否（只删登记） | `always` |
| `workspace_move_session` | `workspace`、`session_id`（均必填）、`before` | 否 | 不需要 |
| `workspace_pin_session` | `session_id`（必填） | 否 | 不需要 |
| `workspace_unpin_session` | `session_id`（必填） | 否 | 不需要 |
| `workspace_archive_sessions` | `workspace`（必填）、`confirm`（按策略出现） | 否（只归档，需目标无活跃会话） | `always` |

补充说明：

- `confirm` 只在 `confirm: non-owned` / `always` 时出现在工具的 JSON Schema 中；`never` 不声明该参数。
- 向自身发送（`session_send` / `session_wake`）默认在所有权检查之前就被拒绝：`control-hub: SELF_TARGET: a session cannot send a message to itself`。配置 `allowSelf: true` 后允许。
- 关闭调用方自身默认被拒绝：`control-hub: SELF_CLOSE_FORBIDDEN: a session cannot close itself`；`close.allowSelf: true` 后允许，`confirm: true` 本身不能绕过该默认。
- `session_update` 未提供任何更新字段时返回 `control-hub: nothing to update`；`workspace` 与 `cwd` 同时提供时 `session_create` 返回 `control-hub: workspace and cwd are mutually exclusive`。
- `session_create` 省略 `workspace` / `cwd` 时使用调用方 cwd；`provider` / `reasoning_effort` 都要求同时提供 `model`，省略 `provider` 时会在模型目录中解析唯一提供该模型的 provider。
- 会话的工作区归属只能推断（宿主既不在列表行、也不在会话头里提供「会话属于哪个工作区」的字段）：先看哪个工作区的 `sessionIds` 登记了它，多个命中取 `path` 最深的；都没登记时，取 `path` 包含会话 `cwd` 的最深工作区。因此嵌套工作区的会话归属子工作区，不会因为父工作区在列表中靠前而被父工作区“抢先”。
- 目标为 `cwd`（含继承的调用方 cwd）时，`session_create` 会反查该 cwd 所属的工作区（先精确匹配 `path`，再取最深包含者）并以 `workspaceId` 提交，使新会话被登记进该工作区的 `sessionIds`；反查不到时仍按 `cwd` 创建，允许未分组。`create.workspace` 策略判定依据仍是 cwd 比较，不受该反查影响。
- `session_get` 只统计 user / assistant 消息，每条截断 500 字符。无文本的消息按内容渲染：有 `tool-call` 块时显示 `(工具调用: <工具名>[, ...])`（按出现顺序），只有 `reasoning` 块时显示 `(仅推理内容)`，两者都没有才显示 `(无文本内容)`。
- `session_get` 通过 `sessions`（live 会话）或 `sessionQuery.observeSession`（cold 会话）读取会话头与事件；读取失败返回 `control-hub: GET_FAILED: <原始错误>`，不再把任何失败都伪装成 `not found`。
- 模型来自宿主的 `modelSelection` 投影，线上形状为 `{ lastUsed, next }`：先取 `next`（宿主已把“已选但还没用过”的选择折叠进 `next`），为空再取 `lastUsed`，模型不是非空字符串时视为“没有模型”。注意 `next` 是 wire 字段名，内部 state 名才是 `pending`——按 `pending` 读会恒为 `undefined`。`session_list` 的 MODEL 列只显示模型 id（没有则 `-`）；`session_get` 显示 `- model: <provider>/<model>`，投影里没有 provider 时只显示模型 id，两者都没有时显示 `-`。
- 权限预设来自宿主的 `permissions` 投影：wire 层只暴露 `{ currentValue }`，所以 `session_list` 的 PERMISSION 列（位置在 MODEL 之后、OWNER 之前）与 `session_get` 的 `- permission:` 都只显示该预设名，读不到时为 `-`。冷会话也能从列表行读到，不需要加载 agent。
- `session_create` 的权限变更发生在 rename / 选模型之后、投递初始任务之前：新会话不会在“非预期权限”下跑第一轮。`permission_preset` 指定的名字不在宿主目录中时，创建照常成功，只是该行渲染为 `- permission: 失败（unknown preset "<name>"；可选项: ...）`，且不执行任何权限变更。
- `session_update` 的权限变更与 title / model 互不干扰，各占一行；`permission_preset` 未知时直接返回 `control-hub: unknown preset ...`，不执行其它变更（不 rename、不选模型）。
- `session_update` 的 `workspace` 调整的是会话被哪些工作区**登记**（`sessionIds`），不是会话目录：宿主 `attachSession` 硬校验会话 cwd 必须等于工作区 `path`，而 cwd 是会话身份字段，所以跨目录“移动”不存在。传工作区 id / 大小写不敏感标题 / 归一化路径时，会先把会话从其它分组 `detachSession`，再向目标 `attachSession`；已在目标分组时幂等（不重复 attach），返回 `- workspace: beta（无变化）`。传空字符串 `''` 表示移出所有分组（`- workspace: 已移出分组`），本来就不在任何分组时返回 `- workspace: 本来就不在分组中（无变化）`。工作区不存在、或 cwd 与工作区 `path` 不等时返回 `- workspace: 失败（...）`，错误文本同时给出两侧路径，且不会先 detach 再失败。该行与 title / model / permission 各占一行、互不影响。
- `/permission` 命令或 `permissionPresets` 服务未挂载的 profile 里，创建仍成功、更新仍返回其它变更结果，权限行渲染为 `- permission: 失败（the host offers no /permission command）`。
- 会话状态只有一条判定规则：`archived` > `running` > `blank` > `idle`；列表里找不到该会话时才回落到 live agent 状态，仍无信息则是 `unknown`。`session_list` 与 `session_get` 共用该规则，所以同一会话在两处的状态必然一致——`blank`（创建后从未运行）不会因为该会话已有已加载的 agent 而变成 `idle`，归档也优先于 `running`。
- `session_list` 的 `owner: self` 表示“调用方创建的会话”：既包括所有权索引里 `ownerSessionId` 为调用方的会话，也包括 `parentSessionId`（或 `parentSession`）为调用方的 subagent 子会话；`any` 是默认值，不做所有者过滤。传入另一个会话 id 时同样匹配“它记录的”和“以它为父会话的”会话。OWNER 列只显示所有权索引里的记录（没有则 `-`），不会因为父会话回落而把 subagent 子会话显示成 `self`——显示与过滤是两个口径，`session_get` 的 `- owner:` 也因此保持一致。
- `session_list` 的 `status` 在参数 schema 中带 `enum`（`all` / `running` / `idle` / `blank` / `archived`），拼错的值由宿主直接拒绝，不再静默回退成 `all`；执行层仍保留一次归一化作为兜底。
- `session_list` 分页：先按全部过滤条件得到完整集合，再 `slice(offset, offset + limit)`。`offset` 小于 0 夹到 0，非数字回落到 0，超过匹配总数时返回 `未找到匹配的会话。`。页脚在 `offset === 0` 时保持 `共 N 个会话（显示 M 个）`，`offset > 0` 时改为 `共 N 个会话（第 X–Y 条，共 N 条匹配）`（X = offset+1，Y = offset+M）；当后面还有匹配行时追加一行 `还有 Z 条未显示，增大 offset 继续`。
- `session_search` 每个会话只渲染一条最佳命中片段（截断 200 字符），摘要格式为 `共 N 条命中，涉及 M 个会话（显示 K 个）`：N 是宿主原始命中条数，M 是去重后的会话数，K 是实际渲染行数。
- **工作区相关语义**：9 个工作区工具的选择器、`filters`、`confirm`、错误与部分成功口径见「[工作区管理](#工作区管理)」。

## 工作区管理

9 个 `workspace_` 工具管理侧栏里的工作区：登记、改名、排序、删除登记、会话排序与置顶、批量归档。写操作只走宿主的 `workspaceController`，读路径只走 `workspaceRegistry.list()` 与 `archivedSessionIds` / `pinnedSessionIds` 两个 getter；插件**不直接改存储**，也**不创建目录、不搬移目录**。

### 边界

- **只登记已存在的目录**：`workspace_create` 把已有目录登记成工作区；目录是否存在、是否合法由宿主校验（如 `workspace/invalid-path`），插件不会替你建目录。
- **删除只删登记**：`workspace_delete` 删除工作区记录，目录、会话日志、归档与置顶集合都不动，原会话变为未分组。删掉的若是默认工作区，宿主不会再自动创建（插件无法识别默认工作区，不做特判，只在结果里保留这条说明）。
- **批量归档保留工作区**：`workspace_archive_sessions` 归档工作区内全部未归档会话，工作区本身保留；可用 `session_open` 逐个恢复。
- **不强制停止会话**：宿主的批量归档遇到任何活跃会话（turn / subagent / job / schedule）会整单拒绝（`workspace/sessions-active`），零写入；插件不会自动停止会话，需要时请先 `session_close`（它走 `stopActivity`）或等待空闲。
- **会话挂靠与单会话归档仍走既有工具**：把会话加入/移出工作区用 `session_update.workspace`（要求会话 cwd 等于工作区 path），单会话归档用 `session_close` / `session_open`。

### 选择器（`workspace` 参数）

`workspace_rename` / `workspace_move` / `workspace_delete` / `workspace_move_session` / `workspace_archive_sessions` 的 `workspace` 参数，以及 `workspace_move` 的 `before`，都按**固定优先级**解析，命中即停：

1. `id`：精确、大小写敏感；
2. `path`：规范化后比较（大小写不敏感、忽略尾部分隔符）；
3. `title`：忽略大小写；命中多个时报错并列出全部候选（id / 标题 / 路径），**不会任选其一**。

都匹配不到返回「工作区不存在: `<needle>`」；空串按参数错误处理。遇到歧义请改用 id 或 path；`workspace_list` 会显示完整 id。

### `filters` 的约束

`filters.denyWorkspaces` / `filters.allowWorkspaces` 与会话工具同源（`deny` 优先；`allow` 为空表示不限制，非空表示白名单）：

- `workspace_list` 只显示通过 filters 的工作区；全被过滤时返回空提示，不算错误。
- 以工作区为目标的写工具（`workspace_rename` / `workspace_move` / `workspace_delete` / `workspace_move_session` / `workspace_archive_sessions`，以及 `workspace_move` 的 `before`）在目标被 filters 隐藏时**拒绝执行并返回错误文本，不会调用宿主写方法**。
- `workspace_create` 用「`path` + 给定 `title`（缺省取路径末段）」构成的目标做同一判定，不可见同样拒绝。
- `workspace_pin_session` / `workspace_unpin_session` 只按 `session_id` 操作，不做 filters 检查。

### `confirm`

只有 `workspace_delete` 与 `workspace_archive_sessions` 读 `confirm`，默认值都是 **`always`**（必须显式传 `confirm: true`）；其余 7 个工作区工具不读该字段，参数里也不会出现。

`non-owned` 表示「目标不是调用方当前所在的工作区」：调用方 cwd 所属的工作区（与 `workspace_list` 的 `[当前]` 标记同一判定）等于目标时不要求确认，否则要求；拿不到调用方 cwd 时按非 own 处理（需要确认）。`never` 一律不要求。

### 9 个工具

| 工具 | 参数 | 行为 |
| --- | --- | --- |
| `workspace_list` | 无 | 按侧栏顺序列出工作区：序号、`[当前]` 标记、标题、完整 id、path、会话数（该工作区有归档/置顶会话时附 `（归档 a，置顶 p）`）；被 filters 隐藏的工作区数量会单独提示。只读。 |
| `workspace_create` | `path`（必填）、`title` | 只登记已存在目录（不创建目录）；同路径已登记时返回已有工作区（`created: false`），即使传了 `title` 也不改名；新建后若给了非空 `title` 且与宿主返回的默认标题不同，再调用一次 `rename`；改名失败按**部分成功**报告（已创建 + 改名失败原因 + 提示用 `workspace_rename` 重试），不报整体失败。 |
| `workspace_rename` | `workspace`、`title`（均必填） | `title` trim 后为空 → 参数错误、不调宿主；重名由宿主拒绝（`workspace/name-conflict`）。 |
| `workspace_move` | `workspace`、`before` | 把工作区移到 `before` 之前；省略 `before` 表示移到末尾；`before` 指向自身 → 拒绝。成功后返回新的完整顺序。 |
| `workspace_delete` | `workspace`、`confirm` | 只删登记（见「边界」）；结果包含被删工作区 id/标题、原会话数（变为未分组）、目录与会话日志未动、归档/置顶集合不变的说明，以及默认工作区不会再自动创建的固定提示。 |
| `workspace_move_session` | `workspace`、`session_id`（均必填）、`before` | 只对**已属于该工作区**的会话生效：`session_id` 不在工作区时拒绝，并提示可先用 `session_update.workspace` 移入；`before` 必须也在同一工作区且不能等于自身；成功后返回该工作区内的新会话顺序。 |
| `workspace_pin_session` | `session_id`（必填） | 置顶会话（要求会话存在且未归档）；失败原因透传（归档会话提示用 `session_open`）。返回当前置顶集合。 |
| `workspace_unpin_session` | `session_id`（必填） | 取消置顶，幂等；返回当前置顶集合。 |
| `workspace_archive_sessions` | `workspace`、`confirm` | 归档该工作区全部未归档会话；结果报告本次新归档数量（最多列出前 10 个 id，更多时写「…等共 K 个」），并说明工作区保留、可用 `session_open` 逐个恢复；有活跃会话时整单拒绝，说明「未归档任何会话（未写入）」，尽量列出活跃会话与活动类型，提示用 `session_close` 或等待空闲；`details` 不可读时仍给出宿主 message 并提示看 `session_list status=running`。 |

### 错误与结果

- 失败统一返回以 `control-hub: ` 开头的文本，不向 agent 抛异常；宿主错误会带上动作、目标（标题/id）与宿主 message（有 `code` 时一并带出，如 `workspace/name-conflict`）。
- 参数非法、选择器解析失败、filters 拦截、`confirm` 未给 → **零宿主写调用**。
- profile 缺少 `workspaceRegistry` 或 `workspaceController` 时分别返回「… service is unavailable in this profile」文本，不崩。
- 写操作成功的结果包含可回读事实（id、标题、数量或新顺序）。

## 消息语义

### `session_send`：只投递（inject）

- 消息以 `role: "user"` 进入目标会话，`source` 为 `{ "kind": "agent-message", "form": "relay" }`；已知发送方时还带 `senderSessionId`。
- 默认正文带归属前缀：`Agent <发送方会话 id> sent a message:\n\n<原消息>`；`attribution: false` 时只保留原消息。`session_get` 中显示为 `[user:agent-message] ...`。
- 只调用宿主的 `inject`：目标**不会**因为收到消息而启动，也不会产生回复；返回 `已向会话 <id> 投递消息（不唤醒）`。
- 如果目标当前空闲且没有后续回合，消息会留在收件箱，直到该会话下次运行。
- 归档会话默认不能直接发送：返回 `control-hub: SESSION_ARCHIVED: ...`，需先 `session_open`；`allowArchived: true` 可跳过该门禁。

### `session_wake`：请求处理（followup / steer）

- 目标空闲：通过 `followup` 投递，消息排队并开启一个新回合。
- 目标运行中：默认通过 `steer` 投递，消息在目标下一步生效，不打断当前步骤；`whenRunning: queue` 时改用 `followup` 排队到下一轮。
- 返回文本带投递方式：`已请求会话 <id> 处理消息（idle → followup）`、`（running → steer）` 或 `（running → followup）`。
- 唤醒不等于等待：需要回复时再调用 `session_wait`，或让目标在后续回合自行回传。
- 与 `session_send` 相同的授权、自发送拒绝和归档检查（由各自的策略决定）。

### `session_wait`：等待空闲（whenIdle + 超时）

- 通过宿主的 `agent.whenIdle()` 等待目标变为空闲；`timeout_ms` 默认取 `timeoutMaxMs`（默认 120000），夹紧到 `1000..timeoutMaxMs`，非法值回落到默认值。
- 变为空闲后读取目标最新的一条 assistant 消息，按 `replyMaxChars` 截断，渲染为 `会话 <id> 已空闲`（有回复时追加 `- reply: ...`）。
- `reply: false` 时完全不读取回复，只返回空闲状态。
- 回复与会话头使用与 `session_get` 相同的读取路径：live 会话读 `sessions`，cold 会话读 `sessionQuery.observeSession`；读取失败时仍返回空闲状态，只是不再附带 `- reply`。
- 归档会话立即返回 `会话 <id> 已归档，不会运行`；目标未加载（cold）但会话确实存在时立即返回 `会话 <id> 空闲（未加载）`。会话是否存在先查 `sessionController.list`，列表里没有再用 `sessionQuery.observeSession` / `sessions` 精确读一次；两者都拿不到时返回 `control-hub: SESSION_NOT_FOUND: session "<id>" not found`，而不是伪装成“空闲（未加载）”。
- 超时返回 `control-hub: WAIT_TIMEOUT: session "<id>" did not become idle within <n>ms`。
- 它不是请求/响应关联：只保证“等待结束时目标空闲”，取回的回复可能来自更早的回合；宿主 agent 没有 `whenIdle` 能力时视为立即空闲。
- 不投递任何消息；默认不需要 `confirm`，但可按 `targets` / `confirm` 策略收紧。

## 搜索

- 复用宿主的 `ctx.sessionQuery` 服务（`searchSessions`）：插件只负责构造请求、按会话去重、补齐标题和渲染。
- `scope: all` 且没有 filters：搜索整个会话索引，不附加 `id` 过滤。
- `scope: owned`：附加 `id` 过滤器，范围 = 所有权索引中 owner 为调用方的会话；调用方 id 不可用或索引为空时直接返回 `没有匹配的会话。`
- `scope: workspace`：附加 `id` 过滤器，范围 = cwd 与调用方 cwd 相同的会话；调用方 cwd 未知时返回空结果。
- `filters` 的 allow/deny 会先被解析成允许的会话 id 集合，再作为 `id` 过滤条件传给宿主；需要会话列表才能判定时，列表服务缺失会退化为“没有任何可见会话”，而不是放开全量搜索。
- 宿主按事件返回命中，同一会话可能重复；插件每个会话只保留第一条（最佳）命中。
- `limit` 默认 20、最大 50；`cwd` 作为精确的 `cwd` 过滤条件传给宿主；`query` 必填。
- 搜索是只读操作，默认不需要 `confirm`。
- 依赖：profile 未挂载 `sessionQuery` 服务时返回 `control-hub: SEARCH_UNAVAILABLE: sessionQuery service is unavailable in this profile`；宿主搜索失败返回 `control-hub: SEARCH_FAILED: <原始错误>`。该服务依赖宿主侧的内容索引（sqlite），索引不可用时搜索同样不可用，其他工具不受影响。

## 所有权索引

`session_create` 默认会把“创建者 → 新会话”的关系写入插件自己的索引：

```text
${DSH_HOME:-~/.dsh}/storages/control-hub/owners.json
```

未设置 `DSH_HOME` 时，Windows 上默认是 `%USERPROFILE%\.dsh\storages\control-hub\owners.json`。路径在每次读写时解析，设置 `DSH_HOME` 会整体切换索引位置；同一 `DSH_HOME` 下的多个 profile 共用该文件。

文件结构：

```json
{
  "session-abc": {
    "ownerSessionId": "session-parent",
    "createdAt": 1760000000000
  }
}
```

- 只有通过 `session_create` 创建的会话会写入记录；`ownership.record: false` 时完全不写。
- 写入采用“临时文件 + rename”的原子替换，进程内并发写入会串行化。
- 读取时文件缺失、无法解析或结构不合法按空索引处理，不会抛错。
- 索引不自动清理已删除会话，也不跨机器同步；没有跨进程锁，多个 DSH 进程同时写是 last-write-wins。

**丢失后的影响**：删除或损坏索引不会删除 DSH 会话，也不会改变会话内容，但“自己创建”的判断会全部退化为“所有权未知”。此时 `targets: owned` 会拒绝原本自己创建的会话，`confirm: non-owned` 会要求确认，`scope: owned` 的列表/搜索会变空；默认的 `targets: any` / `confirm: never` / `scope: all` 不受影响。

恢复方式：

1. **直接使用确认（推荐）**：对目标操作传 `confirm: true`（前提是 `confirm` 不是 `always` 或 `targets` 不是 `owned`）。
2. **停止所有 DSH 进程后手工补写** `owners.json`，为每个会话补 `{ "ownerSessionId": "<创建者会话 id>", "createdAt": <毫秒时间戳> }`；运行中手工编辑可能被后续写入覆盖。
3. **重新创建会话**：新会话会正常写入所有权，旧会话仍需按第 1 或第 2 种方式处理。

## 构建、安装与测试

在仓库根目录（或包目录内）：

```bash
pnpm install   # 安装 TypeScript、tsx、schemastery 与宿主类型包
pnpm check     # tsc --noEmit，检查 src 与 test 类型
pnpm build     # rimraf lib 后 tsc -p tsconfig.build.json，src/ → lib/
pnpm test      # tsx --test，运行全部测试（数量见运行输出）
```

安装到指定 profile（`lib/` 已被 gitignore，必须先构建）：

```bash
pnpm build
dsh plugin --profile <name> add link:D:\myprojects\code\dsh-plugins\packages\control-hub
```

- 安装后需重启 DSH 生效；插件通过 `cordis.patch.yml` 向目标 profile 插入 `tool-control-hub` 行。
- 包入口是 `lib/index.js`，`link:` 安装不会触发构建，缺少 `lib/` 时插件无法加载。
- 更新代码后重新 `pnpm build` 并重启 DSH；`cordis.patch.yml` 中的 `config` 由 HMR 热重载。
- `lib/` 中的运行时 import 只有 `@deepseek-ai/dsh-tools` 与 `@deepseek-ai/schemastery` 两条，都由 DSH runtime resolution 提供，不需要把它们打进包。

## 宿主版本对应

插件的 `devDependencies` 必须与**当前运行的宿主**处在同一套版本上，否则 `pnpm check` 校验的是比运行时更旧的类型：宿主 API 变了（例如 0.3 把模型目录从 `sessionController.modelCatalog()` 搬到 `modelController.catalog()`）编译期不会报，只有对着宿主真实源码比对（下文第 3 步的 `check:contracts`）才会暴露。

当前开发依赖（`packages/control-hub/package.json`）与本项目测过的宿主 DSH `0.3.0-rc.5` 的对应关系：

| 包 | `devDependencies` | 宿主 `0.3.0-rc.5` 内的实际版本 | 本插件用到的符号 |
| --- | --- | --- | --- |
| `@deepseek-ai/cordis` | `~4.2.1` | `4.2.1` | `Context`、`Volatile` |
| `@deepseek-ai/schemastery` | `3.20.1` | `3.20.1` | `z`（运行时 import） |
| `@deepseek-ai/dsh-tools` | `0.3.0-rc.5` | `0.3.0-rc.5` | `defineTool`（运行时 import）、`InferArgs`、`ToolDefinition`、`ToolRunContext`、`ParameterSchemaSpec`、`ParameterPropertySpec` |
| `@deepseek-ai/dsh-agent` | `0.3.0-rc.5` | `0.3.0-rc.5` | `AgentStatus` |
| `@deepseek-ai/dsh-llm` | `0.3.0-rc.5` | `0.3.0-rc.5` | `ContentBlock` |
| `@deepseek-ai/dsh-session` | `0.3.0-rc.5` | `0.3.0-rc.5` | 源码目前未直接 import；保留它把宿主会话包锁在同一版本上 |

宿主里的实际版本不需要重启就能读到：安装目录的 `app.asar` 内，`dsh/node_modules/@deepseek-ai/<pkg>/package.json` 的 `version` 就是运行时版本，`dsh/package.json` 是宿主 runtime 自身的版本。`pnpm check:contracts` 的 `Dependency alignment` 表读的就是这两处，把上表逐包对齐（`OK` / `DRIFT` / `BREAKING`）。

**升级 DSH 之后要做的**：

1. 按上表把 `devDependencies` 里 4 个 `@deepseek-ai/dsh-*`、`schemastery`、`cordis` 改成宿主里的新版本，`pnpm install`（漏改或改错会在第 3 步被报成 `DRIFT` 或 `BREAKING`）；
2. `pnpm check` —— 我们**直接 import** 的宿主类型如果有签名/成员变化，在这里报出来；
3. `pnpm check:contracts` —— 两组检查：插件自己重述的宿主契约（`src/host/contracts.ts`）对着真实宿主源码逐条核对，以及 `devDependencies` 与宿主实际版本的逐包对齐（`OK` / `DRIFT` / `BREAKING`）；覆盖 `tsc` 看不到的那一层；
4. 都绿之后再 `pnpm build` / `pnpm test`。

两层检查不可互相替代：`tsc` 只认 `devDependencies` 里的声明文件，`contracts.ts` 里手写的服务形态（`ctx.get('...')` 的返回值）是运行时事实，只有 `check:contracts` 会去读 `app.asar` 里的宿主源码比对。

预发布版本请写精确版本（`0.3.0-rc.5`）或与宿主同一档的 `~`（cordis 的 `~4.2.1`），不要用 `^`：rc 之间也会有破坏性改动，`^` 可能装到与宿主不同的 rc。

## 已知限制

- **归档会话需先恢复**：`session_send` / `session_wake` 默认不会隐式 `session_open`，归档目标直接返回 `SESSION_ARCHIVED`。
- **不能关闭自己（默认）**：`allowSelf: false` 时返回 `SELF_CLOSE_FORBIDDEN`，`confirm: true` 也无法绕过。
- **搜索依赖宿主 sqlite 服务**：`session_search` 依赖 `sessionQuery` 及其内容索引；profile 未提供该服务或索引不可用时返回 `SEARCH_UNAVAILABLE` / `SEARCH_FAILED`。
- **改 Host 插件需重启**：插件代码在 DSH 启动时加载；修改源码、重新构建后必须重启 DSH。仅有 `cordis.patch.yml` 的配置变更可热重载。
- **`wait` 不是请求/响应关联**：只等待目标空闲并返回最新 assistant 消息，超时后不撤回任何消息；`timeoutMaxMs` 同时是默认值与上限。
- **所有权覆盖不完整**：只记录本插件 `session_create` 创建的会话；插件启用前存在的会话在 `targets: owned` / `confirm: non-owned` 下永远视为“所有权未知”。
- **索引会累积且无跨进程锁**：已删除会话的记录不会自动清理；多个 DSH 进程写同一 `DSH_HOME` 时可能互相覆盖。
- **输出为纯文本且截断**：列表每页最多 200 行，用 `offset` 翻页；`session_get` 最近消息最多 50 条、每条 500 字符；`session_wait` 回复由 `replyMaxChars` 控制；`session_search` 片段最多 200 字符，且没有结构化输出字段。
- **跨目录移动会话不存在**：宿主 `attachSession` 要求会话 cwd 与工作区 `path` 严格相等，cwd 又是会话身份字段、创建后不可改；`session_update` 的 `workspace` 只能调整会话被哪个工作区分组登记（例如纠正过期登记、把会话移出分组），不能把它搬到另一个目录。
- **依赖宿主服务**：某些 profile 可能不提供 `sessionController`、`workspaceController`、`sessionQuery`、`sessions` 或 `workspaceRegistry`，相关工具会返回服务不可用的错误文本；`session_get` / `session_wait` 的会话读取需要 `sessions` 或 `sessionQuery` 至少有一个可用，`session_update` 的 `workspace` 需要 `workspaceRegistry` 提供带 `attachSession` / `detachSession` 的工作区实体。
- **`steer` 会影响正在运行的回合**：消息插入目标下一步，可能改变其当前任务走向；需要排队语义时配置 `whenRunning: queue`。
- **没有发送预算**：不限制消息条数、频率或目标数量，需要节制时由调用方自行控制。
- **`confirm` 不是安全边界**：它只用于防止误操作，不能阻止有意操作。
- **`enabled: false` 是注册期行为**：修改后由 HMR 触发插件重新 apply；若宿主未重新加载，工具仍按旧表存在。
- **工作区工具只动登记**：`workspace_*` 只登记、排序或删除工作区记录，不创建目录、不搬移目录；会话的 cwd 仍是身份字段，跨目录“移动”不存在（见上一条）。
- **`workspace_delete` 不可撤销**：删除登记后原会话变为未分组，需要重新登记；删除的是默认工作区时不会再自动创建。
- **批量归档不停止会话**：`workspace_archive_sessions` 遇到活跃会话整单拒绝（零写入），插件不会代你停止或等待。
- **工作区选择器要求唯一**：标题重名时必须改用 id 或 path，否则工具会报歧义并列出候选。

## 与 Codex 协作工具的对应关系

| Codex 工具 | control-hub 工具 | 说明 |
| --- | --- | --- |
| `spawn_agent` | `session_create` | `message` 默认必填，创建后立即启动新会话并记录所有权。 |
| `send_message` | `session_send` | 只投递（inject），不唤醒目标、不等待回复。 |
| `followup_task` | `session_wake` | 空闲目标 `followup` 开启新回合；运行中默认 `steer`，可配置为排队。 |
| `wait_agent` | `session_wait` | 等待目标空闲（默认/上限 120s，夹紧 1s–600s），取回最新 assistant 回复。 |
| （列表 / 查看） | `session_list` / `session_get` | 定位会话 id、查看元数据与最近消息。 |
| （无直接对应） | `session_search` / `session_close` / `session_open` / `session_update` | 内容搜索、归档管理、标题、模型、权限预设与工作区分组调整。 |
| （无直接对应） | `workspace_list` … `workspace_archive_sessions` | 工作区登记、改名、排序、删除登记、会话排序/置顶与按工作区批量归档。 |

## 图标与奶蛙素材

- 插件图标：[s050「Naiwa curious head tilt」](https://naiwa.meme/en/sticker/s050/) 的头部特写（WencueCryforme / NaiWa-Universe，MIT）。
- 配置页海报：[s031「Naiwa belly laugh, head thrown back」](https://naiwa.meme/en/sticker/s031/)（WencueCryforme / NaiWa-Universe，MIT）。
- 配置页状态伙伴：[s038「Naiwa drinking bubble tea」](https://naiwa.meme/en/sticker/s038/)、[s054「Naiwa lost in thought, chin in hand」](https://naiwa.meme/en/sticker/s054/)、[s063「Naiwa standing at attention」](https://naiwa.meme/en/sticker/s063/)（均为 WencueCryforme / NaiWa-Universe，MIT）；未保存、保存成功等状态还会分别复用 s050 与 s031 的姿势。
- 简介横幅：[s050「Naiwa curious head tilt」](https://naiwa.meme/en/sticker/s050/)（WencueCryforme / NaiWa-Universe，MIT）。

配置页的插画统一取自 WencueCryforme / NaiWa-Universe 的原版经典风格素材（均为 MIT）：不再混用 Ti 等其它二创画风的贴纸。伙伴会随状态切换姿势和轻量动效：空闲时饮茶，有未保存修改时好奇探头并显示 `!`，保存中托腮思考，保存成功时捧腹笑并冒星，只读时立正；加载与不可用状态的顶部海报也会切换姿势。

除了完整角色，界面还把奶蛙的标志性元素拆成装饰纹样：背景黄色浮球上露出一对绿色大眼，控制台卡片顶边探出只画了头顶、眼睛和扒边手指的奶蛙，统计胶囊、选中工具、面板图标与伙伴底座则使用腹部奶白、蛋黄与肚脐弧线。眼睛会在状态变化时转动或眯成笑眼，所有装饰仅通过样式呈现，不进入界面文案和无障碍树；系统开启“减少动态效果”时关闭动画。

来源、修改说明与许可全文见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。

![2024 年最初的奶蛙截图](docs/naiwa-origin.png)

上面是 2024-10-02 星野智能体使用的最初奶蛙截图（[失传媒体存档](https://web.archive.org/web/20261206190835/https://lostmedia.wikidot.com/deleted:naiwa)）；该图没有开放许可，仅作非商业出处展示。

奶蛙是网友基于「奶龙」的二次创作形象；画师的 MIT 许可不覆盖原角色著作权。本项目为个人非商业插件，商业使用前请另行确认授权。

## 许可证

[MIT](../../LICENSE)
