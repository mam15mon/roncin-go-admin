# 企业资源图片与订单附件的阿里云 OSS 配置

企业资源图片和订单附件共用同一个阿里云 OSS 私有桶和同一套服务端凭据。两类对象按用途、组织和业务标识分开存放。

| 用途 | 对象键 |
| --- | --- |
| 企业资源图片 | `enterprise-resources/<组织UUID>/<图片UUID><扩展名>` |
| 订单附件 | `orders/<组织UUID>/<订单UUID>/<对象UUID>` |

订单附件在订单的附件抽屉上传，单文件上限 100 MiB。文档类型默认「其他」，可选择提单、运单、订舱确认、发票、装箱单、报关单或费用凭证。图片和 PDF 支持预览，其他格式可下载到本地查看。

## 环境变量

本地把配置填入根目录的 `.env.local` 后重启开发服务。生产由运行环境注入，生产模板的 `OSS_ENABLED` 默认为 `true`，本地示例默认为 `false`。无需文件存储时显式设为 `false`，同时关闭两类文件的 OSS 能力。见[本地环境模板](../.env.example)、[生产配置](../server/configs/config.production.yaml)。

```dotenv
OSS_ENABLED=true
OSS_ENDPOINT=https://oss-cn-beijing.aliyuncs.com
OSS_REGION=cn-beijing
OSS_BUCKET=your-dedicated-private-bucket
OSS_ACCESS_KEY=your-access-key-id
OSS_SECRET_KEY=your-access-key-secret
```

填入与桶所在地域一致的 Endpoint 和 Region。浏览器直传需要可从公网访问的 HTTPS Endpoint。启用 OSS 后，缺少任一配置项或 Endpoint 格式无效都会导致服务启动失败。密钥只通过受限环境注入。

## 私有桶与跨域

将桶设为**私有**，并选用从未开启版本控制的桶。订单附件准备上传时会检查桶的版本状态，曾开启后暂停的桶也会被拒绝。这保证了上传签名中的禁止覆盖约束可以生效。签名负责授予短期访问权限，跨域规则负责允许浏览器发起请求。

在 OSS 的 CORS 规则中配置实际前端的完整 Origin（含协议和端口，不含路径）。按环境选择下列地址，局域网开发使用实际入口地址。

- `https://ops.roncin.com.cn`
- `http://localhost:8001`
- `http://127.0.0.1:8001`

允许方法 `PUT`、`GET`、`HEAD`，允许请求头可设为 `*`，暴露响应头 `ETag`、`Content-Disposition`、`x-oss-request-id`，缓存时间可设为 600 秒。浏览器直传使用后端签名返回的请求头，避免向 OSS 发送应用 Cookie 或认证头。

## RAM 授权

以下运行策略覆盖两个实际对象前缀。订单附件上传需要查询桶版本状态和设置对象私有 ACL。两类对象均需上传、读取及删除权限，HEAD 核验使用对象读取权限。把示例中的桶名替换成实际值，创建桶及修改 CORS 使用单独的管理权限。

```json
{
  "Version": "1",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["oss:GetBucketVersioning"],
      "Resource": ["acs:oss:*:*:your-dedicated-private-bucket"]
    },
    {
      "Effect": "Allow",
      "Action": ["oss:PutObject", "oss:GetObject", "oss:DeleteObject"],
      "Resource": [
        "acs:oss:*:*:your-dedicated-private-bucket/enterprise-resources/*",
        "acs:oss:*:*:your-dedicated-private-bucket/orders/*"
      ]
    },
    {
      "Effect": "Allow",
      "Action": ["oss:PutObjectAcl"],
      "Resource": ["acs:oss:*:*:your-dedicated-private-bucket/orders/*"]
    }
  ]
}
```

## 订单附件行为与排查

- 浏览器 PUT 成功后还需登记。服务端验证上传授权、对象属性及内容摘要，写入前仍检查订单业务锁。
- 重传会生成新对象键。同名文件可以分别登记，已有对象受禁止覆盖保护。下载链接过期后重新点击下载，日志和工单避免记录带签名的完整 URL。
- 拆票可共享物理文件。最后一条订单引用解除后，后台任务删除 OSS 对象，失败按任务机制重试。
- 遇到 CORS 错误时检查来源、方法和请求头。遇到签名错误时检查地域、Endpoint、系统时间和签名返回的请求头。
- 浏览器中断或登记失败可能留下未登记的对象。人工清理前，先确认对象键在 `order_attachment_assets` 无引用，也没有进行中的上传或登记。正式附件应保留，避免设置按固定天数删除的生命周期规则。

## 验证

浏览器验收依次执行准备上传、直传、登记、预览或下载、解除最后一条引用，再检查后台已删除对象。企业资源图片另外验证上传和读取。真实 OSS 专项用例覆盖带签名 PUT、覆盖拒绝、服务端内容核验、下载校验及清理，并使用随机对象键。

在仓库根目录执行以下命令前，把 `OSS_ENDPOINT`、`OSS_REGION`、`OSS_BUCKET`、`OSS_ACCESS_KEY`、`OSS_SECRET_KEY` 导出到当前运行环境，指向专用测试桶。用例在内部启用 OSS，因此无需读取 `OSS_ENABLED`，也不会自动加载 `.env.local`。

```bash
RONCIN_OSS_LIVE_TEST=1 go -C server test -mod=readonly -tags=oss_live -run '^TestOrderAttachmentOSSLive$' -count=1 -v ./internal/data
```

`oss_live` 编译标签纳入该用例，`RONCIN_OSS_LIVE_TEST=1` 显式允许云端写入。只加标签时用例跳过。常规测试无需 OSS 凭据。

[阿里云签名上传](https://www.alibabacloud.com/help/en/oss/developer-reference/v2-presign-upload) · [签名下载](https://www.alibabacloud.com/help/en/oss/developer-reference/v2-presign-download) · [创建私有桶](https://www.alibabacloud.com/help/zh/oss/developer-reference/putbucket)
