# 航空订单就近工作区

- `air-template.tsx` 与海运共用五卡结构和 `FormRow cols={4}` 四列底栅格，字段行距 4px，
  窄屏降为单列。运输卡用 `TemplateFieldGroup` 组织「主单与订舱」「航线与班期」「时刻与申报」
  「备注」，首行的航空单证模式在详情为 32px 高的只读标签。AI 对应标题为「承运与运输」「承运与主单」。
- HAWB 号前置到「订舱与运输 → 主单与订舱」，与订舱号同行。HOUSE 新建填写「本票分运单号（HAWB）」，
  详情只读，单证页签标题复用该号码。DIRECT 在对应位置展示「直单，无 HAWB」标签，
  只显示 MAWB 页签，整单载荷不含 HAWB。
- 详情在「共同航线与班期」分组内用 `bordered` 的 `Descriptions` 展示主单运输摘要，桌面四列，
  较窄时依次为两列和单列。共同运输维护入口放在该分组标题右侧。
- 新建页主单只有主运单号一个入口，不提供「新建/关联」前置选择或共享主单下拉；
  `useAirMasterCandidate` 在号码通过模 7 校验后防抖 300ms，按业务类型调列表接口并对
  `content.masterNo` 完全相等筛选（11 位号包含匹配只会命中自身）。结论：未命中→新建；
  命中且可关联→空字段自动带入、无差异即写 `airMasterMode=EXISTING`/`airMasterId`/
  `airMasterExpectedVersion`，主单字段只读；非空差异→列出并经「采用主单资料」；模式不符→
  「切换为主单模式」；`canAttach` 省略视为不可关联。核对中、失败、差异、模式不符、不可关联
  均由主运单号字段 validator 在保存前拦截；改号即解除关联并保留已填值。
  主单工作台 `masterId` 预选只写入主单号与单证模式，由同一核对完成关联。
- 设置 `request` 后 ProFormSelect 不读静态 `options`：主单带入的航空公司/机场须用
  `withSeedOption` 并入无关键字请求结果，并以 `params` 随主单变化重新请求，否则回显原始 ID。
- `TemplateProps.airCargoWorkspace / airTransportMaintenance / airDocumentActions` 由类型扩展贡献。
  委托货量后用一个 `TemplateFieldGroup` 收纳「实际货物与计费重量」，组标题右侧提供「维护实际货物」。
  摘要保留实际总件数、毛重、体积，去掉重复的已保存委托货量摘要。内嵌计费重面板省去重复卡头，
  按所选来源展示计费参考和确认值，历史默认折叠。整票、实际货物、计费重与共同运输分别提交。
- `airTransportSnapshot` 只展示刷新后的共同运输；表单内 `airExport` 与 expectedMasterVersion
  仍为原稿基线。共同运输成功不得用新版本覆盖本票未保存输入。
- 单证卡按 MAWB/HAWB 页签组织，HOUSE默认HAWB，DIRECT仅MAWB；
  详情主单正文用轻量只读摘要，不向本票Form注册第二套字段。
- 常用正文常驻，低频正文懒挂载；页签/折叠共用 `revealSeaFormErrors` 定位错误。
  只有 `airMaster.waybillContent` 错误才切MAWB，运输字段错误不得误切单证。
- SI/AI「进口服务」位于五卡前，订单状态胶囊并入该卡标题右侧的 `extra`；独立保存仍使用原有精确版本采纳规则。
- `documentMenuItems` 贡献页头单证入口；制作/预览与历史的目标取真实主分单身份，DIRECT不虚构HAWB。
- 回归入口：`air-document-mode.test.tsx`（同号核对各状态）、`air-preselected-master.test.tsx`、`air-document-workspace.test.tsx`、`air-transport-summary.test.tsx`、
  `AirTransportMaintenance.test.tsx` 以及两类 `detail-*-import-service-save.test.tsx`。

- 航空业务卡嵌入竖向 `Space` 时让内容项伸展到全宽（`alignItems: stretch`），避免页签内表单只占半幅。只读导航、历史和核对操作显式解除父表单禁用继承；确认/更新写入口仍检查各自权限与锁态。

后端列表的两来源确认重量投影见 [订单列表字段与排序](../../server/backend/order-list-fields.md)。

## 订单单证正文布局与显式带入

- `AirWaybillFields(variant="order")` 与只读 MAWB 共用 `AirOrderWaybillLayout`：
  收发货人、通知人/代理、唛头/品名各占一行两列，窄屏一列；抬头4行、货描5行。
  通知人与第二通知人字段常驻，只切可见性，切换本身不标脏。
- 常用文本域须局部设置 `height: auto`，避免全局 `textarea.ant-input` 的240px高度
  覆盖 `rows`。验收用浏览器实际边界框比较海空宽高，不能只断言rows属性。
- 每个单证页签只放一条「更多运单资料」展开条。可编辑正文用固定文案按钮和 `aria-expanded`
  表达开合，展开后按原七组组织低频字段。错误揭示按字段展开对应分组、切换通知人。
  只读 MAWB 展开后直接展示低频摘要，维护说明收在正文标题旁的 `HintTip`。
  完整 AWB 制作页走 `variant="full"` 及独立保存协议。
- 只读MAWB复用文本框布局但不注册Form字段；原生 `readOnly` 保留复制，显式解除
  禁用继承仅用于只读文本及导航，不能放开带入或编辑。其正文不进入本票提交。
- `TemplateProps.onAirDocumentImport(prefix, field, value)` 仅接受本票
  `airHouseContent` 或新建主单 `airMaster.waybillContent` 目标，经
  `airDocumentImportPatch` → 模板 `applyValues` 深合并并标脏。禁止只调用
  `form.setFieldValue` 而漏掉草稿及离开保护，也不得替换提交版本基线。
- 三种带入仅写单一目标：委托客户→`shipperText`，国外代理→`agentText`，
  订单货描→`goodsDescription`；不推算运价行或覆盖件重尺。已有文本覆盖前确认；
  空源提示、失败保留，超长值由Form校验报错，不静默截断。
- 客商请求走生成客户端与React Query，按当前公司和客商ID校验响应身份。
  请求/确认期间公司、来源、订单、主单、正文或输入变化均丢弃迟到结果，使用代际
  防止A→B→A身份切换误采纳。没有父级标脏回调时不显示带入入口。
- 回归入口：`AirOrderWaybillFields.*.test.tsx`、
  `air-document-import.integration.test.tsx`、`air-document-readonly.review.test.tsx`、
  `air-document-alignment.e2e.ts`；分别验证字段保留与竞态、真实模板标脏、
  父Form禁用下只读隔离、1440/390实际布局及带入离开保护。
