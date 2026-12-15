// Presentation fixtures for Pages. The local application uses its HTTP adapter.
const storageKey = 'tensorlab-pages-supply-v1'
const clone = value => structuredClone(value)
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))
const id = () => crypto.randomUUID().replaceAll('-', '')
const initialState = () => ({
  runs: {}, tasks: {}, artifacts: [], blocked: [], records: [], sequence: 0,
  policies: [{version: 'v1', reuse: true, estimator: 'demo-fixture-v1', status: 'active'}],
  gateway: true, stopExample: true
})
let state = initialState()
try {
  const stored = JSON.parse(localStorage.getItem(storageKey))
  if (stored?.policies?.some(policy => policy.status === 'active') && stored.runs && stored.tasks && stored.artifacts && stored.blocked && stored.records) state = stored
} catch {}
const policy = () => state.policies.find(item => item.status === 'active')
let persistent = true
function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); persistent = true }
  catch { persistent = false }
}
function log(tid, kind, detail) {
  state.records.unshift({seq: ++state.sequence, tid, kind, detail: JSON.stringify(detail)})
  state.records = state.records.slice(0, 100)
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
  return value
}
async function digest(value) {
  const bytes = new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(canonical(value)))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('')
}
const eligible = spec => !spec.keys.some(key => state.blocked.includes(key))
async function lookup(key) {
  for (const artifact of [...state.artifacts].reverse()) {
    if (artifact.key === key && artifact.quality === 'pass' && await digest(artifact.tid + artifact.body) === artifact.id) return artifact
  }
}

const stages = [
  ['登记资源', '保存加工清单、依赖和内容摘要'],
  ['检查复用', '关联节点有效，且答案已审核通过'],
  ['生成预算', 'Baseline / ETT-Z / ETT-O'],
  ['执行供给', '复用历史答案或读取演示回包'],
  ['审核答案', '审核通过后才允许后续复用'],
  ['反馈闭环', '隔离关联结果，或评估并发布策略']
]
let traces = [], selected = 0, panelTab = 'flow', replaying = false, uiBusy = false
let latestRun = Object.values(state.runs).at(-1)
let replayTimer
function trace(stage, title, detail, status = 'done') {
  traces.push({stage, title, detail: clone(detail), status, time: Date.now()})
  traces = traces.slice(-40)
  selected = traces.length - 1
  renderPanel()
}
function fail(stage, message) {
  trace(stage, message, {error: message}, 'error')
  throw Error(message)
}

