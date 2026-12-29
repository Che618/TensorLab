# TensorLab 系统总体结构与 Token 工厂接口说明

> 文档版本：`tensorlab-integration-1`
> 编写日期：2026-12-28
> 适用范围：TensorLab 当前工作区、浏览器演示站点、可信本机服务及后续 Token 工厂联调

## 1. 文档目的

本文把 TensorLab 的系统结构、张量处理流程、Token 工厂接入方式、接口对象、计量字段、贡献核算边界和联调步骤合并说明，作为项目内部开发、向其他单位解释接口和安排后续联调的共同依据。

本文描述的是当前实现和可落地的接口适配边界。Token 工厂生产地址、鉴权凭据、课题四真实向量样本、价格表及结算规则尚未提供，因此本文中标为“待联调”“待确认”的内容不能表述为已经完成的生产能力。

## 2. 平台定位

TensorLab 是 Token 工厂链路中的**张量数据处理与优化工具**，基本业务方向是：

```text
Token 工厂提供数据资源、运行参数和授权
        ↓
TensorLab 接收、校验、表示、索引、复用和按需供给
        ↓
TensorLab 返回张量产物、来源链路、处理轨迹和计量证据
        ↓
Token 工厂统一运营、计费、贡献核验和收益结算
```

TensorLab 的主要职责是：

1. 接收上游已经完成专业处理、质量审核、授权和脱敏的数据或工具输出。
2. 保存输入原件的稳定摘要和来源声明，登记来源、版本、使用范围及可选的上游资源编号。
3. 生成或接收文本、图像及其他数据的张量表示，记录 shape、dtype、工具版本、参数和依赖。
4. 建立资源索引，按照任务需要检索片段或选择张量资源。
5. 对相同输入、相同版本和兼容参数进行资源复用，避免重复计算；依赖或版本发生变化时只重算受影响部分。
6. 输出可追溯的供给清单和工厂交换包。
7. 记录数据编码计量、模型 usage、张量元素量、处理耗时、复用情况和评估状态，为工厂后续运营核算提供证据。
8. 通过任务反馈支持反馈驱动策略优化，研究如何在质量约束下减少后续任务的无效探索和计算开销。

TensorLab 不负责上游领域专业质检，不把库内编码和索引宣传为专业科学数据处理，不自行决定 Token 工厂的价格、营收、分账比例或最终贡献金额。

## 3. 系统总体结构

### 3.1 组件分层

| 层次 | 组件 | 主要职责 | 当前状态 |
|---|---|---|---|
| 主入口 | `dist/index.html`、`dist/v8.mjs` | 系统概览、反馈驱动策略优化、预算实验入口 | 已部署，浏览器内执行离线算法 |
| 张量工作区 | `dist/tools.html`、`dist/lab.mjs` | 数据接收、表示配置、张量资源、检索、供给、复用实验、运行记录 | 已实现本地演示流程 |
| 表示流水线 | `dist/pipeline.mjs` | 解析、清洗、分块、Token ID、特征、索引、依赖和缓存 | 已实现文本/图像演示路径 |
| 接收与交付 | `dist/collection.mjs` | 接收凭据、供给清单、来源快照和交付追溯 | 已实现浏览器记录 |
| 工厂适配 | `dist/factory-contract.mjs` | 工厂输入校验、运行 API 客户端、输出交换包、UI bridge 校验 | 已实现协议适配和模拟回归，未配置生产地址 |
| 服务端集成适配器 | `integration_api.py` | 接受工厂 `/run` 回调、调用东华数据 API、矩阵张量转换/精确复用、向工厂回传、为东华提供结果查询 | 已完成本地模拟服务与接口测试；外部地址/字段仍待联调 |
| 本地服务 | `start.py`、`supply.py`、`resources.py` | 可信本机静态页面和旧接口 | 可运行，不等于生产工厂服务 |
| 反馈优化算法 | `budget.py`、`recursive.py`、`purify.py`、`v8.py` | 预算决策、反馈筛选、策略更新、验证、批准与回滚 | 独立水温教学任务可运行 |
| 浏览器存储 | IndexedDB、Pyodide 文件系统 | 保存资源、接收凭据、供给记录和浏览器内实验记录 | 仅当前浏览器和站点来源可见 |
| 研究记录 | `records/rsi.db`、`records/supply.db`、`records/v8.db` | 本机研究和服务记录 | 需保护，不能打包到站点 |

