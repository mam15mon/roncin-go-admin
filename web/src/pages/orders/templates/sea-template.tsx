import { Form, Tag } from 'antd';
import { FormCell, FormRow, HintTip } from '@/components/ui';
import { OrderBusinessType, SeaDocumentStructure } from '@/enums.generated';
import { TemplateFieldGroup } from './components/FieldGroup';
import {
  extractPersonnelFromPartnerAssignments,
  getSeaBaseInfoFields,
  SeaCustomerField,
  SeaDangerousGoodsFields,
  TooltipInput,
} from './components/sea/SeaBasicInfoSection';
import {
  SeaCargoDescriptionFields,
  SeaConsignedMeasurementFields,
  SeaRevenueTonAlert,
} from './components/sea/SeaCargoSection';
import { SeaCollapsibleNotesField } from './components/sea/SeaCollapsibleNotesField';
import {
  buildSeaDocumentSection,
  HouseBillIdentityFields,
  SeaBillContentFormFields,
  SeaCreateDocumentModeField,
} from './components/sea/SeaDocumentSection';
import { buildSeaPersonnelSection } from './components/sea/SeaPersonnelSection';
import {
  getSeaTransportFields,
  SeaContainerPlanFields,
  SeaScheduleDateFields,
} from './components/sea/SeaTransportSection';
import type { TemplateProps, TemplateSection } from './types';

export {
  buildSeaDocumentSection,
  extractPersonnelFromPartnerAssignments,
  SeaConsignedMeasurementFields,
  SeaContainerPlanFields,
  SeaCustomerField,
  SeaDangerousGoodsFields,
  SeaScheduleDateFields,
  TooltipInput,
};

/**
 * 字段自带 12px 下边距（含校验提示位），行间再叠 12px 会显得松散；
 * 海运录入页把行距收到 4px，整体每行约 74px。
 */
const DENSE_ROW = { rowGap: 4 } as const;

/**
 * 五卡片信息架构的唯一构建器：新建与详情共用相同的区块 key、标题、顺序、
 * 字段归属和 4 列底栅格；`isDetail` 只影响字段能力（订单编号时间仅新建可改、
 * 详情按服务端动作只读、提单模式详情只展示），不产生第二套分节组合。
 */
