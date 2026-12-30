# 天凌智能家 · Tianling Smart Home

用一个本地 HTTP 服务，试试如何把一句话转换成候选指令。示例只识别完整暗号 **银河落在茶几上**，返回 **打开客厅灯**。它不连接设备，也不执行指令。

A standalone, loopback-only example adapter. It maps one exact phrase to a suggested command. No private installer, model download or third-party packages are required.

## 在本机运行

准备 Node.js 22 或更高版本。在本目录打开两个终端，无需安装依赖。

在第一个终端启动服务。

```sh
node server.mjs
```

看到 `http://127.0.0.1:11434/v1/chat/completions` 后，在第二个终端试试以下命令。

```sh
node demo.mjs
node demo.mjs "银河落在茶几上"
node demo.mjs "银河落在茶几上？"
```

前两条都输出 `打开客厅灯`。第三条多了一个问号，会输出 `？`。服务对其他合法输入也只返回 `？`，包括带前后空格、否定词或额外标点的暗号。

在第一个终端按 `Ctrl+C` 停止服务。如果端口已占用，服务会退出。请先确认端口由哪个本地程序使用，避免把消息发给其他程序。

## 自动测试

```sh
node --test
```

测试会自己启动服务，使用系统分配的临时回环端口，结束后关闭服务。覆盖候选指令匹配、客户端往返、请求来源、主机名、浏览器预检、错误输入和正文大小限制。

## 接口约定

向 `http://127.0.0.1:11434/v1/chat/completions` 发送 `POST` 请求，正文为 UTF-8 编码的 `application/json`，上限为 16 KiB。独立客户端 [demo.mjs](demo.mjs) 已包含完整请求。

```json
{
  "model": "tianling-example",
  "temperature": 0,
  "max_tokens": 64,
  "messages": [
    { "role": "system", "content": "请返回一条候选指令。" },
    { "role": "user", "content": "银河落在茶几上" }
  ]
}
```

- `model` 为非空字符串，最长 80 个 UTF-16 码元。可使用 `tianling-example`，示例不会加载模型。
- `messages` 包含一条非空的 `user` 消息，最长 500 个 UTF-16 码元。可在它前面附加一条 `system` 消息，示例忽略其中的内容。
- `temperature` 和 `max_tokens` 可省略。仅支持非流式响应，`stream` 可省略或设为 `false`。

收到完整暗号后，服务返回 HTTP 200 及以下 JSON。客户端可以读取 `choices[0].message.content`，将候选指令交给用户确认。

```json
{
  "choices": [
    { "message": { "role": "assistant", "content": "打开客厅灯" } }
  ]
}
```

## 本地访问与隐私

- 服务仅监听 IPv4 回环地址 `127.0.0.1`，校验 `Host` 必须为 `127.0.0.1` 加实际监听端口。请按上面的地址访问，使用 `localhost` 作为主机名会被拒绝。
- `Origin` 只接受桌面来源 `https://tianling-home.invalid` 和浏览器打开本地文件时可能发送的字符串 `null`。不能省略该请求头。服务接受 `OPTIONS` 预检，浏览器仍可能限制本机网络访问。
- 来源校验无法识别用户身份，其他本地程序也能设置请求头，多个网页环境可能共享 `null` 来源。请只在本机测试，不要向网络开放服务，也不要在消息里放入敏感数据。
- 服务不记录请求，不保存会话，不向外转发内容。兼容客户端可能把上下文放在 `system` 消息中。独立客户端仅发送示例提示和输入的文字。

## 许可与范围

[MIT 许可](LICENSE) 仅适用于本目录中的示例代码 [server.mjs](server.mjs)、[demo.mjs](demo.mjs) 和 [test/adapter.test.mjs](test/adapter.test.mjs)。

天凌智能家的私有安装包、核心程序和场景资源不公开，不在本示例的许可范围内。运行本示例无需获取这些内容。
