// 导出逐题汇总，原始响应与逐次调用另外保存在完整 JSON。
export function experimentCSV(job){
 const cols=['batch','split','repeat','seed','task_id','method','model_id','model_version','policy_version','initial_budget','final_budget','success','total','final_cost','quality','stop']
 const cell=s=>'"'+String(s??'').replaceAll('"','""')+'"'
 return '\uFEFF'+[cols.join(','),...job.results.map(r=>cols.map(v=>cell(r[v])).join(','))].join('\r\n')
}