async function handle(path, data) {
  const active = policy()
  if (path === 'status') return {
    version: active.version, reuse: active.reuse, estimator: active.estimator,
    gateway: state.gateway, records: clone(state.records.slice(0, 25))
  }
  if (path === 'register') {
    const run = data.run
    latestRun = clone(run)
    if (state.runs[run.id]) return {saved: true}
    state.runs[run.id] = clone(run)
    for (const node of run.steps) {
      if (!node.hit) state.blocked = state.blocked.filter(key => key !== node.key)
    }
    log(run.id, 'reuse', {hits: run.hits, nodes: run.steps.length, ms: run.ms})
    trace(0, '已登记工作台的实际加工结果', {
      runId: run.id, name: run.name, hits: run.hits,
      nodes: run.steps.map(node => ({name: node.name, key: node.key, checksum: node.checksum, inputs: node.inputs, hit: node.hit}))
    })
    return {saved: true}
  }
  if (path === 'feedback') {
    state.blocked = [...new Set([...state.blocked, ...data.keys])]
    for (const task of Object.values(state.tasks)) {
      if (['done', 'planned'].includes(task.state) && task.spec.keys.some(key => data.keys.includes(key))) {
        task.state = 'invalid'
        for (const artifact of state.artifacts.filter(item => item.tid === task.id)) artifact.quality = 'blocked'
      }
    }
    log(data.runId, 'feedback', data)
    trace(5, data.keys.length ? '关联任务与历史答案已失效' : '已登记可用反馈', {runId: data.runId, keys: data.keys, note: data.note})
    return {saved: true}
  }
  if (path === 'tasks') {
    const run = state.runs[data.runId]
    if (!run) return fail(0, '请在工作台重新执行一次任务')
    if (!data.text?.trim() || !data.model?.trim() || !['Baseline', 'ETT-Z', 'ETT-O'].includes(data.mode)) return fail(1, '请填写模型版本和问题')
    const spec = {
      model: data.model.trim(), text: data.text.trim(), mode: data.mode, policy: active.version,
      keys: run.steps.map(node => node.key), checksums: run.steps.map(node => node.checksum),
      source: run.src, prompt: 'v1', scope: 'pages-demo', schema: 'text-v1',
      gateway: await digest(state.gateway ? 'demo-fixture-gateway-v1' : ''),
      example: await digest(state.stopExample ? 'demo-stop-example-v1' : '')
    }
    if (!eligible(spec)) return fail(1, '关联资源已隔离')
    const key = await digest(spec)
    const hit = active.reuse ? await lookup(key) : undefined
    const taskId = id()
    state.tasks[taskId] = {id: taskId, key, spec, state: 'planned'}
    const plan = {task_id: taskId, runId: run.id, policy: active.version, hit: Boolean(hit), mode: spec.mode, model: spec.model, nodes: spec.keys.length}
    log(taskId, 'decision', plan)
    trace(1, hit ? '命中已审核的历史答案' : '已完成供给规划，等待执行', {
      ...plan, identity: key, source: spec.source, checksums: spec.checksums,
      reason: hit ? '任务身份一致、依赖有效、质量为 pass、答案摘要校验通过' : active.reuse ? '尚无通过审核且摘要有效的同身份答案' : '当前策略已关闭复用'
    })
    return plan
  }
  const task = state.tasks[data.task_id]
  if (!task) return fail(1, '未知任务')
  if (path === 'answer') {
    const artifact = state.artifacts.find(item => item.tid === task.id)
    if (!artifact) throw Error('无生成产物')
    return {task_id: task.id, body: artifact.body, quality: artifact.quality}
  }
  if (path === 'review') {
    const artifact = state.artifacts.find(item => item.tid === task.id && item.quality === 'review')
    if (!artifact) return fail(4, '没有待审核结果')
    artifact.quality = data.approved === true ? 'pass' : 'blocked'
    log(task.id, 'quality', artifact.quality)
    trace(4, artifact.quality === 'pass' ? '审核通过，答案可被后续任务复用' : '答案已拒绝复用', {task_id: task.id, quality: artifact.quality})
    return {status: artifact.quality}
  }
  if (path !== 'execute' || task.state !== 'planned') return fail(3, '请重新规划')
  if (task.spec.policy !== active.version || !eligible(task.spec)) return fail(3, '策略或依赖变化，请重新规划')
  const hit = active.reuse ? await lookup(task.key) : undefined
  if (!hit && data.allow_call !== true) return fail(3, '原结果失效，请重新规划')
  task.state = 'running'
  try {
    let body
    if (hit) {
      body = hit.body
      trace(2, '读取已审核答案，跳过本次生成预算', {source_task: hit.tid, predicted: null})
    } else {
      const mode = task.spec.mode
      if (mode !== 'Baseline' && active.estimator === 'unconfigured') throw Error('ETT 估计器待接入')
      if (mode === 'ETT-O' && !state.stopExample) throw Error('停止并作答示例待配置')
      const budget = mode === 'Baseline' ? null : 96
      log(task.id, 'budget', {mode, predicted: budget, estimator: active.estimator, simulated: true})
      trace(2, mode === 'Baseline' ? 'Baseline 直接执行，不调用估计器' : '演示估计器给出软提示预算', {
        mode, predicted: budget, max_tokens: 2048, simulated: true,
        prompt: mode === 'Baseline' ? null : `请尽量在 ${budget} 个输出 Token 内完整作答。`,
        stop_example: mode === 'ETT-O' ? '已附加演示停止并作答示例' : null,
        note: '96 为固定演示预算，2048 沿用网关请求上限。预算以软提示传入。'
      })
      if (!state.gateway) throw Error('灵眸网关待接入')
      const usage = {completion_tokens: 72}
      log(task.id, 'execution', {request_id: 'demo-' + task.id.slice(0, 8), usage, deviation: budget === null ? null : 72 - budget, simulated: true})
      body = '【固定演示回包】\n张量加工结果已关联到本次任务，系统已完成依赖与版本核对。新答案进入待审核状态，审核通过后，同一问题、模型版本、策略和依赖可复用该答案。\n\n此文本与 72 个输出 Token 均为演示数据。'
      state.artifacts.push({id: await digest(task.id + body), key: task.key, tid: task.id, quality: 'review', body})
    }
    task.state = 'done'
    log(task.id, 'result', {hit: Boolean(hit), origin: hit ? hit.tid : task.id, simulated: true})
    trace(3, hit ? '已复用历史答案，本次生成调用为 0' : '演示回包已登记，等待审核', {
      task_id: task.id, hit: Boolean(hit), origin: hit ? hit.tid : task.id,
      quality: hit ? 'pass' : 'review', body, simulated: true
    })
    return {body, hit: Boolean(hit), task_id: task.id}
  } catch (error) {
    task.state = 'failed'
    log(task.id, 'failure', error.message)
    trace(3, '执行中止', {error: error.message}, 'error')
    throw error
  }
}

