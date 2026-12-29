# TensorLab 工具接入（有界面）

> 面向 Token 工厂工作台集成者。TensorLab 以可视化工具页承载张量处理配置、运行状态、资源追溯、计量摘要和结果下载；实际任务仍由受控后端执行。
>
> **业务流：Token 工厂 → TensorLab 张量处理与优化 → Token 工厂。** 工厂负责统一运营、价格和最终结算；TensorLab 回传张量产物、来源与版本映射、复用事实、计量证据和评估结果。
>
> 本文是对照《工具接入-有界面.md》整理的**集成协议草案**。当前 TensorLab 主站不是按该平台桥接协议构建的 iframe 工具，双方也尚未完成联调。项目代码已提供 `sci-tool-bridge-v1` 消息封装/校验工具和工厂交换包导出；下列桥接消息仍需 Token 工厂宿主实现或确认后才能用于生产。

## 1. 页面接入方式

| 方式 | 内容 | 建议 |
|---|---|---|
| 外链 iframe | 工厂在工具详情页嵌入 TensorLab 授权的工具运行页 | 适合 TensorLab 继续独立部署，但需工厂提供运行桥接能力 |
| 静态页面包 | 将专用前端构建为静态 zip，由工厂托管 | 仅适用于不含生产密钥、能通过宿主桥接访问处理服务的前端 |

建议使用专用嵌入入口，不直接把当前完整站点作为 iframe 页面：主站含多个工作区和本地浏览器持久化，不能仅凭嵌入就自动获得工厂运行凭据、共享存储或生产数据访问权。界面负责选择资源、设置参数、显示计量与结果，不自行保存服务端密钥，也不直接猜测或拼接 Token 工厂 API 地址。

建议页面区域：

1. 输入资源与来源版本；
2. 处理操作、表示契约、复用策略和输出要求；
3. 运行状态及进度；
4. 输出资源、张量形状/类型和原始证据追溯；
5. Token 化及处理计量摘要；
6. 评估状态和错误信息。

页面措辞应区分“数据 Token 化单位”“模型 Token usage”“张量元素/字节数”。费用只在工厂返回经认可的价格表和核算状态后展示；否则显示“待 Token 工厂计费”。

## 2. 页面布局与安全

- 兼容窄 iframe：优先一屏显示主要参数和运行按钮，资源列表与长清单在页面内折叠或滚动。
- 通过文本节点或 HTML 转义显示数据集名、文件名、任务说明、错误信息及查询结果，避免将上游数据解释为 HTML。
- 不在 URL、页面脚本、IndexedDB、导出截图或错误日志中暴露 API Key、`run_token` 或下载签名。
- 页面不直接访问跨域文件下载接口；由宿主完成授权并把安全、最少必要的运行信息交给处理端。
- `postMessage` 必须校验消息来源和来源窗口。生产环境使用宿主的准确 origin，不能长期使用 `'*'`。
- iframe 的 sandbox、CSP、允许的静态文件类型、最大上传和输出体积由工厂部署策略确定。

## 3. 页面与平台的运行配合

```text
Token 工厂工作台装载 TensorLab 页面
  → init：下发工具信息、可选输入资源和当前运行摘要
  → 用户选择资源及张量处理参数
  → submit：请求工厂创建运行
  → action-result：告知提交是否受理
  → run-update：更新排队、处理、成功或失败状态
  → 成功时展示输出资源与计量/评估摘要
  → 工厂宿主提供正式产物下载、授权与结算入口
```

页面只显示平台回传或后端确认的信息。`submit` 成功只表示运行已创建；不能在处理完成前显示成功、节省 Token 或结算金额。

## 4. 通信协议 `sci-tool-bridge-v1`

消息统一采用：

```json
{"source": "sci-tool-bridge-v1", "type": "消息类型", "payload": {}}
```

页面向宿主发送：

| type | payload | 用途 |
|---|---|---|
| `ready` | `{}` | 页面就绪，请求初始化 |
| `submit` | 资源 ID、参数和可选任务名 | 创建一次处理运行 |
| `cancel` | `{"run_no":"..."}` | 请求取消可取消的运行 |
| `refresh` | `{"run_no":"..."}` 或 `{}` | 请求更新运行状态 |

宿主向页面发送：