### 3.2 两条业务链

系统当前有两条相关链路：

**张量资源处理与供给链**：

```text
接收来源 → 保存原件摘要 → 生成表示 → 建立索引 → 检索/按需供给
    ↑                                      ↓
版本变化/异常隔离 ← 复用判断 ← 供给记录与追溯 ← 任务反馈
```

**反馈驱动策略优化链**：

```text
任务执行 → 质量/用量/失败反馈 → 经验筛选 → 策略更新
    → 独立验证 → 批准或回滚 → 下一批任务
```

当前三领域张量供给演示和独立水温预算研究都能运行，但尚未证明三领域真实任务已经接入预算优化，也不能把离线教学结果写成真实模型或真实账单收益。

## 4. 张量处理流程

### 4.1 输入前提

TensorLab 接收的资源应由上游提供以下信息：

- 稳定的数据集或资源 ID；
- 来源单位、课题、数据集或项目标识；
- 来源版本和文件 SHA-256；
- 原始文件或受控下载引用；
- 专业审核、授权、脱敏和使用范围声明；
- 若已有向量：表征模型、模型版本、维度、dtype、归一化方式、距离度量和向量到原始证据的映射；
- 数据撤回、更新和失效通知方式。

只有向量维度，不能证明向量处于同一表征空间。没有原始证据映射，不能完成可靠追溯。没有同版本查询编码器或查询向量服务，不能直接承诺语义检索可用。

### 4.2 现有流水线

文本路径通常为：

```text
文档解析 → Unicode 规范化 → 文本分块 → Token ID 编码
       → TF-IDF/LSA 特征 → 文本余弦索引
```

图像路径通常为：

```text
图像解码 → 缩放/裁剪 → 区域切分 → RGB 像素编码
       → 视觉特征 → 区域余弦索引
```

每个步骤保存输入依赖、算子名称、版本、参数、结果摘要、shape、dtype、校验摘要和是否复用。兼容性判断至少包括来源摘要、算子版本、参数、父节点键和输出校验摘要。

### 4.3 资源复用规则

| 情况 | 处理方式 |
|---|---|
| 输入、版本、参数和依赖全部一致 | 复用已验证节点 |
| 只改变下游特征模型 | 保留解析、清洗、分块和编码，重算受影响特征及索引 |
| 改变分块参数 | 保留更上游仍兼容的步骤，重算分块之后的步骤 |
| 来源内容或版本改变 | 旧资源不自动当作新版本结果，按依赖重新生成 |
| 节点反馈异常 | 隔离该节点及下游依赖，保留历史供给快照 |
| 只需要中间张量 | 在指定步骤停止，避免无需求的后续计算 |

复用命中不等于任务质量正确。供给前仍需检查资源结构、来源凭据、索引关联、片段一致性和必要的人工核对。

## 5. 数据对象和版本化契约

### 5.1 接收凭据 `tensorlab-receipt-1`

接收凭据保存在来源记录的 `receipts` 字段，记录上游声明及其引用，不代替专业审核。

```json
{
  "schema": "tensorlab-receipt-1",
  "id": "RCV-...",
  "timestamp": 0,
  "source_hash": "原文件 SHA-256",
  "source_name": "records.csv",
  "nature": "upstream-declared | synthetic",
  "domain": "科学领域",
  "project": "来源课题或数据集",
  "provider": "提供方",
  "version": "上游版本",
  "upstream_resource_ref": "Token 工厂或上游资源编号",
  "quality_ref": "审核材料引用",
  "scope": "允许的使用范围",
  "verification": "登记声明，未执行领域专业质检"
}
```

### 5.2 供给清单 `tensorlab-supply-1`

供给清单保存在执行记录的 `deliveries` 字段，保留生成时的来源、表示和片段快照。