// Serialize the presentation API so duplicate clicks observe committed state.
let pending = Promise.resolve()
export function request(path, data = {}) {
  const operation = pending.then(() => handle(path, clone(data)))
  pending = operation.catch(() => {}).finally(() => { persist(); renderPanel() })
  return operation
}

const dialog = document.createElement('dialog')
dialog.id = 'demoPanel'
dialog.setAttribute('aria-labelledby', 'demoTitle')
document.body.append(dialog)
const button = (action, label, style = '') => `<button type="button" data-demo="${action}" class="${style}" ${uiBusy ? 'disabled' : ''}>${label}</button>`
let panelMessage = ''
function renderPanel() {
  if (!dialog.open) return
  const active = policy()
  dialog.innerHTML = `<header class="demoHead"><div><span class="demoEyebrow">TensorLab V4 / Pages</span><h2 id="demoTitle">后端流程演示</h2><p>由工作台的实际任务驱动，供给回包与用量使用固定演示数据。</p></div>${button('close', '关闭', 'demoClose')}</header>
    <nav class="demoTabs" aria-label="后端演示视图">${[['flow','任务供给'],['budget','预算标注'],['policy','策略管理']].map(([key, label]) => button('tab-' + key, label, panelTab === key ? 'active' : '')).join('')}</nav>
    <div class="demoBody">${panelTab === 'flow' ? flowView() : panelTab === 'budget' ? budgetView() : policyView()}
    <p class="demoMessage" role="status">${escape(panelMessage)}</p></div>
    <footer class="demoFooter"><span>${escape(active.version)} · 复用${active.reuse ? '开启' : '关闭'} · ${persistent ? '演示记录保存在当前浏览器' : '存储空间不足，记录暂存于内存'}</span><a href="https://github.com/Che618/TensorLab" target="_blank" rel="noreferrer">项目代码 ↗</a></footer>`
}
function flowView() {
  const entry = traces[selected]
  const stageIndex = entry?.stage ?? 0
  return `<div class="demoIntro"><div><h3>从加工产物到答案复用</h3><p>${latestRun ? escape(latestRun.name) + ' · ' + latestRun.hits + '/' + latestRun.steps.length + ' 个加工节点复用' : '等待工作台完成首次加工'}</p></div><div class="demoActions">${button('walk', '演示生成 → 审核 → 再次复用', 'demoPrimary')}${button(replaying ? 'pause' : 'replay', replaying ? '暂停回放' : '回放流程')}</div></div>
    <div class="demoFlow">${stages.map(([name, detail], index) => `<button data-demo="stage-${index}" class="demoNode ${index === stageIndex ? 'selected' : ''} ${traces.some(item => item.stage === index) ? 'visited' : ''}"><span class="demoNodeMark">${index === stageIndex ? '●' : traces.some(item => item.stage === index) ? '✓' : '○'}</span><strong>${name}</strong><small>${detail}</small></button>`).join('')}</div>
    <div class="demoColumns"><section class="demoCard"><h3>执行记录 <span>${traces.length}</span></h3><div class="demoTimeline">${traces.length ? traces.map((item, index) => `<button data-demo="trace-${index}" class="${selected === index ? 'selected' : ''} ${item.status === 'error' ? 'error' : ''}"><span>${new Date(item.time).toLocaleTimeString('zh-CN', {hour12: false})}</span><b>${escape(item.title)}</b><small>${stages[item.stage][0]}</small></button>`).reverse().join('') : '<p>运行工作台后，登记和供给过程会显示在这里。</p>'}</div></section>
    <section class="demoCard demoDetail"><h3>${entry ? escape(entry.title) : '选择一个步骤查看'}</h3><p>${stages[stageIndex][1]}</p><pre>${escape(JSON.stringify(entry?.detail ?? {}, null, 2))}</pre></section></div>
    <details class="demoSettings"><summary>演示接入状态</summary><p>关闭接入后，可在算法供给页观察与本地服务一致的待接入路径。</p><label><input type="checkbox" data-demo-setting="gateway" ${state.gateway ? 'checked' : ''}> 演示网关已接入</label><label><input type="checkbox" data-demo-setting="stopExample" ${state.stopExample ? 'checked' : ''}> ETT-O 停止示例已配置</label></details>`
}