| type | 用途 |
|---|---|
| `init` | 工具能力、输入资源摘要、配置限制和当前运行 |
| `run-update` | 运行进度、状态、错误及输出摘要 |
| `action-result` | 对提交、取消或刷新动作作明确成功/失败确认 |

### 4.1 `init` 示例

```json
{
  "source": "sci-tool-bridge-v1",
  "type": "init",
  "payload": {
    "tool": {"code": "TENSORLAB-TRANSFORM", "name": "TensorLab 张量处理与优化"},
    "contract_version": "tensorlab-bridge-1",
    "capabilities": ["prepare", "index", "reuse", "lineage", "metering-evidence"],
    "input_datasets": [{
      "dataset_id": "DS-001",
      "catalog_no": "CAT-001",
      "title": "已审核数据",
      "version": "v3",
      "format": "csv",
      "source_ref": "UPSTREAM-RESOURCE-001",
      "representation": {"model_id": "encoder-a", "model_version": "v2", "dimension": 768, "dtype": "float32"}
    }],
    "limits": {"input_dataset_max": 20, "params_bytes_max": 65536},
    "current_run": null
  }
}
```

如资源具有向量，`representation` 字段应完整说明模型/表征版本、维度、数值类型、归一化、距离度量及原始证据映射能力。只有维数而没有表征版本，页面应提示契约信息不足，不得声称可比较或复用。

### 4.2 `submit` 示例

```json
{
  "source": "sci-tool-bridge-v1",
  "type": "submit",
  "payload": {
    "input_dataset_ids": ["DS-001"],
    "job_name": "课题五张量处理",
    "params": {
      "operation": "prepare_and_index",
      "representation_contract": "tensorlab-representation-1",
      "reuse_policy": "compatible_exact",
      "return_original_reference": true,
      "metering_profile": "factory-defined-v1"
    }
  }
}
```

建议校验：输入资源为 1–20 个已授权稳定 ID；`params` 必须为 JSON object 且序列化后不超过双方约定的字节上限；操作和契约版本必须受支持；`job_name` 设长度上限；禁止客户端传入价格、分账比例、可信来源身份或结算结果作为权威值。校验失败通过 `action-result(ok=false)` 返回，不启动运行。

### 4.3 `run-update` 示例

```json
{
  "source": "sci-tool-bridge-v1",
  "type": "run-update",
  "payload": {
    "run": {
      "run_no": "RUN-20261228-EXAMPLE",
      "status": "running",
      "progress": 55,
      "progress_message": "正在构建表示索引",
      "error": null,
      "output": null
    }
  }
}
```

建议状态值为 `queued`、`running`、`succeeded`、`failed`、`cancelled`，最终映射到 Token 工厂的原生状态码。进度 100 不代表运行终结；只有终态事件决定成功或失败。

成功输出摘要示例：

```json
{
  "resource_id": "TL-TENSOR-001",
  "dataset_id": "OUTPUT-001",
  "manifest_ref": "工厂可访问的清单引用",
  "representation": {"kind": "embedding", "shape": [3, 768], "dtype": "float32", "version": "v1"},
  "lineage_status": "complete",
  "reuse": {"reused_steps": 4, "recomputed_steps": 2},
  "metering": {
    "data_tokenization_units": null,
    "unit": "待双方约定",
    "model_input_tokens": null,
    "model_output_tokens": null,
    "processing_bytes": 12345,
    "billing_status": "pending_factory"
  },
  "evaluation": {"status": "structural_checks_passed", "quality_score": null}
}
```

字段为 null 表示未提供或未测量，不得在 UI 中显示为 0。`structural_checks_passed` 只表示结构检查通过，不表示科学质量或任务准确率已验证。`billing_status` 由工厂确认后才可升级为已计费。

### 4.4 `action-result` 示例

```json
{
  "source": "sci-tool-bridge-v1",
  "type": "action-result",
  "payload": {
    "action": "submit",
    "ok": true,
    "message": "运行已创建",
    "run_no": "RUN-20261228-EXAMPLE"
  }
}
```

失败时 `ok=false` 并返回稳定 `error_code` 和可读 `message`，例如 `AUTH_REQUIRED`、`INPUT_NOT_FOUND`、`INPUT_NOT_AUTHORIZED`、`PARAM_INVALID`、`CONTRACT_UNSUPPORTED`、`RUN_NOT_CANCELLABLE`。消息内容不得带密钥或完整受限原文。

