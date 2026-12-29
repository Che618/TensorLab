# 东华与 Token 工厂集成服务部署及接口文档

> 版本：`tensorlab-integration-1`
> 日期：2026-12-29
> OpenAPI 文件：[tensorlab-integration-openapi.yaml](interfaces/tensorlab-integration-openapi.yaml)

## 1. 用途与部署边界

`integration_api.py` 是独立的服务端适配器，不是 GitHub Pages 浏览器代码，也不替换 `start.py`。它实现下面的服务端流程：

```text
Token 工厂 → POST /run → TensorLab 后台任务
                             ├─ GET 东华数据接口
                             ├─ 校验输入、转换/复用数值矩阵张量
                             └─ POST Token 工厂 /tool-runs/{run_no}/output

东华/授权消费者 → GET TensorLab 结果接口
```

默认监听 `127.0.0.1:8766`，仅接受本机连接。部署到其他单位平台时，应由经批准的 TLS 反向代理或受控网络入口暴露服务；不要直接将开发服务绑定公网。生产部署还需要网络白名单、密钥托管、共享存储、监控、备份和组织认可的授权机制。

Token 工厂仍是运行状态、输出数据集、运营和结算的主记录方。东华是输入数据接口提供方；TensorLab 接收引用后向东华取数。TensorLab 另外提供授权结果查询 API，供东华读取结果。结果仍回传 Token 工厂，不以 TensorLab 本地数据库代替平台记录。

## 2. 当前处理能力范围

适配器目前支持 `csv-matrix` 和 `json-matrix` 两种格式：输入必须是非空、矩形、数值有限的二维矩阵，输出为 little-endian float32 文件 `tensor.f32`，并报告 shape、dtype 和 SHA-256。支持精确来源内容缓存：相同输入摘要、来源版本和格式可复用已校验的张量文件，但仍会为每次平台运行单独生成产物包和追溯记录。

这是通用结构转换与资源复用，不执行海洋、天文或生命科学专业算法，也不判断矩阵的科学含义或质量。东华如果提供 NPY、HDF5、已有向量包或带元数据的复合格式，应在拿到真实格式后增加对应解析器和独立测试。不得将 CSV 数值矩阵转换描述为完整的科学数据专业处理。

## 3. 服务端配置

环境变量如下。真实密钥只放在部署环境的密钥管理器或受限环境变量中，不写入源码、仓库、命令历史和日志。

| 环境变量 | 必填 | 说明 |
|---|---:|---|
| `TOKEN_FACTORY_OPEN_BASE` | 是 | Token 工厂开放 API 基址，如 `https://factory.example/sci/api/v1/open` |
| `TOKEN_FACTORY_OPEN_KEY` | 否 | 平台允许使用合作方 API Key 时配置；按运行调用优先使用 `X-Run-Token` |
| `TENSORLAB_CALLBACK_SECRET` | 是 | 工厂调用 TensorLab `/run` 时的共享令牌，对应 `X-Tool-Callback-Token`，至少 24 字符 |
| `TENSORLAB_RESULT_KEY` | 是 | 东华读取 TensorLab 结果时使用，对应 `X-TensorLab-Result-Key`，至少 24 字符 |
| `DONGHUA_DATA_URL_TEMPLATE` | 是 | 东华数据 URL 模板，必须含 `{dataset_id}` 和 `{version}`，如 `https://donghua.example/api/datasets/{dataset_id}/versions/{version}/download` |
| `DONGHUA_API_KEY` | 否 | 东华接口凭据 |
| `DONGHUA_AUTH_HEADER` | 否 | 东华鉴权头名称，默认 `Authorization` |
| `DONGHUA_AUTH_SCHEME` | 否 | 东华鉴权前缀，默认 `Bearer`；若东华直接要求原始 key，设为空字符串 |
| `DONGHUA_ALLOWED_ORIGINS` | 否 | 逗号分隔的东华下载文件域名白名单；只有跨域下载 URL 才需要配置 |
| `TENSORLAB_INTEGRATION_BIND` | 否 | 监听 IP，默认 `127.0.0.1` |
| `TENSORLAB_INTEGRATION_PORT` | 否 | 监听端口，默认 `8766` |
| `TENSORLAB_CALLBACK_PATH` | 否 | 平台回调路径，默认 `/run` |
| `TENSORLAB_INTEGRATION_DATA_DIR` | 否 | 运行与结果目录，默认 `records/integration`，必须在受保护存储中 |
| `TENSORLAB_MAX_INPUT_BYTES` | 否 | 最大输入字节数，默认 90 MiB |
| `TENSORLAB_HTTP_TIMEOUT` | 否 | 外部请求超时秒数，默认 60 |
| `TENSORLAB_INTEGRATION_WORKERS` | 否 | 后台任务线程数，默认 2 |
| `TENSORLAB_MAX_ACTIVE_RUNS` | 否 | 单实例允许活动任务数，默认 8 |