let budgetScenario = 'normal', budgetPlayed = false
const budgetFixtures = {
  normal: {initial: [[true,82],[false,0],[true,76]], levels: [[20,false,20],[40,true,35],[60,true,31],[80,true,63],[90,false,90]]},
  initialFail: {initial: [[false,0],[false,0],[false,0]], levels: []},
  fallback: {initial: [[true,82],[true,76],[false,0]], levels: [[20,false,20],[40,false,40],[60,false,60],[80,false,80],[90,false,90]]}
}
function budgetView() {
  const sample = budgetFixtures[budgetScenario]
  const winners = sample.levels.filter(item => item[1]).sort((a, b) => a[2] - b[2] || a[0] - b[0])
  const chosen = !sample.initial.some(item => item[0]) ? null : winners.length ? winners[0][0] : 100
  return `<div class="demoIntro"><div><h3>ETT 预算标注流程</h3><p>按 supply.py 的标注顺序展示固定回包和验证结果。初始预算为 100。</p></div><div class="demoActions"><select aria-label="标注演示场景" id="demoBudgetScenario"><option value="normal" ${budgetScenario === 'normal' ? 'selected' : ''}>低预算试验通过</option><option value="initialFail" ${budgetScenario === 'initialFail' ? 'selected' : ''}>初始三次全部失败</option><option value="fallback" ${budgetScenario === 'fallback' ? 'selected' : ''}>五档全部失败</option></select>${button('label', '运行标注演示', 'demoPrimary')}</div></div>
    <div class="demoBudgetGrid"><section class="demoCard"><h3>初始预算采样</h3><p>先执行三次，收集通过正确性验证的输出长度。</p>${sample.initial.map(([pass,tokens], index) => `<div class="demoTrial"><span>第 ${index + 1} 次 · 预算 100</span><b class="${budgetPlayed ? pass ? 'pass' : 'reject' : ''}">${budgetPlayed ? pass ? '通过 · 输出 ' + tokens : '失败' : '待执行'}</b></div>`).join('')}</section>
    <section class="demoCard"><h3>五档低预算验证</h3><p>五档预算各运行一次，记录实际输出长度。</p>${sample.levels.length ? sample.levels.map(([budget,pass,tokens]) => `<div class="demoTrial"><span class="demoBar" style="--amount:${budget}%">预算 ${budget}</span><b class="${budgetPlayed ? pass ? 'pass' : 'reject' : ''}">${budgetPlayed ? pass ? '通过 · 输出 ' + tokens : '失败' : '待执行'}</b></div>`).join('') : '<p class="demoEmpty">初始三次全败时结束标注，返回 None。</p>'}</section></div>
    <section class="demoResult"><span>标注结果</span><strong>${budgetPlayed ? chosen ?? 'None' : '—'}</strong><p>${budgetPlayed ? chosen === null ? '初始三次未得到正确答案，本题不产生标注。' : chosen === 100 ? '五档低预算均未通过，回退初始预算 100。' : '通过项中实际输出长度最短的是 31，对应预算 60。该值作为本题标注。' : '运行后查看筛选和回退过程。'}</p></section>`
}

