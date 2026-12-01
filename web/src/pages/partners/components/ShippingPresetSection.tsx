import {
  ContainerOutlined,
  EditOutlined,
  FileTextOutlined,
  NumberOutlined,
  PlusOutlined,
  SendOutlined,
  TagsOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons';
import {
  ProFormDigit,
  ProFormSwitch,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Dropdown,
  Empty,
  Form,
  Row,
  Space,
  Spin,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import React, { useEffect, useMemo, useState } from 'react';
import {
  AsyncPopconfirm,
  CollapsibleNotesField,
  GuardedModalForm,
} from '@/components/ui';
import { PartnerShippingPresetType } from '@/enums.generated';
import {
  partnerServiceCreatePartnerShippingPreset,
  partnerServiceListPartnerShippingPresets,
  partnerServiceUnlinkPartnerShippingPreset,
  partnerServiceUpdatePartnerShippingPreset,
} from '@/services/roncin/partnerService';
import { ensureListResponse, isWriteResponse, unwrapList } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';

const { Text, Paragraph } = Typography;

const compactActionStyle = { fontSize: 12, padding: '0 4px' };

/** 单证预设编辑表单值（title 必填由表单校验保证）。 */
type ShippingPresetFormValues = {
  title: string;
  isDefault?: boolean;
  sortOrder?: number;
  remark?: string;
  enabled?: boolean;
  companyName?: string;
  address?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  countryCode?: string;
  taxIdentifier?: string;
  content?: string;
  code?: string;
};

export const PRESET_TYPES = [
  {
    key: PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_SHIPPER,
    label: '发货人 (Shipper)',
    icon: <SendOutlined />,
    short: '发货人',
    isParty: true,
  },
  {
    key: PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_CONSIGNEE,
    label: '收货人 (Consignee)',
    icon: <ContainerOutlined />,
    short: '收货人',
    isParty: true,
  },
  {
    key: PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_NOTIFY_PARTY,
    label: '通知人 (Notify)',
    icon: <UsergroupAddOutlined />,
    short: '通知人',
    isParty: true,
  },
  {
    key: PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_ENGLISH_CARGO_NAME,
    label: '英文品名 (Cargo Name)',
    icon: <FileTextOutlined />,
    short: '英文品名',
    isParty: false,
  },
  {
    key: PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_HS_CODE,
    label: 'HS编码 (HS Code)',
    icon: <NumberOutlined />,
    short: 'HS',
    isParty: false,
  },
  {
    key: PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_MARKS,
    label: '唛头 (Shipping Marks)',
    icon: <TagsOutlined />,
    short: '唛头',
    isParty: false,
  },
];

const PRESET_TYPE_MAP = new Map<number, (typeof PRESET_TYPES)[number]>(
  PRESET_TYPES.map((type) => [type.key, type]),
);

interface ShippingPresetSectionProps {
  partnerId?: string;
  roleLabel?: string;
  canCreate?: boolean;
  canUpdate?: boolean;
  canEditShared?: boolean;
  onTotalChange?: (total: number) => void;
}

export default function ShippingPresetSection({
  partnerId,
  roleLabel,
  canCreate = false,
  canUpdate = false,
  canEditShared = false,
  onTotalChange,
}: ShippingPresetSectionProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [currentType, setCurrentType] = useState<number>(
    PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_SHIPPER,
  );
  const [editingPreset, setEditingPreset] = useState<
    API.PartnerShippingPreset | undefined
  >(undefined);
  const [form] = Form.useForm();

  const presetsQuery = useQuery({
    queryKey: ['partners', 'shipping-presets', { partnerId }],
    enabled: Boolean(partnerId),
    meta: { silent: true },
    queryFn: async ({ signal }) => {
      if (!partnerId) throw new Error('缺少往来单位标识');
      const response = await partnerServiceListPartnerShippingPresets(
        { partnerId },
        { signal, skipErrorHandler: true },
      );
      return unwrapList(ensureListResponse(response, '加载单证预设失败'));
    },
  });
  const presets = presetsQuery.data ?? [];
  const total = presetsQuery.data?.length;
  const loading = presetsQuery.isFetching;

  useEffect(() => {
    if (total !== undefined) onTotalChange?.(total);
  }, [onTotalChange, total]);

  const refreshPresets = () =>
    queryClient.invalidateQueries({
      queryKey: ['partners', 'shipping-presets'],
    });

  const handleOpenAdd = (type: number) => {
    if (!partnerId) {
      message.info(
        `请先保存${roleLabel || '企业'}基本信息后再添加常用单证预设`,
      );
      return;
    }
    setCurrentType(type);
    setEditingPreset(undefined);
    form.resetFields();
    form.setFieldsValue({
      presetType: type,
      isDefault: false,
      enabled: true,
    });
    setModalOpen(true);
  };

  const handleOpenEdit = (preset: API.PartnerShippingPreset) => {
    const type = preset.presetType || 1;
    setCurrentType(type);
    setEditingPreset(preset);
    form.resetFields();
    form.setFieldsValue({
      presetType: type,
      title: preset.title,
      isDefault: preset.isDefault ?? false,
      sortOrder: preset.sortOrder ?? 0,
      remark: preset.remark,
      enabled: preset.enabled ?? false,

      // Party fields
      companyName: preset.party?.companyName,
      address: preset.party?.address,
      contactName: preset.party?.contactName,
      phone: preset.party?.phone,
      email: preset.party?.email,
      countryCode: preset.party?.countryCode || 'CN',
      taxIdentifier: preset.party?.taxIdentifier,

      // Text fields
      content: preset.text?.content,
      code: preset.text?.code,
    });
    setModalOpen(true);
  };

  const handleChange = async (
    preset: API.PartnerShippingPreset,
    change: { isDefault: boolean } | { enabled: boolean },
  ): Promise<false | undefined> => {
    if (!partnerId || !preset.id) return false;
    try {
      const response = await partnerServiceUpdatePartnerShippingPreset(
        { partnerId, id: preset.id },
        { partnerId, id: preset.id, ...change },
      );
      if (!isWriteResponse(response, true)) return false;
      message.success(
        'isDefault' in change
          ? change.isDefault
            ? '已设为本单位默认'
            : '已取消本单位默认'
          : change.enabled
            ? '已启用单证预设'
            : '已停用单证预设',
      );
      await refreshPresets();
    } catch (err) {
      message.error(getErrorMessage(err, '操作失败'));
      return false;
    }
    return undefined;
  };

  const handleUnlink = async (preset: API.PartnerShippingPreset) => {
    if (!partnerId || !preset.id) return false;
    try {
      const response = await partnerServiceUnlinkPartnerShippingPreset({
        partnerId,
        id: preset.id,
      });
      if (!isWriteResponse(response)) return false;
      message.success('已解除本单位关联');
      await refreshPresets();
    } catch (err) {
      message.error(getErrorMessage(err, '解除关联失败'));
      return false;
    }
    return undefined;
  };

  const handleSave = async (values: ShippingPresetFormValues) => {
    if (!partnerId) return false;
    try {
      const isParty = currentType <= 3;
      const payload: API.PartnerShippingPresetInput = {
        presetType: currentType,
        title: values.title?.trim(),
        isDefault: Boolean(values.isDefault),
        sortOrder: Number(values.sortOrder || 0),
        remark: values.remark?.trim(),
        enabled: values.enabled ?? !editingPreset,
      };

      if (isParty) {
        payload.party = {
          companyName: values.companyName?.trim(),
          address: values.address?.trim(),
          contactName: values.contactName?.trim(),
          phone: values.phone?.trim(),
          email: values.email?.trim(),
          countryCode: values.countryCode?.trim() || 'CN',
          taxIdentifier: values.taxIdentifier?.trim(),
        };
      } else {
        payload.text = {
          content: values.content?.trim(),
          code: values.code?.trim(),
        };
      }

      if (editingPreset?.id) {
        const writeResponse2 = await partnerServiceUpdatePartnerShippingPreset(
          { partnerId, id: editingPreset.id },
          {
            partnerId,
            id: editingPreset.id,
            preset: payload,
          },
        );
        if (!isWriteResponse(writeResponse2, true)) return false;
        message.success('常用单证预设已更新');
      } else {
        const writeResponse3 = await partnerServiceCreatePartnerShippingPreset(
          { partnerId },
          {
            partnerId,
            preset: payload,
          },
        );
        if (!isWriteResponse(writeResponse3, true)) return false;
        message.success('常用单证预设已添加');
      }
      setModalOpen(false);
      void refreshPresets();
      return true;
    } catch (err) {
      message.error(getErrorMessage(err, '保存失败'));
      return false;
    }
  };

  const filteredPresets = useMemo(() => {
    if (activeTab === 'all') return presets;
    const typeNum = Number(activeTab);
    return presets.filter((p) => p.presetType === typeNum);
  }, [presets, activeTab]);

  const isPartyForm =
    currentType <=
    PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_NOTIFY_PARTY;
  const currentPresetMeta = PRESET_TYPE_MAP.get(currentType);
  const currentTypeNum = Number(activeTab);
  const currentTabMeta = PRESET_TYPE_MAP.get(currentTypeNum);

  const tabExtraAction = canCreate ? (
    <Space size={8}>
      {activeTab === 'all' ? (
        <Dropdown
          menu={{
            items: PRESET_TYPES.map((t) => ({
              key: String(t.key),
              icon: t.icon,
              label: `新增${t.short}`,
              onClick: () => handleOpenAdd(t.key),
            })),
          }}
        >
          <Button type="primary" size="small" icon={<PlusOutlined />}>
            新增预设
          </Button>
        </Dropdown>
      ) : (
        <Button
          type="primary"
          size="small"
          icon={<PlusOutlined />}
          onClick={() => handleOpenAdd(currentTypeNum)}
        >
          新增{currentTabMeta?.short || '预设'}
        </Button>
      )}
    </Space>
  ) : undefined;

  return (
    <div>
      {presetsQuery.isError && (
        <Alert
          type="error"
          showIcon
          title="加载单证预设失败"
          description={getErrorMessage(presetsQuery.error, '请稍后重试')}
          action={
            <Button onClick={() => void presetsQuery.refetch()}>重试</Button>
          }
        />
      )}
      {/* Preset List / Card View with Tabs & Right-Aligned Add Action */}
      <Spin spinning={loading}>
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          size="small"
          tabBarExtraContent={tabExtraAction}
          items={[
            { key: 'all', label: `全部预设 (${presets.length})` },
            ...PRESET_TYPES.map((t) => ({
              key: String(t.key),
              label: `${t.short} (${presets.filter((p) => p.presetType === t.key).length})`,
            })),
          ]}
        />

        {filteredPresets.length === 0 && !presetsQuery.isError && !loading ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无常用单证预设，点击右上角按钮快捷录入"
            style={{ padding: '20px 0' }}
          />
        ) : (
          <Row gutter={[16, 16]}>
            {filteredPresets.map((preset) => {
              const presetType =
                preset.presetType ||
                PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_SHIPPER;
              const meta = PRESET_TYPE_MAP.get(presetType);
              const canEdit = !preset.shared || canEditShared;
              const enabled = preset.enabled === true;
              const isParty =
                presetType <=
                PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_NOTIFY_PARTY;
              return (
                <Col xs={24} sm={12} md={8} lg={6} key={preset.id}>
                  <Card
                    size="small"
                    style={{
                      height: '100%',
                      borderColor: preset.isDefault ? '#91caff' : '#e8e8e8',
                      borderRadius: 6,
                      backgroundColor: '#ffffff',
                      opacity: enabled ? undefined : 0.78,
                    }}
                    styles={{
                      body: {
                        height: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        padding: '12px 14px',
                        fontSize: 12,
                        lineHeight: '1.7',
                      },
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 8,
                        marginBottom: 6,
                      }}
                    >
                      <Space
                        size={6}
                        align="center"
                        wrap
                        style={{ flex: 1, minWidth: 0 }}
                      >
                        <Tag
                          color="blue"
                          style={{ fontSize: 11, padding: '0 4px', margin: 0 }}
                        >
                          {meta?.short}
                        </Tag>
                        <Text
                          strong
                          style={{
                            fontSize: 13,
                            color: '#262626',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {preset.title}
                        </Text>
                        {preset.shared && <Tag style={{ margin: 0 }}>共用</Tag>}
                        {!enabled && <Tag style={{ margin: 0 }}>已停用</Tag>}
                        {preset.isDefault && (
                          <Tag color="green" style={{ margin: 0 }}>
                            本单位默认
                          </Tag>
                        )}
                      </Space>
                      {canUpdate && canEdit && (
                        <Button
                          type="text"
                          size="small"
                          icon={<EditOutlined />}
                          style={{ ...compactActionStyle, flexShrink: 0 }}
                          onClick={() => handleOpenEdit(preset)}
                        >
                          编辑
                        </Button>
                      )}
                    </div>

                    <div style={{ flex: 1, color: '#595959' }}>
                      {isParty ? (
                        <>
                          {preset.party?.companyName && (
                            <div style={{ fontWeight: 500, color: '#262626' }}>
                              {preset.party.companyName}
                            </div>
                          )}
                          {preset.party?.address && (
                            <Paragraph
                              ellipsis={{ rows: 2 }}
                              style={{
                                margin: 0,
                                color: '#595959',
                                fontSize: 12,
                              }}
                            >
                              <span style={{ color: '#8c8c8c' }}>地址: </span>
                              {preset.party.address}
                            </Paragraph>
                          )}
                          {preset.party?.contactName && (
                            <div>
                              <span style={{ color: '#8c8c8c' }}>联系人: </span>
                              {preset.party.contactName}{' '}
                              {preset.party.phone && `(${preset.party.phone})`}
                            </div>
                          )}
                          {preset.party?.taxIdentifier && (
                            <div>
                              <span style={{ color: '#8c8c8c' }}>税号: </span>
                              <span style={{ fontFamily: 'monospace' }}>
                                {preset.party.taxIdentifier}
                              </span>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          {preset.text?.code && (
                            <div>
                              <span style={{ color: '#8c8c8c' }}>
                                编码/HS:{' '}
                              </span>
                              <span
                                style={{
                                  fontFamily: 'monospace',
                                  fontWeight: 600,
                                  color: '#1677ff',
                                }}
                              >
                                {preset.text.code}
                              </span>
                            </div>
                          )}
                          {preset.text?.content && (
                            <Paragraph
                              ellipsis={{ rows: 3 }}
                              style={{
                                margin: 0,
                                color: '#262626',
                                whiteSpace: 'pre-wrap',
                                fontSize: 12,
                              }}
                            >
                              {preset.text.content}
                            </Paragraph>
                          )}
                        </>
                      )}
                    </div>
                    {canUpdate && (
                      <div
                        style={{
                          borderTop: '1px solid #f1f5f9',
                          marginTop: 10,
                          paddingTop: 8,
                        }}
                      >
                        <Space size={4} wrap>
                          {canEdit && (
                            <AsyncPopconfirm
                              title={
                                enabled ? '停用单证预设？' : '启用单证预设？'
                              }
                              description={
                                enabled
                                  ? '停用后，所有关联单位的默认标记将被清除。'
                                  : '启用后，关联单位可重新设置默认标记。'
                              }
                              onConfirm={() =>
                                handleChange(preset, { enabled: !enabled })
                              }
                            >
                              <Button
                                type="text"
                                size="small"
                                style={compactActionStyle}
                              >
                                {enabled ? '停用' : '启用'}
                              </Button>
                            </AsyncPopconfirm>
                          )}
                          {(enabled || preset.isDefault) && (
                            <Button
                              type="text"
                              size="small"
                              style={compactActionStyle}
                              onClick={() =>
                                void handleChange(preset, {
                                  isDefault: !preset.isDefault,
                                })
                              }
                            >
                              {preset.isDefault
                                ? '取消本单位默认'
                                : '设为本单位默认'}
                            </Button>
                          )}
                          <AsyncPopconfirm
                            title="解除本单位关联？"
                            description="当前单位将移除此预设及其默认标记，其他关联单位可继续使用。"
                            onConfirm={() => handleUnlink(preset)}
                          >
                            <Button
                              type="text"
                              size="small"
                              style={compactActionStyle}
                            >
                              解除本单位关联
                            </Button>
                          </AsyncPopconfirm>
                        </Space>
                        {preset.shared && !canEditShared && (
                          <div style={{ marginTop: 4 }}>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                              编辑共用内容或启停需具备编辑资源备忘权限。
                            </Text>
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                </Col>
              );
            })}
          </Row>
        )}
      </Spin>

      {/* Preset Modal */}
      <GuardedModalForm
        guardIdentity={editingPreset?.id}
        title={
          editingPreset
            ? `编辑${editingPreset.shared ? '共用' : '常用'}${currentPresetMeta?.short || ''}`
            : `添加常用${currentPresetMeta?.short || ''}`
        }
        open={modalOpen}
        form={form}
        onOpenChange={setModalOpen}
        onFinish={handleSave}
        modalProps={{
          destroyOnHidden: true,
          mask: { closable: false },
          width: 580,
        }}
        layout="horizontal"
        labelAlign="right"
        labelCol={{ flex: '120px' }}
        wrapperCol={{ flex: 'auto' }}
        grid
      >
        {editingPreset?.shared && (
          <Col span={24}>
            <Alert
              type="warning"
              showIcon
              title="保存内容会影响所有关联单位。"
            />
          </Col>
        )}
        <Col span={24}>
          <ProFormText
            name="title"
            label="预设简称/标识"
            placeholder="例如：工厂出货抬头 / 常用HS-电子配件"
            rules={[{ required: true, message: '请输入预设简称' }]}
          />
        </Col>

        {isPartyForm ? (
          <>
            <Col span={24}>
              <ProFormText
                name="companyName"
                label="公司抬头 (EN/CN)"
                placeholder="提单/托运单制单英文公司全称"
                rules={[{ required: true, message: '请输入公司抬头' }]}
              />
            </Col>
            <Col span={24}>
              <ProFormTextArea
                name="address"
                label="单证地址"
                placeholder="请输入详细外文/单证地址（多行格式）"
                fieldProps={{ rows: 3 }}
                rules={[{ required: true, message: '请输入地址' }]}
              />
            </Col>
            <Col span={12}>
              <ProFormText
                name="contactName"
                label="联系人姓名"
                placeholder="联系人姓名"
              />
            </Col>
            <Col span={12}>
              <ProFormText
                name="phone"
                label="联系电话"
                placeholder="联系电话/传真"
              />
            </Col>
            <Col span={12}>
              <ProFormText
                name="email"
                label="电子邮箱"
                placeholder="通知/确认邮箱"
              />
            </Col>
            <Col span={12}>
              <ProFormText
                name="taxIdentifier"
                label="税号/注册号"
                placeholder="EIN / VAT / 税号"
              />
            </Col>
          </>
        ) : (
          <>
            {currentType ===
              PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_HS_CODE && (
              <Col span={24}>
                <ProFormText
                  name="code"
                  label="HS海关编码"
                  placeholder="例如：8471.30.0000"
                  rules={[{ required: true, message: '请输入海关编码' }]}
                />
              </Col>
            )}
            <Col span={24}>
              <ProFormTextArea
                name="content"
                label={
                  currentType ===
                  PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_MARKS
                    ? '唛头与件号'
                    : '英文详细品名'
                }
                placeholder={
                  currentType ===
                  PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_MARKS
                    ? 'N/M 或\nABC CO., LTD\nC/NO. 1-100\nMADE IN CHINA'
                    : 'AUTOMATIC DATA PROCESSING MACHINES AND UNITS THEREOF'
                }
                fieldProps={{ rows: 4 }}
                rules={[{ required: true, message: '请输入内容' }]}
              />
            </Col>
          </>
        )}

        <Col span={12}>
          <ProFormSwitch
            name="isDefault"
            label="设为默认带出"
            extra="仅设置当前往来单位的默认标记"
            fieldProps={{
              disabled: Boolean(editingPreset && !editingPreset.enabled),
            }}
          />
        </Col>
        <Col span={12}>
          <ProFormDigit
            name="sortOrder"
            label="排序权重"
            min={0}
            max={999}
            initialValue={0}
          />
        </Col>
        <Col span={24}>
          <CollapsibleNotesField
            name="remark"
            label="操作备注"
            placeholder="特殊操作要求或单证注意事项"
          />
        </Col>
      </GuardedModalForm>
    </div>
  );
}
