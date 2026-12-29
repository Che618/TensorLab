# TensorLab 工具接入（无界面）

> 面向 Token 工厂的工具开发者。TensorLab 作为无独立界面的张量数据处理工具，由 Token 工厂工作台创建运行、提供输入并接收处理结果。
>
> **定位：Token 工厂 → TensorLab 张量处理与优化 → Token 工厂。** 输入可以是已审核的数据集及其已有表示；TensorLab 进行资源登记、张量表示转换、索引组织、按需选择与复用，输出一个可追溯的处理结果包。Token 化与使用计量元数据随结果返回，为 Token 工厂后续统一运营、计费和贡献核算提供依据。TensorLab 不自行确定平台价格、分账比例或最终结算金额。
>
> 本文是面向现有 TensorLab 的**对接契约草案**。目前尚无课题四真实数据，也没有与 Token 工厂完成生产接口联调。路径中的 `{BASE}`、鉴权配置、文件存储方式及费用规则需由双方确认；下文不是已上线 API 的声明。

## 1. 一句话模型

**一次运行 = Token 工厂提供 1–20 个输入数据集及参数 → TensorLab 校验并生成或复用张量资源 → 回传恰好 1 个输出数据集及处理清单。** 输出数据集可含多个文件：张量/向量文件、资源清单、来源与版本映射、计量明细和评估报告。

建议将对接基址配置为环境变量 `TOKEN_FACTORY_OPEN_BASE`，协议确认前使用占位符：

```text
BASE = {TOKEN_FACTORY_OPEN_BASE}
```

不要把 Token 工厂地址、密钥、运行令牌或价格表硬编码到 TensorLab 源码、静态网页、日志或示例数据中。GitHub Pages 是演示部署，不是接收生产任务的后端。

## 2. 接入方式

| 方式 | 运行位置 | 适用情形 | TensorLab 需要实现 |
|---|---|---|---|
| 外部 HTTP 工具 | TensorLab 受控服务 | Token 工厂能访问 TensorLab 服务 | 接收运行通知，按运行令牌取输入、处理并回传 |
| 工具包平台内运行 | Token 工厂的隔离执行环境 | 工厂支持上传工具包和命令 | 使用工厂注入的运行上下文调用开放接口 |

两种方式共用本文件第 3 节的运行生命周期和数据契约。实际选择取决于 Token 工厂的调度与网络部署能力。现有 `start.py` 仅为可信本机服务，带本地存储和串行锁，不能直接视为生产服务。

## 3. 运行接口建议

以下路径沿用参考接入说明的工具运行模式。Token 工厂需确认实际路径、状态码和错误信封后才能联调。

| 方法与路径 | 方向 | 用途 |
|---|---|---|
| `POST {BASE}/tool-runs` | TensorLab → 工厂 | 外部模式下创建处理运行（由工厂页面提交时可不调用） |
| `GET {BASE}/tool-runs/{run_no}/inputs` | TensorLab → 工厂 | 获取参数、输入数据集和文件下载描述 |
| `POST {BASE}/tool-runs/{run_no}/progress` | TensorLab → 工厂 | 上报处理进度 |
| `POST {BASE}/tool-runs/{run_no}/output` | TensorLab → 工厂 | 回传唯一输出数据集 |
| `POST {BASE}/tool-runs/{run_no}/fail` | TensorLab → 工厂 | 记录处理失败 |
| `GET {BASE}/tool-runs/{run_no}` | TensorLab → 工厂 | 查询运行状态 |

写操作使用工厂颁发的本次运行凭据，例如 `X-Run-Token: <run_token>`；结果回传另带 `Idempotency-Key`。只按 Token 工厂最终确认的身份机制实现。不得把服务端凭据交给浏览器页面。

### 3.1 创建运行

如果 Token 工厂通过工作台创建运行，工厂向 TensorLab 外部运行端点发送回调。建议回调体：

```json
{
  "run_no": "RUN-20261228-EXAMPLE",
  "task_no": "TASK-20261228-EXAMPLE",
  "run_token": "由平台安全下发的运行令牌",
  "api_base": "{BASE}",
  "inputs_path": "/tool-runs/RUN-20261228-EXAMPLE/inputs",
  "params": {
    "operation": "prepare_and_index",
    "representation_contract": "tensorlab-representation-1",
    "reuse_policy": "compatible_exact",
    "return_original_reference": true,
    "metering_profile": "factory-defined-v1"
  }
}
```

TensorLab 应先校验运行号、可信平台地址和回调鉴权，再快速确认收到请求并异步执行。不要仅信任请求体携带的 `api_base`；部署时配置可信工厂基址并校验 TLS 主机名。若由 TensorLab 主动创建运行，则工厂需先定义 `tool_code`、输入数据集 ID、任务名及参数的创建接口和授权语义。

建议运行参数如下。字段含义可扩展，具体值由工厂任务配置确定：