function policyView() {
  const active = policy()
  const candidate = state.policies.find(item => item.status === 'candidate')
  const verified = state.policies.find(item => item.status === 'verified')
  const archived = [...state.policies].reverse().find(item => item.status === 'archived')
  const labels = {active:'当前生效',candidate:'待评估',verified:'评估通过',rejected:'评估拒绝',archived:'已归档'}
  return `<div class="demoIntro"><div><h3>反馈 → 候选 → 评估 → 发布</h3><p>策略门禁对应 policy.py，五项报告均通过后允许发布。</p></div><div class="demoStatus">生效版本 <b>${escape(active.version)}</b></div></div>
    <div class="demoBudgetGrid"><section class="demoCard"><h3>候选策略</h3><label class="demoField">张量与答案复用<select id="demoReuse"><option value="true">开启复用</option><option value="false">关闭复用</option></select></label><label class="demoField">估计器<select id="demoEstimator"><option value="demo-fixture-v1">演示估计器</option><option value="unconfigured">待接入</option></select></label>${button('propose', '登记候选策略', 'demoPrimary')}<p>发布后，工作台读取当前策略，关闭复用时执行全量加工。</p></section>
    <section class="demoCard"><h3>外部评估报告 · 演示输入</h3><div class="demoChecks">${[['development','开发'],['validation','验证'],['quality','质量'],['cost','成本'],['security','安全']].map(([key,label]) => `<label><input type="checkbox" name="demoEvidence" value="${key}" checked> ${label}</label>`).join('')}</div><div class="demoActions">${candidate ? button('evaluate', '评估 ' + candidate.version, 'demoPrimary') : '<span class="demoMuted">登记候选后可评估</span>'}${verified ? button('publish', '发布 ' + verified.version, 'demoPrimary') : ''}${archived ? button('rollback', '回滚 ' + archived.version) : ''}</div><p>评估报告由演示输入提供，各项布尔结果决定候选状态。</p></section></div>
    <section class="demoCard demoPolicyList"><h3>策略版本</h3>${[...state.policies].reverse().map(item => `<div><b>${escape(item.version)}</b><span>${labels[item.status]}</span><span>复用${item.reuse ? '开启' : '关闭'}</span><span>${escape(item.estimator)}</span></div>`).join('')}</section>`
}