export function getSeaTemplateSections(
  props: TemplateProps,
): TemplateSection[] {
  const isImport = props.businessType === OrderBusinessType.BUSINESS_TYPE_SI;
  const basic = getSeaBaseInfoFields(props);
  const transport = getSeaTransportFields(props);
  return [
    {
      key: 'businessCustomer',
      title: '业务与客户',
      content: (
        <FormRow cols={4} style={DENSE_ROW}>
          {basic.customer}
          {basic.shipmentOptions}
          {basic.orderIdentity}
          {basic.references}
          {basic.orderDate}
        </FormRow>
      ),
    },
    {
      key: 'bookingTransport',
      title: isImport ? '承运与运输' : '订舱与运输',
      content: (
        <div style={{ display: 'grid', gap: 12, width: '100%' }}>
          <TemplateFieldGroup title={isImport ? '承运与主单' : '订舱与主单'}>
            <FormRow cols={4} style={DENSE_ROW}>
              <FormCell span={2}>
                <SeaDocumentModeDisplayField props={props} />
              </FormCell>
              {basic.booking}
              {basic.shippingAgent}
              <FormCell span={2}>{basic.carrier}</FormCell>
              {basic.agents}
              {/* 主单字段置于行尾：核对提示、新增分单入口等整行内容紧跟其后，不打断代理行。 */}
              {transport.master}
            </FormRow>
          </TemplateFieldGroup>
          <TemplateFieldGroup
            title="共同航程"
            extra={props.sharedVoyageMaintenance}
          >
            <FormRow cols={4} style={DENSE_ROW}>
              {transport.ports}
              {transport.destination}
              {transport.vessel}
              {transport.schedule}
            </FormRow>
          </TemplateFieldGroup>
          <TemplateFieldGroup
            title={isImport ? '箱量与作业时间' : '箱量与截关'}
            extra={
              !props.isDetail && (
                <HintTip
                  label="实际装箱维护说明"
                  content="保存订单后，可在此维护实际箱型、箱号、封号及件重尺。计划箱量与实际装箱分别维护。"
                />
              )
            }
          >
            <FormRow cols={4} style={DENSE_ROW}>
              <FormCell span={3}>{transport.containers}</FormCell>
              {transport.ownership}
            </FormRow>
            {transport.actualContainers}
            <FormRow cols={4} style={DENSE_ROW}>
              {transport.cutoffs}
            </FormRow>
          </TemplateFieldGroup>
          <TemplateFieldGroup title="备注">
            <FormRow cols={3} style={DENSE_ROW}>
              <SeaCollapsibleNotesField
                name="bookingNotes"
                label="订舱备注"
                placeholder="请输入订舱备注"
                disabled={props.readonly}
              />
              <SeaCollapsibleNotesField
                name="allocationNotes"
                label="配舱备注"
                placeholder="请输入配舱备注"
                disabled={props.readonly}
              />
              <SeaCollapsibleNotesField
                name="operationNotes"
                label="操作备注"
                placeholder="请输入操作备注"
                disabled={props.readonly}
              />
            </FormRow>
          </TemplateFieldGroup>
        </div>
      ),
    },
    {
      key: 'cargoCommercial',
      title: '货物与商业',
      content: (
        <div style={{ display: 'grid', gap: 4, width: '100%' }}>
          <FormRow cols={4} style={DENSE_ROW}>
            <FormCell span={2}>{basic.categories}</FormCell>
            {basic.trade}
            {basic.payment}
          </FormRow>
          {basic.dangerous}
          <SeaCargoDescriptionFields />
          <FormRow cols={4} style={DENSE_ROW}>
            <SeaConsignedMeasurementFields disabled={props.readonly} />
          </FormRow>
          <FormRow cols={4} style={DENSE_ROW}>
            {basic.commercial}
            {basic.contract}
            {basic.factory}
          </FormRow>
          <FormRow cols={4} style={DENSE_ROW}>
            <FormCell span={2}>{basic.cargoValue}</FormCell>
            <FormCell span={2}>{basic.insurance}</FormCell>
          </FormRow>
          <SeaRevenueTonAlert />
        </div>
      ),
    },
    buildSeaDocumentSection(props),
    buildSeaPersonnelSection(props),
  ];
}

/**
 * 提单模式字段：新建时可选择 HOUSE/DIRECT；详情只读展示当前模式，
 * 模式变更动作保留在提单信息卡片页签工具栏（走既有预览与确认流程）。
 */
const SEA_DOCUMENT_MODE_OUTPUT_ID = 'seaDocumentStructureDisplay';

function SeaDocumentModeDisplayField({ props }: { props: TemplateProps }) {
  if (props.isDetail) {
    // 使用标准 Form.Item 标签，与同行输入框的标签行与控件行严格对齐。
    return (
      <Form.Item
        name="seaDocumentStructure"
        label="提单模式"
        htmlFor={SEA_DOCUMENT_MODE_OUTPUT_ID}
      >
        <SeaDocumentModeValue />
      </Form.Item>
    );
  }
  return <SeaCreateDocumentModeField disabled={props.readonly} />;
}

function SeaDocumentModeValue({ value }: { value?: SeaDocumentStructure }) {
  const label =
    value === SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_HOUSE
      ? '有货代分单（HOUSE）'
      : value === SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_DIRECT
        ? '仅船公司主单（DIRECT）'
        : '未设置';
  return (
    // 与同行输入框等高对齐的只读展示；模式变更入口在提单信息卡片。
    <output
      id={SEA_DOCUMENT_MODE_OUTPUT_ID}
      aria-label="当前提单模式"
      style={{
        display: 'flex',
        alignItems: 'center',
        height: 32,
        padding: 0,
      }}
    >
      <Tag color="blue" style={{ margin: 0, paddingInline: 10 }}>
        {label}
      </Tag>
    </output>
  );
}

export { HouseBillIdentityFields, SeaBillContentFormFields };