建议先在 PowerShell 当前进程设置环境变量，再运行。以下只展示变量名和非真实占位值：

```powershell
$env:TOKEN_FACTORY_OPEN_BASE = 'https://替换为工厂域名/sci/api/v1/open'
$env:TENSORLAB_CALLBACK_SECRET = '替换为安全随机值，至少24字符'
$env:TENSORLAB_RESULT_KEY = '替换为另一个安全随机值，至少24字符'
$env:DONGHUA_DATA_URL_TEMPLATE = 'https://替换为东华域名/api/datasets/{dataset_id}/versions/{version}/download'
$env:DONGHUA_API_KEY = '替换为东华发放的凭据'
$env:TENSORLAB_INTEGRATION_BIND = '127.0.0.1'
python -B integration_api.py
```

反向代理上线前，应确认平台可访问外部工具 `/run` 回调；TensorLab 服务端可访问东华数据 API 和 Token 工厂开放 API；东华授权服务端可访问只读结果接口。所有生产链路使用 TLS。

## 4. 对外接口 A：Token 工厂启动 TensorLab 任务

### 请求

```http
POST /run
Content-Type: application/json
X-Tool-Callback-Token: <TENSORLAB_CALLBACK_SECRET>
```

```json
{
  "run_no": "RUN-20261229-001",
  "task_no": "TASK-20261229-001",
  "run_token": "Token 工厂为本次运行签发的令牌",
  "api_base": "https://factory.example/sci/api/v1/open",
  "inputs_path": "/tool-runs/RUN-20261229-001/inputs",
  "params": {
    "source_system": "donghua",
    "dataset_id": "DH-DATA-001",
    "dataset_version": "v3",
    "source_ref": "donghua:DH-DATA-001",
    "sha256": "可选的 64 位输入 SHA-256",
    "data_format": "csv-matrix",
    "operation": "prepare_tensor_and_index",
    "representation_contract": "tensorlab-representation-1",
    "metering_profile": "factory-defined-v1"
  }
}
```

推荐在 `params` 里直接传入 `dataset_id`、`dataset_version`、`data_format`。如果工厂只传标准运行参数而未包含东华引用，适配器会使用 `inputs_path` 调用 Token 工厂 `/tool-runs/{run_no}/inputs`，要求恰好一个输入数据集，并从其 `source_ref`/`donghua_dataset_id`、版本和文件摘要解析东华引用。多个输入数据集、缺失东华资源引用或缺失版本会拒绝运行。`operation`、`representation_contract` 和计量版本用于双方协商，后续可扩展。TensorLab 校验 `api_base` 与本地 `TOKEN_FACTORY_OPEN_BASE` 一致，避免从未受信回调连接任意服务器。

### 受理响应

```json
{
  "ok": true,
  "data": {
    "accepted": true,
    "replayed": false,
    "run_no": "RUN-20261229-001",
    "status": "queued"
  }
}
```