```json
{
  "schema": "tensorlab-supply-1",
  "id": "SUP-...",
  "query": "本次任务检索条件",
  "source": {"name": "records.csv", "hash": "...", "receipt": {"...": "生成时快照"}},
  "execution": {"run_id": "...", "config": {}, "reused_steps": 4, "steps": 6},
  "representation": {"index_key": "...", "feature_key": "...", "shape": [3, 768], "dtype": "float32"},
  "fragments": [{"block_id": "...#0", "row": 0, "text": "片段内容", "score": 0.91}],
  "metering": {"returned_fragments": 1, "llm_calls": 0, "llm_tokens": null},
  "location": "索引块位置说明"
}
```

### 5.3 工厂交换包 `tensorlab-factory-package-1`

`makeFactoryPackage()` 将供给清单、运行记录和张量节点封装为本地交换对象。典型内容包括：

```text
manifest
├─ run：运行号、配置、步骤、版本、校验摘要、复用/重算
├─ inputs：来源文件、来源摘要、接收凭据、上游资源编号、使用范围
├─ outputs：张量资源 ID、文件、shape、dtype、节点摘要
├─ supply：检索条件、返回片段和位置
├─ lineage：来源 → 表示 → 供给的关联
├─ metering：数据编码、模型 usage、处理量、计费状态、贡献引用
└─ evaluation：结构检查、科学质量和任务质量状态
files
├─ feature-tensor.json
└─ encoded-tensor.json（文本路径可有）
```

## 6. Token 工厂无界面接口

接口实现位于 `dist/factory-contract.mjs` 的 `SciToolClient`。当前代码遵循参考文档中的开放接口形态，但实际服务地址、授权方式和平台最终字段仍以 Token 工厂确认版本为准。

### 6.1 运行生命周期

```text
创建运行或接收工厂回调
  → GET /tool-runs/{run_no}/inputs
  → 下载并校验输入文件
  → POST /progress（可选，多次）
  → TensorLab 处理、复用、校验和封装
  → POST /output（仅一次，带 Idempotency-Key）
  → 失败时 POST /fail
```

### 6.2 接口清单

| 方法 | 路径 | 客户端方法 | 说明 |
|---|---|---|---|
| `GET` | `/tools` | 工厂负责 | 查看已上架工具；TensorLab 接入时确认工具编码 |
| `POST` | `/tool-runs` | `createRun()` | 外部模式下主动创建运行 |
| `GET` | `/tool-runs/{run_no}/inputs` | `inputs()` | 获取参数、数据集和文件描述 |
| 下载 | `files[].download_url` | `downloadInput()` | 防止错误信封冒充文件，校验字节数和 SHA-256 |
| `POST` | `/tool-runs/{run_no}/progress` | `progress()` | 上报 0–100 整数进度 |
| `POST` | `/tool-runs/{run_no}/fail` | `fail()` | 上报稳定错误代码和原因 |
| `GET` | `/tool-runs/{run_no}` | `status()` | 查询运行状态 |
| `POST` | `/tool-runs/{run_no}/output` | `output()` | 回传唯一输出，带幂等键 |

所有普通 JSON 请求都应同时检查 HTTP 状态码和顶层 `code`。HTTP 非 2xx 直接失败；HTTP 200 但 `code != 0` 也失败。失败响应中的 `error_key` 位于 JSON 顶层，不能只读取 `data`。

### 6.3 运行回调

外部运行模式建议向 TensorLab 回调以下字段：

```json
{
  "run_no": "RUN-...",
  "task_no": "TASK-...",
  "run_token": "本次运行专属令牌",
  "api_base": "https://factory.example/sci/api/v1/open",
  "inputs_path": "/tool-runs/RUN-.../inputs",
  "timeout_sec": 600,
  "params": {
    "operation": "prepare_and_index",
    "representation_contract": "tensorlab-representation-1",
    "reuse_policy": "compatible_exact",
    "metering_profile": "factory-defined-v1"
  }
}
```

`validateToolRunContext()` 校验运行号、任务号、令牌、基址、路径和参数大小。令牌只放请求头，不写入日志、交换包或页面。

### 6.4 输入响应和文件校验