## 5. Token 化与运营信息展示

页面建议分开展示：

| 显示项 | 数据来源 | UI 规则 |
|---|---|---|
| 张量形状、元素数、dtype、表示版本 | TensorLab 输出 manifest | 说明这是张量资源信息 |
| 输入/输出数据 Token 化量 | 文本编码张量的有效 Token ID 数、单位、编码版本和填充数；工厂确认其运营映射 | 与模型 Token 分开展示；计费映射未确认时不得显示金额 |
| 模型输入/输出/推理 Token | 网关 usage 或工厂核验记录 | 缺失显示未知；离线代理单独标识 |
| 资源复用与重算量 | TensorLab 执行轨迹 | 作为处理事实，不能直接等价为收入贡献 |
| 费用、营收或贡献值 | Token 工厂计费/归因服务 | 只读展示，注明价格表/规则版本及核算状态 |

TensorLab 可提供支持营收与贡献计算的证据字段，但不从“输出向量数量”自行推导价格或分配比例。分账需要工厂明确主体 ID、资源提供方、处理方、使用方、重复消费规则、版本归属、退款/失败处理和审计凭证。

## 6. 浏览器页面参考实现

代码工具位于 `dist/factory-contract.mjs`，桥接协议使用平台既有的 `sci-tool-bridge-v1`，并提供 `validateToolUiSubmit()`、`bridgeMessage()`、`isFactoryBridgeMessage()`、`SciToolClient` 和符合 `/tool-runs/{run_no}/output` 的输出构造。下例仅演示桥接结构，主站目前尚未改造成 iframe 工具页，静态页面不会直接调用工具工厂 API。生产端须把 `TRUSTED_ORIGIN` 配为 Token 工厂宿主的精确 origin，并让宿主也校验 iframe 的 `event.origin` 与 `event.source`。不能使用通配 origin 作为生产鉴权。

```html
<script>
const BRIDGE = 'sci-tool-bridge-v1';
const TRUSTED_ORIGIN = 'https://token-factory.example'; // 部署前替换为双方确认的真实 origin
let run = null, waiting = false;
function send(type, payload = {}) {
  parent.postMessage({ source: BRIDGE, type, payload }, TRUSTED_ORIGIN);
}
window.addEventListener('message', (event) => {
  if (event.origin !== TRUSTED_ORIGIN || event.source !== parent) return;
  const message = event.data;
  if (!message || message.source !== BRIDGE) return;
  if (message.type === 'init') {
    run = message.payload?.current_run ?? null;
    render(message.payload);
  } else if (message.type === 'run-update') {
    run = message.payload?.run ?? null;
    renderRun(run);
  } else if (message.type === 'action-result') {
    waiting = false;
    showMessage(message.payload?.message || '');
    if (!message.payload?.ok) enableSubmit();
  }
});
function submit(inputIds, params) {
  if (waiting || run?.status === 'queued' || run?.status === 'running') return;
  waiting = true;
  disableSubmit();
  send('submit', { input_dataset_ids: inputIds, params });
}
send('ready');
</script>
```

接入方需要实现 `render`、`renderRun`、按钮状态和错误显示。页面收到重复 `init` 时应幂等更新状态；收到失败回执时解除等待；最终结论以终态 `run-update` 为准。

## 7. 联调验收清单

1. 宿主提供确认过的 iframe URL/静态包方式、精确 origin、CSP 与 bridge 版本。
2. 资源选择只展示当前用户有权访问的输入数据；非法输入在启动前明确拒绝。
3. `ready → init → submit → action-result → run-update` 生命周期完整，刷新后可恢复运行状态。
4. 输出包含稳定的资源 ID、版本、输入摘要、来源映射、张量格式、复用记录、计量和评估清单。
5. 计量缺失明确显示未知；失败、缓存命中、代理计量和真实 usage 可区分。
6. 取消、超时、重复提交、网络重试和相同幂等键重放均有约定行为。
7. Token 工厂能接收输出包并关联运行、调用、数据集及贡献主体；计费和分配结果由工厂回传或其页面展示。
8. 用合成或脱敏样本完成协议模拟后，取得真实授权样本再做真实联调；两种验收结果分别记录。