相同 `run_no` 和相同幂等键重放返回既有状态；同一运行号换幂等键返回 HTTP 409。受理响应不表示处理成功。处理完成后 TensorLab 通过平台标准接口报告进度、成功输出或失败。

## 5. TensorLab 内部调用东华数据接口

当前适配器按以下规则生成东华 URL：

```text
DONGHUA_DATA_URL_TEMPLATE.format(dataset_id=<URL 编码后的 ID>, version=<URL 编码后的版本>)
```

支持以下两种响应形态：

**直接文件响应**：HTTP 2xx，响应正文是 CSV 或 JSON 矩阵文件。

**JSON 数据响应**：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "download_url": "短期授权下载地址",
    "size_bytes": 32,
    "sha256": "64 位摘要"
  }
}
```

也可由东华 JSON 响应直接提供 `content_base64`。若使用短期下载地址，TensorLab 不会向未配置白名单的域名转发东华 API Key，不跟随跨域重定向；下载后会检查大小和 SHA-256。东华若使用不同字段名、鉴权签名或错误信封，应在正式联调时修改适配映射，不要在回调正文中放长期密钥。

## 6. TensorLab 回传 Token 工厂

处理成功后，TensorLab 使用回调中的 `api_base` 和 `run_token` 调用：

```text
POST /tool-runs/{run_no}/progress
POST /tool-runs/{run_no}/output
```

失败时调用：

```text
POST /tool-runs/{run_no}/fail
```

输出采用参考工具接入协议的 multipart 方式，包含一个 `meta` JSON 字段和一个 ZIP 文件 `tensorlab-output.zip`。ZIP 内包括：

```text
manifest.json    # 输入、输出、shape/dtype、版本、校验与缓存命中
tensor.f32       # little-endian float32 张量值
lineage.json     # 东华来源、版本、输入和输出 SHA-256
metering.json    # 输入/输出字节数、张量元素、耗时、复用和计费状态
evaluation.json  # 结构检查通过；科学/任务质量标为未评估
```

回传使用 `Idempotency-Key: tensorlab-{run_no}`。超过每文件 90 MiB 或接口请求限制时，任务失败并记录错误；需要更大结果时双方再扩展 multipart/对象存储上传方式。输出的 `output_dataset_id` 以 Token 工厂成功回执为准。

## 7. 对外接口 B：东华查询或下载结果

### 查询结果

```http
GET /api/v1/tensorlab/runs/{run_no}/result
X-TensorLab-Result-Key: <TENSORLAB_RESULT_KEY>
```

成功响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "output_dataset_id": "Token 工厂分配的输出数据集 ID",
    "output_resource_id": "TL-RUN-20261229-001",
    "manifest": {"schema": "tensorlab-output-1", "output": {"shape": [2, 2], "dtype": "float32-le"}},
    "lineage": {"dataset_id": "DH-DATA-001", "dataset_version": "v3", "source_sha256": "..."},
    "metering": {"model_usage": {"status": "not_called"}, "billing": {"status": "pending_token_factory"}},
    "evaluation": {"status": "structural_checks_passed", "scientific_quality": "not_evaluated"},
    "files": [
      {"file_name": "tensorlab-output.zip", "size_bytes": 1024, "sha256": "...", "download_path": "/api/v1/tensorlab/runs/RUN-20261229-001/files/tensorlab-output.zip"},
      {"file_name": "tensor.f32", "size_bytes": 16, "sha256": "...", "download_path": "/api/v1/tensorlab/runs/RUN-20261229-001/files/tensor.f32"}
    ]
  }
}
```

### 下载结果文件

```http
GET /api/v1/tensorlab/runs/{run_no}/files/{file_name}
X-TensorLab-Result-Key: <TENSORLAB_RESULT_KEY>
```

响应为文件流，带 `Content-Disposition: attachment`、`Content-Length` 和 `X-Content-SHA256`。结果未完成时返回 HTTP 409；运行或文件不存在返回 404。结果 API Key 与 Token 工厂 `run_token`、回调共享密钥相互独立。

