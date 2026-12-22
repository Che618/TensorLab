# 浏览器 Python 运行时

本目录固定使用 Pyodide 314.0.8，Python 3.14.2。核心文件及 Pillow 12.2.0 轮包从官方 jsDelivr 分发目录取得，随站点同源托管，不需要在页面运行时访问第三方 CDN。

保留 LICENSE、完整 pyodide-lock.json 和 Pillow 轮包中的许可证。Pillow 文件按分发清单中的 SHA-256 核验。未修改第三方运行时。

用途为在 Worker 内执行项目现有离线 Python 算法，不建立远端 Python 服务。运行记录通过 IndexedDB 文件系统保存于用户浏览器。

官方说明见 https://pyodide.org/en/stable/usage/downloading-and-deploying.html 及 https://pyodide.org/en/stable/usage/file-system.html 。