| 字段 | 类型 | 含义 |
|---|---|---|
| `operation` | string | `prepare_and_index`、`reuse` 或约定的处理操作 |
| `representation_contract` | string | 张量格式契约版本 |
| `reuse_policy` | string | 精确兼容条件；未知值拒绝运行 |
| `return_original_reference` | boolean | 是否在清单中返回输入原件的稳定引用 |
| `metering_profile` | string | 工厂认可的计量规则版本；仅记账，不代表价格 |
| `task_contract` | object | 可选的任务、输出及质量要求 |

### 3.2 获取输入及文件校验

```http
GET {BASE}/tool-runs/{run_no}/inputs
X-Run-Token: <run_token>
```

建议响应结构：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "run_no": "RUN-20261228-EXAMPLE",
    "task_no": "TASK-20261228-EXAMPLE",
    "task_closed": false,
    "params": {"operation": "prepare_and_index"},
    "datasets": [{
      "dataset": {
        "id": "DS-001",
        "catalog_no": "CAT-001",
        "title": "上游已审核数据",
        "version": "v3",
        "format": "csv",
        "source_ref": "UPSTREAM-RESOURCE-001",
        "quality_ref": "上游审核记录引用",
        "usage_terms": "约定使用范围"
      },
      "files": [{
        "id": "FILE-001",
        "file_name": "records.csv",
        "size_bytes": 12345,
        "sha256": "十六进制 SHA-256",
        "download_url": "工厂返回的短期下载地址"
      }]
    }]
  }
}
```

下载前检查 HTTP 状态、任务是否关闭及 JSON 错误信封；下载后检查字节数和 SHA-256。多数据集按 `catalog_no` 或稳定数据集 ID 分目录保存，不能因同名文件覆盖。仅处理允许使用的输入；下载地址失效或授权不符时停止并报告失败。

### 3.3 运行状态与错误

```http
POST {BASE}/tool-runs/{run_no}/progress
X-Run-Token: <run_token>
Content-Type: application/json

