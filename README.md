# TensorLab V4

TensorLab V4 是一个本地运行的张量加工演示应用，包含图像与文本处理、依赖感知复用、局部重建、张量资源库、对比实验和算法供给记录。

在 Windows 上双击 `start.bat`，或运行 `python start.py`，然后访问 `http://127.0.0.1:8765/`。项目不需要安装第三方 Python 包；完整前端位于 `dist/`，本地服务负责同源任务供给 API。

GitHub Pages 只能托管静态文件，无法运行 Python 服务或 SQLite。Pages 地址提供部署说明；要使用完整功能，请下载仓库后在本机运行 `start.bat`。

操作和接入边界见 [`使用说明.txt`](使用说明.txt) 与 [`接入与验收.md`](接入与验收.md)。离线合约验证可运行 `python verify.py`。
