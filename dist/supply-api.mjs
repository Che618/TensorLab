export const isDemo = false

export async function request(path, data = {}) {
  const response = await fetch('/api/task-supply/' + path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(data)
  })
  if (!response.ok) throw Error('请使用 TensorLab V4 的 start.py 启动服务')
  const value = await response.json()
  if (value.error) throw Error(value.error)
  return value
}