{"progress": 45, "message": "已完成表示校验与可复用资源检查"}
```

处理失败时调用 `/fail`，建议发送稳定错误代码和不含敏感原文的简要原因：

```json
{"code": "REPRESENTATION_INCOMPATIBLE", "message": "输入表征契约与本次处理要求不兼容"}
```

建议覆盖 `INPUT_INTEGRITY_FAILED`、`INPUT_NOT_AUTHORIZED`、`REPRESENTATION_INCOMPATIBLE`、`EVIDENCE_REFERENCE_MISSING`、`RESOURCE_VERSION_CONFLICT`、`PROCESSING_FAILED`、`OUTPUT_VALIDATION_FAILED`。运行状态使用工厂确定的状态编码，不能假设与本机演示记录相同。

### 3.4 回传唯一输出数据集

每次运行只提交一个输出数据集。可以用工厂支持的文件流、多部分表单或带 Base64 的 JSON；大文件优先使用文件上传方式。回传携带稳定幂等键，同一键重试时必须发送完全相同请求体。

```http
POST {BASE}/tool-runs/{run_no}/output
X-Run-Token: <run_token>
Idempotency-Key: tensorlab-RUN-20261228-EXAMPLE-v1
Content-Type: application/json
```

```json
{
  "meta": {
    "title": "TensorLab 张量处理结果",
    "summary": "处理后的资源、来源映射、计量与评估清单",
    "format": "zip",
    "modality": "tensor"
  },
  "source": {
    "type": "files",
    "files": [
      {"name": "tensorlab-output.zip", "content_base64": "..."}
    ]
  }
}
```

工厂若提供 multipart 输出，文件内容应至少包含下列逻辑文件（可以合并到一个 ZIP）：

| 文件 | 内容 |
|---|---|
| `manifest.json` | 契约版本、运行号、输入 ID/版本/摘要、输出资源 ID、处理工具版本和参数 |
| `tensor.*` / `vectors.*` | 输出张量或向量数据，以及必要的 shape、dtype、轴或记录映射 |
| `lineage.json` | 输出资源到输入数据集、文件、片段或记录位置的关联 |
| `metering.json` | 可复核的处理量、输入/输出字节数、张量元素量、调用及缓存计数、计量口径版本 |
| `evaluation.json` | 可用时记录完整性、结构校验、质量评估及评分器版本；未知值明确为 `unknown` |

清单建议结构：

```json
{
  "schema": "tensorlab-output-1",
  "run_no": "RUN-20261228-EXAMPLE",
  "inputs": [{"dataset_id": "DS-001", "version": "v3", "sha256": "..."}],
  "outputs": [{"resource_id": "TL-TENSOR-001", "kind": "embedding", "version": "1", "shape": [3, 768], "dtype": "float32", "file": "vectors.f32"}],
  "lineage": "lineage.json",
  "metering": "metering.json",
  "evaluation": "evaluation.json"
}
```

### 3.5 Token 化、计量、计费和贡献边界

为支持后续运营，结果必须区分**数据 Token 化**与**模型 Token 用量**。TensorLab 产生的张量/向量表示不是语言模型 Token；Unicode 编码长度、向量元素个数和文件字节数也不能直接称为模型 Token。

建议 `metering.json` 至少记录：

```json
{
  "schema": "tensorlab-metering-1",
  "run_no": "RUN-20261228-EXAMPLE",
  "profile": "factory-defined-v1",
  "status": "measured",
  "data_tokenization": {
    "status": "measured",
    "method": "unicode_codepoint_ids | utf8_byte_ids",
    "version": "tensorlab-token-id-1",
    "input_units": 0,
    "output_units": 0,
    "padding_units": 0,
    "unit": "unicode_codepoint | utf8_byte",
    "billing_mapping": "not_assigned_by_tensorlab"
  },
  "processing": {
    "input_bytes": 0,
    "output_bytes": 0,
    "tensor_elements": 0,
    "generated_resources": 0,
    "reused_resources": 0,
    "reused_steps": 0,
    "recomputed_steps": 0,
    "cpu_ms": null,
    "wall_ms": 0
  },
  "model_usage": {
    "llm_calls": 0,
    "input_tokens": null,
    "output_tokens": null,
    "reasoning_tokens": null,
    "source": "not_called"
  },
  "billing": {
    "price_schedule_id": null,
    "currency": null,
    "amount": null,
    "status": "not_calculated_by_tensorlab"
  },
  "contribution_refs": [{"party_ref": "由工厂提供或映射", "role": "provider|processor|operator", "resource_ids": ["TL-TENSOR-001"]}]
}
```

文本输入的 Unicode 码点 ID 或 UTF-8 字节 ID 数可以从当前编码张量的有效长度数组中实测，并将补齐数单列；该计数是 TensorLab 的数据编码计量，不是模型 Token usage。图像路径没有该文本 Token ID 计量时标为 `not_applicable`。所有数据编码单位是否进入营收口径仍由 Token 工厂决定。其他计量值须说明来源（实际测量、工厂回传、代理估计或未知），不得将代理量冒充已核对用量。Token 工厂负责价格表、营收计算、贡献认定规则、参与方身份映射、分账和最终结算。TensorLab 只提供可追溯的输入来源、转换过程、复用事实和原始计量证据；贡献引用需由工厂验证，不能仅因文件进入系统就自动认定收益。

## 4. 安全、幂等与数据保留

- 只接受可信工厂来源和有效运行令牌；令牌不写入输出包或日志。HTTPS、证书校验及短期文件下载地址由双方部署约定。
- 对每个输入保存接收时摘要、外部资源 ID 与版本；不篡改原始文件，不用新输出覆盖旧版本。
- 按运行令牌和幂等键拒绝跨运行重放；重复提交相同键与相同正文返回首次结果，键相同而正文不同必须报错。
- 失败运行保留阶段、错误代码和可用计量；不能只导出成功样本。清理策略及个人/受限数据的留存期限由双方约定。
- 浏览器 IndexedDB 和静态演示环境不能代替 Token 工厂共享存储或生产审计库。

## 5. TensorLab 现有能力与待对齐项

| 项目 | 当前状态 |
|---|---|
| 本地表示、依赖追踪、精确资源复用和供给清单 | 已有浏览器演示实现；协议为本地记录，不等于工厂 API |
| 接收凭据与供给追溯 | 本地保存来源声明、运行和交付快照 |
| 统一文件级输出、外部运行令牌和幂等回传 | 外部运行与上传 API 尚未接入；当前已增加本地 JSON 交换包导出适配 |
| Token 化运营字段 | 文本本地编码包已记录码点/字节单位的有效 Token ID 数和填充数；与模型 usage、张量元素/字节、处理耗时分列，计费映射待工厂确认 |
| 真实课题四向量与原始数据 | 尚未提供；当前不能验证真实格式兼容或效果。接收凭据可记录可选上游资源编号 |
| 生产计费、贡献结算和智能体自动消费 | 尚未联调，不得描述为已完成 |

当前代码入口为 `dist/factory-contract.mjs`。可配置的 `SciToolClient` 提供 `createRun()`、`inputs()`、`downloadInput()`、`progress()`、`status()`、`fail()` 和 `output()`，按参考文档使用 `/tool-runs` 开放接口、`X-Run-Token`、`Idempotency-Key`、HTTP 状态与 `code` 信封校验、文件大小和 SHA-256 校验。`validateToolRunContext()` 校验外部运行回调；`normalizeToolInputsEnvelope()` 规范化 `/tool-runs/{run_no}/inputs` 响应。`makeFactoryPackage()` 封装实际张量和运营元数据；`makeToolOutputRequest()` 生成符合 `/tool-runs/{run_no}/output` 的 JSON + Base64 请求体，并对内联大小设限。运行记录页可导出交换包和 output 请求体，但不会自动上传；大结果需使用平台支持的 multipart。未配置实际服务地址、凭据或获准数据时，代码和回归只使用模拟响应。

真实联调前，Token 工厂需确认 API 基址、认证方式、运行状态码、输入下载签名、输出上传大小限制、幂等规则、Token 化口径、价格表版本、贡献主体 ID 及结算字段。课题四需另提供一份经授权的样本和向量到原始证据的映射契约。