async function walkthrough() {
  if (!latestRun) throw Error('请先等待工作台完成首次加工')
  traces = []; selected = 0
  trace(0, '使用当前工作台加工清单', {runId: latestRun.id, nodes: latestRun.steps.map(node => ({name: node.name, hit: node.hit, checksum: node.checksum}))})
  const question = '演示闭环 ' + id().slice(0, 8)
  const args = {runId: latestRun.id, text: question, model: 'demo-fixture-v1', mode: 'Baseline'}
  const plan = await request('tasks', args)
  const result = await request('execute', {...plan, allow_call: true})
  await request('review', {task_id: result.task_id, approved: true})
  const next = await request('tasks', args)
  await request('execute', next)
  panelMessage = '闭环完成。可点击流程节点或执行记录查看数据，回到算法供给页可逐步操作。'
  selected = 0
  startReplay()
}
function startReplay() {
  if (!traces.length) return
  clearInterval(replayTimer)
  replaying = true
  replayTimer = setInterval(() => {
    if (selected >= traces.length - 1) { stopReplay(); return }
    selected++; renderPanel()
  }, 1100)
  renderPanel()
}
function stopReplay() { clearInterval(replayTimer); replaying = false; renderPanel() }
function managePolicy(action) {
  const active = policy()
  let item
  if (action === 'propose') {
    item = {version: 'v' + (state.policies.length + 1), reuse: dialog.querySelector('#demoReuse').value === 'true', estimator: dialog.querySelector('#demoEstimator').value, status: 'candidate'}
    state.policies.push(item)
  } else if (action === 'evaluate') {
    item = state.policies.find(row => row.status === 'candidate')
    if (!item) throw Error('没有待评估的候选策略')
    const evidence = Object.fromEntries([...dialog.querySelectorAll('[name="demoEvidence"]')].map(input => [input.value, input.checked]))
    item.status = Object.values(evidence).every(Boolean) ? 'verified' : 'rejected'
    item.evidence = evidence
  } else {
    item = action === 'publish' ? state.policies.find(row => row.status === 'verified') : [...state.policies].reverse().find(row => row.status === 'archived')
    if (!item) throw Error('未通过门禁或状态错误')
    active.status = 'archived'; item.status = 'active'
  }
  log('policy', action, {previous: active.version, version: item.version, evidence: item.evidence ?? null})
  trace(5, {propose:'已登记候选策略',evaluate:'已登记五项评估结果',publish:'策略已发布',rollback:'策略已回滚'}[action], item)
  panelMessage = `${item.version} · ${item.status}。工作台下一次运行时读取当前生效策略。`
  persist()
}
document.addEventListener('click', async event => {
  const control = event.target.closest('[data-demo]')
  if (!control) return
  const action = control.dataset.demo
  if (action === 'open') { dialog.showModal(); renderPanel(); return }
  if (uiBusy) return
  if (action === 'close') { stopReplay(); dialog.close(); return }
  if (action.startsWith('tab-')) { stopReplay(); panelTab = action.slice(4); panelMessage = ''; renderPanel(); return }
  if (action.startsWith('trace-')) { stopReplay(); selected = Number(action.slice(6)); renderPanel(); return }
  if (action.startsWith('stage-')) {
    stopReplay()
    const stage = Number(action.slice(6)), index = traces.findLastIndex(item => item.stage === stage)
    if (index >= 0) selected = index
    panelMessage = index < 0 ? '该阶段暂无记录，可从算法供给页执行或登记反馈。' : ''
    renderPanel(); return
  }
  if (action === 'replay') { selected = 0; startReplay(); return }
  if (action === 'pause') { stopReplay(); return }
  uiBusy = true
  try {
    if (action === 'walk') await walkthrough()
    else if (action === 'label') { budgetPlayed = true; panelMessage = '已展示固定样例的标注结果。' }
    else managePolicy(action)
  } catch (error) { panelMessage = error.message }
  finally { uiBusy = false; renderPanel() }
})
document.addEventListener('change', event => {
  const setting = event.target.dataset.demoSetting
  if (setting) { state[setting] = event.target.checked; persist() }
  if (event.target.id === 'demoBudgetScenario') { budgetScenario = event.target.value; budgetPlayed = false; renderPanel() }
})
dialog.addEventListener('close', stopReplay)

// Supply inputs stay editable and retain the workbench's regular controls.
new MutationObserver(() => {
  const input = document.getElementById('model4')
  if (!input || input.dataset.demoInitialized) return
  input.dataset.demoInitialized = 'true'
  input.value = 'demo-fixture-v1'
  document.getElementById('q4').value = '请说明当前加工结果的复用过程。'
  document.getElementById('contract').textContent = 'Pages 演示环境 · 规划、审核、隔离与策略状态在当前浏览器模拟，生成回包与 Token 用量为固定演示数据。'
}).observe(document.getElementById('app'), {childList: true, subtree: true})