TensorLab 期望工厂输入响应具有以下核心结构：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "run_no": "RUN-...",
    "task_closed": false,
    "params": {"operation": "prepare_and_index"},
    "datasets": [{
      "dataset": {
        "id": 17164,
        "catalog_no": "CAT-...",
        "title": "数据集标题",
        "version": "v3",
        "format": "csv",
        "source_ref": "UPSTREAM-..."
      },
      "files": [{
        "id": 1,
        "file_name": "records.csv",
        "size_bytes": 12345,
        "sha256": "...",
        "download_url": "短期授权地址"
      }]
    }]
  }
}
```

处理规则：

1. 检查 `code == 0`、HTTP 状态和 `task_closed`。
2. 检查数据集数量、稳定 ID、版本和文件名。
3. 下载后检查 HTTP 状态、文件标识、字节数和 SHA-256。
4. 仅向同源或已配置的文件域名发送 `X-Run-Token`，禁止跟随跨源重定向携带凭据。
5. 下载失败、授权失败、摘要不一致或任务关闭时，不继续处理并调用 `/fail`。

### 6.5 输出回传

`makeToolOutputRequest()` 可构造符合参考开放接口的 JSON + Base64 请求体：

```json
{
  "meta": {
    "title": "TensorLab 张量处理结果",
    "summary": "张量产物、来源映射、计量与评估状态；金额由 Token 工厂核算",
    "format": "json",
    "modality": "tensor"
  },
  "source": {
    "type": "files",
    "files": [{"name": "tensorlab-output.json", "content_base64": "..."}]
  }
}
```

回传要求：

- 每个运行只回传一个输出数据集；
- `Idempotency-Key` 不超过 128 字符，网络重试必须使用相同键和相同请求体；
- JSON 内联结果受请求体上限约束；较大的张量应按工厂支持的 multipart 方式上传；
- 输出应保留 `manifest`、张量数据、来源链、计量清单和评估清单；
- 不将短期下载地址、运行令牌、密钥和个人敏感原文写入输出包；
- 回传成功只说明工厂接受结果，不等于科学质量、任务质量或结算已经确认。

## 7. 有界面接入接口

有界面接入沿用参考文档的 `sci-tool-bridge-v1`，页面通过 `postMessage` 与 Token 工厂宿主通信，不直接请求工厂业务 API。

### 7.1 统一消息

```json
{"source": "sci-tool-bridge-v1", "type": "消息类型", "payload": {}}
```

页面发给宿主：

| `type` | 作用 | 关键字段 |
|---|---|---|
| `ready` | 页面加载完成 | `{}` |
| `submit` | 请求创建运行 | `input_dataset_ids`、`params`、`job_name` |
| `cancel` | 取消运行 | 可选 `run_no` |
| `refresh` | 刷新状态 | 可选 `run_no` |

宿主发给页面：

| `type` | 作用 |
|---|---|
| `init` | 工具信息、输入数据集、配置限制、当前运行 |
| `run-update` | 排队、执行、成功、失败或取消状态 |
| `action-result` | 对提交、取消、刷新动作的明确回执 |

### 7.2 提交参数

`validateToolUiSubmit()` 约束：

- `input_dataset_ids` 是 1–20 个不重复的正整数；
- `params` 必须是 JSON 对象，序列化后不超过双方约定的上限；
- `job_name` 可选，非空时不超过 128 个 Unicode 字符；
- 页面不能把价格、分账比例或结算金额作为权威输入；
- 参数错误必须通过 `action-result(ok=false)` 返回，不能启动运行。

### 7.3 页面状态

建议状态为 `queued`、`running`、`succeeded`、`failed`、`cancelled`。进度达到 100 不代表运行已经结束；页面只有收到终态 `run-update` 才能显示处理完成。

页面展示时必须分开：

| 展示内容 | 来源 | 规则 |
|---|---|---|
| shape、dtype、元素数、资源版本 | TensorLab manifest | 说明为张量资源属性 |
| 数据 Token 化单位 | TensorLab 编码计量和工厂口径 | 显示单位、版本、有效数和补齐数 |
| 模型 input/output/reasoning tokens | 网关 usage 或工厂核验 | 未提供时显示未知，不填 0 |
| 费用、营收和贡献值 | Token 工厂计费/归因服务 | 只读展示价格表和规则版本 |
| 复用和重算量 | TensorLab 运行轨迹 | 表示处理事实，不直接等于收益 |

## 8. Token 化、计费和贡献边界

### 8.1 三种量不能混用

| 计量对象 | 例子 | 是否是模型 Token |
|---|---|---|
| 数据编码单位 | Unicode 码点 ID、UTF-8 字节 ID、工厂认可的 tokenizer 单位 | 不一定；由工厂定义是否纳入运营口径 |
| 张量规模 | 元素数、shape、dtype、文件字节数 | 不是模型 Token |
| 模型 usage | `prompt_tokens`、`completion_tokens`、`reasoning_tokens` | 只有网关或工厂 usage 能证明 |

文本路径从 Token ID 张量有效长度数组计算数据编码单位，并将 padding 单独记录。当前字段包括：

```json
{
  "status": "measured",
  "method": "unicode_codepoint_ids | utf8_byte_ids",
  "version": "tensorlab-token-id-1",
  "input_units": 100,
  "output_units": 100,
  "padding_units": 20,
  "unit": "unicode_codepoint | utf8_byte",
  "billing_mapping": "not_assigned_by_tensorlab"
}
```

图像路径没有文本 Token ID 计量时使用 `not_applicable`。模型未被调用时，`model_usage.status` 应明确写明未调用或不适用；不能把离线代理长度写成真实模型 Token。

### 8.2 计费和贡献责任

TensorLab 提供：

- 输入资源、版本和 SHA-256；
- 接收凭据和上游审核声明引用；
- 表示工具、参数和依赖；
- 生成/复用/重算事实；
- 数据编码计量、处理耗时和张量规模；
- 模型 usage（只有实际获得时）；
- 输出资源和供给片段的来源链路；
- 提供方和 TensorLab 处理方的贡献引用。

Token 工厂负责：

- 价格表和价格表版本；
- 运营 Token 口径及单位换算；
- 用户、提供方、处理方和平台主体的身份映射；
- 计费、营收、分账、退款、失败和重复消费规则；
- 贡献确认、审计和最终结算。

因此，TensorLab 不能因为产生了向量、节省了计算或记录了复用，就直接写入收益金额或自动认定某方贡献已经成立。

## 9. 安全、幂等和数据保留

1. API Key、运行令牌和下载签名只在受控请求头或短期内存中使用，不写入源码、页面、日志、截图或导出包。
2. 服务端配置可信工厂基址；不能无条件信任回调体中的 `api_base`。
3. 只对同源或白名单文件域名发送运行令牌，禁止跨源重定向携带凭据。
4. 输出回传使用幂等键；同键同体可以重放，同键异体必须拒绝。
5. 输入文件按数据集 ID 分目录保存，避免不同数据集的同名文件覆盖。
6. 输入、输出和历史版本保留摘要，不能原地覆盖历史供给快照。
7. 失败、超时、取消、未测量和未知状态都要保留，不能只导出成功记录。
8. 浏览器 IndexedDB 只适合演示和单浏览器记录，不能代替 Token 工厂共享存储、权限系统和生产审计库。

## 10. 当前实现和待联调边界

| 能力 | 当前情况 | 说明 |
|---|---|---|
| 本地张量表示、索引和复用 | 已实现 | 文本/图像演示路径可运行 |
| 来源接收凭据 | 已实现 | 支持上游资源编号字段，保存声明快照 |
| 供给清单和追溯 | 已实现 | 记录来源、片段、索引、运行和复用信息 |
| 工厂交换包导出 | 已实现 | 可从运行记录导出 JSON 交换包 |
| 输入/回调/文件校验器 | 已实现 | 通过 `factory-contract.mjs` 进行结构、大小和摘要校验 |
| `SciToolClient` | 已实现适配层 | 可配置基址，模拟响应回归通过，未配置生产地址 |
| 服务端 `integration_api.py` | 已完成本地模拟实现 | 接受 `/run`、读取东华 API、CSV/JSON 矩阵转张量与精确复用、multipart 回传工厂、授权结果查询；字段和地址仍待双方确认 |
| `sci-tool-bridge-v1` 校验 | 已实现工具函数 | TensorLab 主站尚未改造成工厂 iframe 页面 |
| Token 工厂真实 API | 未完成 | 缺生产地址、认证、权限和部署方式 |
| 课题四真实向量接收 | 未完成 | 尚未收到样本、空间契约和证据映射 |
| 生产共享存储 | 未完成 | 当前主要是浏览器存储/本机存储 |
| 计费、营收和贡献结算 | 未完成 | 规则由 Token 工厂提供并核验 |
| 真实模型 Token 节省 | 未证明 | 需要授权任务、真实 usage 和独立质量评估 |

## 11. 联调实施顺序

### 阶段一：契约确认

由 Token 工厂确认 API 基址、TLS、认证方式、工具编码、运行状态码、错误信封、输入下载签名、上传限制、幂等规则和 UI 宿主 origin。由课题四提供经授权的小样本、向量格式、模型版本和原始证据映射。

### 阶段二：模拟联调

使用脱敏或合成样本验证：

1. 创建运行或接收回调；
2. 获取输入和文件摘要；
3. 下载并校验文件；
4. 生成或复用张量；
5. 上报进度和错误；
6. 生成唯一输出和幂等回传请求；
7. 工厂读取输出 manifest；
8. 关联运行号、数据集、资源、计量和贡献主体。

模拟联调结果必须标记为模拟，不能写成真实数据效果。

### 阶段三：真实小样本

先只处理一个授权数据集、一个明确任务和一个小输出，验证来源、向量、原始证据、索引和结果回传。建议首轮不接入生产计费，只检查双方记录能否按运行号和资源 ID 对齐。

### 阶段四：计量与评估

确认数据编码单位是否纳入工厂运营口径；同步记录模型 usage、缓存命中、失败、重试、处理时延和输出大小。任务必须有独立评分器或人工复核规则，分别报告首轮质量、最终质量、每成功交付成本和探索/验证开销。

### 阶段五：生产接入

完成权限、配额、审计、共享存储、失败恢复、密钥管理和结算回执后，才允许开启生产回传。GitHub Pages 继续作为演示和离线验证入口，不能直接承担生产密钥或生产数据。

## 12. 验收清单

- [ ] Token 工厂确认 API 基址和环境区分。
- [ ] Token 工厂确认运行令牌、API Key、下载签名和权限期限。
- [ ] 双方确认输入/输出 JSON、状态码、错误字段和文件大小上限。
- [ ] 双方确认 `Idempotency-Key` 的重试和冲突行为。
- [ ] 课题四提供授权样本、向量空间说明和原始证据映射。
- [ ] TensorLab 能从运行输入生成接收凭据和内部规范化对象。
- [ ] 文件下载完成字节数和 SHA-256 校验。
- [ ] 输出包包含张量、manifest、lineage、metering 和 evaluation。
- [ ] 数据编码单位与模型 usage 分开记录。
- [ ] 未测量值使用 `null` 或明确状态，不用 0 代替未知。
- [ ] 失败、取消、超时、重复提交和版本冲突都有可追溯记录。
- [ ] 工厂能按运行号、数据集 ID、资源 ID 和贡献主体 ID 对齐记录。
- [ ] 计费和贡献结果由工厂返回并注明规则版本。
- [ ] 真实小样本独立验证通过后，才扩大任务规模。

## 13. 相关文件

- [TensorLab 工具接入（无界面）](../TensorLab工具接入-无界面.md)
- [TensorLab 工具接入（有界面）](../TensorLab工具接入-有界面.md)
- [张量库演示闭环与导师汇报说明](07_张量库演示闭环与导师汇报说明.md)
- [线上纯前端部署与验收](08_线上纯前端部署与验收.md)
- [V8 系统架构与运行说明](V8系统架构与运行说明.md)
- [模型接入与训练说明](模型接入与训练说明.md)
- [工厂适配实现](../dist/factory-contract.mjs)
- [东华与 Token 工厂集成服务部署及接口文档](11_东华与Token工厂集成服务部署及接口文档.md)
- [集成服务 OpenAPI](interfaces/tensorlab-integration-openapi.yaml)