## 8. 计量、复用与质量口径

- 当前数字矩阵转换没有运行语言模型，`model_usage.llm_calls` 为 0，模型 input/output/reasoning tokens 为 `null`。
- CSV/JSON 数值矩阵格式不执行文本 Token ID 编码，`data_tokenization.status` 为 `not_applicable`；不把张量元素个数叫作语言模型 Token。
- `input_bytes`、`output_bytes`、元素数、服务端流程耗时和缓存命中作为独立字段记录。
- 缓存键由输入 SHA-256、来源版本、数据格式和适配器版本共同构成。命中时仍逐次建立 run、lineage、计量和平台输出。
- 当前 evaluation 只表示矩阵结构及数值检查通过，不代表单位、科学含义、任务准确率或专业质量已经验证。
- 价格表、收入、主体身份映射和贡献结算由 Token 工厂完成；TensorLab 的贡献引用未核验，不能自行计费。

## 9. 失败码

| 错误码 | 含义 | 建议处理 |
|---|---|---|
| `CALLBACK_AUTH_REQUIRED` | 平台回调令牌缺失或错误 | 检查工厂工具配置和环境密钥 |
| `FACTORY_BASE_MISMATCH` | 回调平台地址与服务配置不一致 | 对齐测试/生产环境基址 |
| `INVALID_DATASET_REF` | 缺少东华数据集 ID 或版本 | 修正运行参数 |
| `DONGHUA_HTTP_ERROR` / `DONGHUA_UNAVAILABLE` | 东华请求失败或不可达 | 核验网络、鉴权和服务状态 |
| `INPUT_HASH_MISMATCH` | 输入文件 SHA-256 不一致 | 隔离该输入，不继续计算 |
| `INPUT_SHAPE_INVALID` | 输入不是矩形非空矩阵 | 由数据提供方检查文件格式 |
| `INPUT_VALUE_INVALID` | 包含非法、非数值或非有限值 | 拒绝运行，不自动修补科学数据 |
| `UNSUPPORTED_DATA_FORMAT` | 当前适配器不支持该格式 | 双方确认格式后增加解析器 |
| `FACTORY_REJECTED` / `FACTORY_UNAVAILABLE` | 工厂不接收输出或暂时不可达 | 检查平台错误信封后按幂等规则重试 |
| `OUTPUT_TOO_LARGE` | 输出超过参考上传上限 | 协商对象存储或分块上传接口 |
| `PROCESSING_FAILED` | 未公开异常类别的处理失败 | 查看受控服务诊断，不在接口响应写敏感内容 |

## 10. 联调步骤

1. Token 工厂确认 `/run` 回调、运行令牌、`api_base`、进度/失败/输出接口、输出状态和错误信封。
2. 东华确认数据元数据和文件响应模式、URL 模板、鉴权头、版本语义、摘要和文件大小字段。
3. 使用一份非敏感测试矩阵完成 HTTP 模拟及跨方网络联调，核对输入摘要、float32 shape、输出摘要和平台数据集 ID。
4. 让东华使用结果 API Key 查询运行结果并下载 ZIP，确认运行号、来源版本和输出摘要一致。
5. 用重复来源版本测试精确复用；用变更版本/摘要测试不复用；测试错误摘要、超大输入、API 超时和输出重试。
6. 通过受控小样本后，再接正式共享存储、权限、监控和运营计量。

## 11. 当前未覆盖项

- 东华正式 API 地址、字段、鉴权方式和实际样本尚未提供；模板要按其接口替换。
- 目前只处理 CSV/JSON 矩形数值矩阵，尚未适配 NPY、HDF5、稀疏向量或领域专用格式。
- 当前服务是单机适配器，不具备多实例共享队列、分布式锁和生产审计。
- 工厂/东华线上联调未执行。回归使用本地模拟 HTTP 服务，不证明外部网络可达或对方协议已确认。
- 当前接口提供声明性来源和结构评估；科学质量、下游任务质量与计费正确性需要外部验证。
