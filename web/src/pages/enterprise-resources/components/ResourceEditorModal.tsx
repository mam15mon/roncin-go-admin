import { DownOutlined, UploadOutlined } from '@ant-design/icons';
import type { FormInstance, UploadFile } from 'antd';
import {
  Button,
  Checkbox,
  Col,
  Dropdown,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Switch,
  Upload,
} from 'antd';
import type { MessageInstance } from 'antd/es/message/interface';
import type { RcFile } from 'antd/es/upload';
import type { Dispatch, SetStateAction } from 'react';
import { useEffect, useState } from 'react';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { CollapsibleNotesField, MODAL_SIZE } from '@/components/ui';
import { defaultSelectFilterOption } from '@/components/ui/searchable-select/utils';
import { PartnerQuickCreateSelect } from '@/features/partners';
import { useAsyncGuard } from '@/hooks/useAsyncGuard';
import { isRequestTimeoutError } from '@/requestErrorConfig';
import { enterpriseResourceServicePrepareEnterpriseResourceImageUpload } from '@/services/roncin/enterpriseResourceService';
import { LONG_REQUEST_TIMEOUT } from '@/utils/requestTimeout';
import {
  addressTypes,
  type EditorValues,
  imageChecksum,
  partyTypes,
  type ResourceTab,
  remarkTypes,
} from '../resourceConstants';

type ResourceEditorModalProps = {
  active: ResourceTab;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  editing?: API.EnterpriseResource;
  saving: boolean;
  form: FormInstance<EditorValues>;
  onSave: (values: EditorValues) => undefined | Promise<false | undefined>;
  imageFiles: UploadFile[];
  setImageFiles: Dispatch<SetStateAction<UploadFile[]>>;
  capabilities?: API.GetEnterpriseResourceCapabilitiesResponse;
  partnerOptions: { label: string; value: string }[];
  searchPartners: (keyword?: string) => void;
  countryOptions?: { label: string; value: string }[];
  countryLoading?: boolean;
  searchCountries?: (keyword?: string) => void;
  onPrefillFromPartner?: (
    partnerId: string,
    mode: 'fillEmpty' | 'overwrite',
  ) => Promise<void> | void;
  prefillingPartner?: boolean;
  assigneeOptions: { label: string; value: string }[];
  searchAssignees: (keyword?: string) => void;
  provinceOptions: { label: string; value: string }[];
  cityOptions: { label: string; value: string }[];
  districtOptions: { label: string; value: string }[];
  hasNoCities?: boolean;
  countryCode?: string;
  provinceCode?: string;
  cityCode?: string;
  message: MessageInstance;
};

const countryPlaceholder = '搜索国家/地区（支持中英文、代码、拼音）';

const sectionTitle = (title: string) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      fontWeight: 600,
      borderBottom: '1px solid #f0f0f0',
      paddingBottom: 8,
      marginBottom: 12,
    }}
  >
    <span style={{ width: 3, height: 14, background: '#1677ff' }} />
    {title}
  </div>
);

/** 企业资源新建 / 编辑弹窗：按资源类型渲染地址、备注、往来单位、图片分区表单。 */
export default function ResourceEditorModal({
  active,
  open,
  setOpen,
  editing,
  saving,
  form,
  onSave,
  imageFiles,
  setImageFiles,
  capabilities,
  partnerOptions,
  searchPartners,
  countryOptions,
  countryLoading,
  searchCountries,
  onPrefillFromPartner,
  prefillingPartner,
  assigneeOptions,
  searchAssignees,
  provinceOptions,
  cityOptions,
  districtOptions,
  hasNoCities,
  countryCode,
  provinceCode,
  cityCode,
  message,
}: ResourceEditorModalProps) {
  const editorIdentity = `${active.type}:${editing?.id ?? 'new'}`;
  const { markDirty } = useUnsavedChangesGuard({
    enabled: open,
    identity: editorIdentity,
  });
  const isAddress = active.type === 1;
  const isParty = partyTypes.has(active.type);
  const canPrefill = (isAddress || isParty) && Boolean(onPrefillFromPartner);
  const partnerIds =
    Form.useWatch('partnerIds', { form, preserve: true }) ?? [];
  const [createdPartnerLabels, setCreatedPartnerLabels] = useState<
    Record<string, string>
  >({});
  const { run: runPrefill, invalidate: invalidatePrefill } = useAsyncGuard();
  useEffect(() => invalidatePrefill, [open, editorIdentity, invalidatePrefill]);

  const clearAddressRegion = () => {
    form.setFieldsValue({
      provinceCode: undefined,
      cityCode: undefined,
      districtCode: undefined,
    });
  };

  const prefillPartner = async (
    partnerId: string,
    mode: 'fillEmpty' | 'overwrite',
  ) => {
    const previousValues = form.getFieldsValue(true);
    try {
      await runPrefill(
        async () => onPrefillFromPartner?.(partnerId, mode),
        () => {
          if (
            isAddress &&
            previousValues.countryCode === 'CN' &&
            form.getFieldValue('countryCode') !== 'CN'
          ) {
            clearAddressRegion();
          }
          if (
            mode === 'overwrite' &&
            Object.entries(form.getFieldsValue(true)).some(
              ([field, value]) =>
                value !== previousValues[field as keyof EditorValues],
            )
          ) {
            markDirty();
          }
        },
      );
    } catch {
      message.error('带入企业资料失败，请重试');
    }
  };

  const generateDisplayContent = () => {
    const {
      companyName,
      partyAddress,
      contactName,
      contactPhone,
      email,
      taxIdentifier,
      aeoCode,
    } = form.getFieldsValue();
    const displayContent = [
      companyName,
      partyAddress,
      contactName,
      contactPhone,
      email,
      taxIdentifier,
      aeoCode,
    ]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join('\n');
    form.setFieldValue('displayContent', displayContent);
    markDirty();
  };

  const countrySelectProps = {
    showSearch: {
      filterOption: false as const,
      onSearch: (value: string) => searchCountries?.(value),
    },
    onFocus: () => searchCountries?.(),
    loading: countryLoading,
    options: countryOptions,
    placeholder: countryPlaceholder,
  };
  const prefillButton = (
    <Button
      disabled={saving || partnerIds.length === 0}
      loading={prefillingPartner}
      onClick={
        partnerIds.length === 1
          ? () => void prefillPartner(partnerIds[0], 'overwrite')
          : undefined
      }
    >
      带入企业资料
      {partnerIds.length > 1 && <DownOutlined aria-hidden />}
    </Button>
  );

  return (
    <Modal
      title={editing ? `编辑${active.label}` : `新建${active.label}`}
      open={open}
      width={MODAL_SIZE.MD}
      styles={{
        body: { maxHeight: '72vh', overflowY: 'auto', paddingTop: 12 },
      }}
      confirmLoading={saving}
      onOk={() => form.submit()}
      onCancel={() => setOpen(false)}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        onValuesChange={markDirty}
        onFinish={onSave}
      >
        <Row gutter={12} align="bottom" wrap={false}>
          <Col flex="auto" style={{ minWidth: 0 }}>
            <Form.Item name="partnerIds" label="关联企业">
              <PartnerQuickCreateSelect<string[]>
                sessionIdentity={`resource:${editorIdentity}`}
                active={open}
                disabled={saving}
                createLabel="快捷新增关联企业"
                mode="multiple"
                showSearch={{
                  filterOption: false,
                  onSearch: (value) => void searchPartners(value),
                }}
                onFocus={() => void searchPartners()}
                onCreated={({ value, label }) => {
                  if (canPrefill) {
                    setCreatedPartnerLabels((labels) => ({
                      ...labels,
                      [value]: label,
                    }));
                  }
                }}
                onChange={(nextPartnerIds) => {
                  if (!open || editing || !canPrefill) return;
                  const added = nextPartnerIds.findLast(
                    (id) => !partnerIds.includes(id),
                  );
                  if (added) void prefillPartner(added, 'fillEmpty');
                }}
                options={partnerOptions}
                placeholder="搜索关联企业，可留空保存为独立资源"
              />
            </Form.Item>
          </Col>
          {canPrefill && (
            <Col flex="none">
              <Form.Item>
                {partnerIds.length > 1 ? (
                  <Dropdown
                    trigger={['click']}
                    disabled={saving || prefillingPartner}
                    menu={{
                      items: partnerIds.map((id) => ({
                        key: id,
                        label:
                          createdPartnerLabels[id] ??
                          partnerOptions.find(({ value }) => value === id)
                            ?.label ??
                          id,
                      })),
                      onClick: ({ key }) =>
                        void prefillPartner(key, 'overwrite'),
                    }}
                  >
                    {prefillButton}
                  </Dropdown>
                ) : (
                  prefillButton
                )}
              </Form.Item>
            </Col>
          )}
        </Row>
        {sectionTitle('基础信息')}
        <Form.Item name="sortOrder" hidden>
          <input type="hidden" />
        </Form.Item>
        <Row gutter={16}>
          <Col span={18}>
            <Form.Item
              name="shortName"
              label="简称/名称"
              rules={[
                {
                  required: true,
                  whitespace: true,
                  message: '请输入简称或名称',
                },
              ]}
            >
              <Input
                style={{ width: '100%' }}
                maxLength={200}
                placeholder="请输入简称或名称"
              />
            </Form.Item>
          </Col>
          <Col span={6}>
            <Form.Item name="enabled" label="启用状态" valuePropName="checked">
              <Switch />
            </Form.Item>
          </Col>
        </Row>
        {isAddress && (
          <>
            {sectionTitle('地址与联系信息')}
            <Row gutter={16}>
              <Col span={8}>
                <Form.Item name="contactName" label="联系人">
                  <Input style={{ width: '100%' }} placeholder="请输入联系人" />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="contactPhone" label="联系电话">
                  <Input
                    style={{ width: '100%' }}
                    placeholder="请输入联系电话"
                  />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item
                  name="countryCode"
                  label="国家/地区"
                  rules={[{ required: true, message: '请选择国家/地区' }]}
                >
                  <Select
                    {...countrySelectProps}
                    onChange={(value) => {
                      if (value !== 'CN') clearAddressRegion();
                    }}
                  />
                </Form.Item>
              </Col>
            </Row>
            {countryCode === 'CN' && (
              <Row gutter={16}>
                <Col span={8}>
                  <Form.Item name="provinceCode" label="省">
                    <Select
                      style={{ width: '100%' }}
                      allowClear
                      showSearch={{ filterOption: defaultSelectFilterOption }}
                      options={provinceOptions}
                      placeholder="请选择省份"
                      onChange={() =>
                        form.setFieldsValue({
                          cityCode: undefined,
                          districtCode: undefined,
                        })
                      }
                    />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item name="cityCode" label="市">
                    <Select
                      style={{ width: '100%' }}
                      allowClear
                      showSearch={{ filterOption: defaultSelectFilterOption }}
                      disabled={!provinceCode || hasNoCities}
                      options={cityOptions}
                      placeholder={
                        hasNoCities ? '直辖市无需选择' : '请选择城市'
                      }
                      onChange={() =>
                        form.setFieldValue('districtCode', undefined)
                      }
                    />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item name="districtCode" label="区县">
                    <Select
                      style={{ width: '100%' }}
                      allowClear
                      showSearch={{ filterOption: defaultSelectFilterOption }}
                      disabled={!cityCode && !hasNoCities}
                      options={districtOptions}
                      placeholder="请选择区县"
                    />
                  </Form.Item>
                </Col>
              </Row>
            )}
            <Form.Item
              name="addressDetail"
              label="详细地址"
              rules={[
                { required: true, whitespace: true, message: '请输入详细地址' },
              ]}
            >
              <Input.TextArea
                rows={3}
                maxLength={1000}
                placeholder="请输入详细地址"
              />
            </Form.Item>
            {sectionTitle('分类与协作')}
            <Form.Item name="addressTypes" label="地址类型">
              <Checkbox.Group options={addressTypes} />
            </Form.Item>
            <Form.Item name="assigneeIds" label="关联人员">
              <Select
                style={{ width: '100%' }}
                mode="multiple"
                showSearch={{
                  filterOption: false,
                  onSearch: (value) => void searchAssignees(value),
                }}
                onFocus={() => void searchAssignees()}
                options={assigneeOptions}
                placeholder="搜索当前组织人员"
              />
            </Form.Item>
            <CollapsibleNotesField
              name="addressRemark"
              label="备注"
              placeholder="请输入备注"
              maxLength={500}
            />
          </>
        )}
        {active.type === 2 && (
          <>
            {sectionTitle('备注内容')}
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  name="remarkType"
                  label="备注类型"
                  rules={[{ required: true, message: '请选择备注类型' }]}
                >
                  <Select
                    style={{ width: '100%' }}
                    options={remarkTypes}
                    placeholder="请选择备注类型"
                  />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item
              name="content"
              label="备注内容"
              rules={[
                { required: true, whitespace: true, message: '请输入备注内容' },
              ]}
            >
              <Input.TextArea
                rows={8}
                maxLength={4000}
                showCount
                placeholder="请输入备注内容"
              />
            </Form.Item>
          </>
        )}
        {isParty && (
          <>
            {sectionTitle('主体资料')}
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  name="companyName"
                  label="企业/单证主体名称"
                  rules={[
                    {
                      required: true,
                      whitespace: true,
                      message: '请输入企业或单证主体名称',
                    },
                  ]}
                >
                  <Input
                    style={{ width: '100%' }}
                    placeholder="请输入企业或单证主体名称"
                    onBlur={(event) => {
                      const name = event.currentTarget.value.trim();
                      if (
                        open &&
                        !editing &&
                        name &&
                        !form.getFieldValue('shortName')?.trim()
                      ) {
                        form.setFieldValue('shortName', name);
                        markDirty();
                      }
                    }}
                  />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item name="businessCode" label="企业代码">
                  <Input
                    style={{ width: '100%' }}
                    placeholder="请输入企业代码"
                  />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item
                  name="countryCode"
                  label="国家/地区"
                  rules={[{ required: true, message: '请选择国家/地区' }]}
                >
                  <Select {...countrySelectProps} />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="partyAddress" label="企业地址">
              <Input.TextArea rows={3} placeholder="请输入企业地址" />
            </Form.Item>
            <Row gutter={16}>
              <Col span={8}>
                <Form.Item name="contactName" label="联系人">
                  <Input style={{ width: '100%' }} placeholder="请输入联系人" />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="contactPhone" label="电话">
                  <Input
                    style={{ width: '100%' }}
                    placeholder="请输入联系电话"
                  />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="email" label="邮箱">
                  <Input
                    style={{ width: '100%' }}
                    placeholder="请输入邮箱地址"
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={16}>
              <Col span={8}>
                <Form.Item name="taxIdentifier" label="税号">
                  <Input style={{ width: '100%' }} placeholder="请输入税号" />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="aeoCode" label="AEO 代码">
                  <Input
                    style={{ width: '100%' }}
                    placeholder="请输入 AEO 代码"
                  />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item
                  name="customDisplay"
                  label="自定义单证展示文本"
                  tooltip="开启后可自定义提单/单证打印格式"
                  valuePropName="checked"
                >
                  <Switch />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item
              noStyle
              shouldUpdate={(previous, current) =>
                previous.customDisplay !== current.customDisplay
              }
            >
              {({ getFieldValue }) =>
                getFieldValue('customDisplay') && (
                  <Form.Item
                    name="displayContent"
                    label={
                      <>
                        单证展示内容
                        <Button
                          type="link"
                          size="small"
                          onClick={generateDisplayContent}
                        >
                          按上方资料一键生成
                        </Button>
                      </>
                    }
                  >
                    <Input.TextArea
                      aria-label="单证展示内容"
                      rows={5}
                      maxLength={4000}
                      placeholder="请输入提单或单证打印时显示的内容"
                    />
                  </Form.Item>
                )
              }
            </Form.Item>
            <CollapsibleNotesField
              name="partyRemark"
              label="内部备注"
              placeholder="请输入内部备注"
            />
          </>
        )}
        {active.type === 3 && (
          <>
            {sectionTitle('图片上传')}
            <Form.Item label="图片" required>
              <Upload.Dragger
                accept="image/jpeg,image/png,image/bmp,image/gif"
                maxCount={1}
                fileList={imageFiles}
                beforeUpload={(file) => {
                  if (file.size > Number(capabilities?.imageMaxFileSize)) {
                    message.error(
                      `图片不能超过 ${Number(capabilities?.imageMaxFileSize) / 1024 / 1024} MiB`,
                    );
                    return Upload.LIST_IGNORE;
                  }
                  return true;
                }}
                customRequest={async ({ file, onError, onSuccess }) => {
                  try {
                    const source = file as RcFile;
                    const checksum = await imageChecksum(source);
                    const prepared =
                      await enterpriseResourceServicePrepareEnterpriseResourceImageUpload(
                        {
                          fileName: source.name,
                          mimeType: source.type,
                          fileSize: String(source.size),
                          checksum,
                        },
                      );
                    if (!prepared.uploadUrl || !prepared.objectKey)
                      throw new Error('未获得上传凭证');
                    const response = await fetch(prepared.uploadUrl, {
                      method: 'PUT',
                      headers: prepared.headers,
                      body: source,
                      signal: AbortSignal.timeout(LONG_REQUEST_TIMEOUT),
                    });
                    if (!response.ok)
                      throw new Error(`对象存储上传失败：${response.status}`);
                    const uploadResponse = {
                      objectKey: prepared.objectKey,
                      checksum,
                    };
                    setImageFiles([
                      {
                        uid: source.uid,
                        name: source.name,
                        status: 'done',
                        originFileObj: source,
                        response: uploadResponse,
                      },
                    ]);
                    onSuccess?.(uploadResponse);
                  } catch (error) {
                    onError?.(error as Error);
                    message.error(
                      isRequestTimeoutError(error)
                        ? '图片上传超时，请确认文件状态后重试'
                        : error instanceof Error
                          ? error.message
                          : '图片上传失败',
                    );
                  }
                }}
                onChange={({ fileList }) => {
                  markDirty();
                  setImageFiles(fileList);
                }}
                onRemove={() => {
                  markDirty();
                  setImageFiles([]);
                  return true;
                }}
              >
                <p className="ant-upload-drag-icon">
                  <UploadOutlined />
                </p>
                <p className="ant-upload-text">点击或拖拽图片上传</p>
                <p className="ant-upload-hint">
                  支持 JPG、PNG、BMP、GIF，最大{' '}
                  {Number(capabilities?.imageMaxFileSize) / 1024 / 1024} MiB
                </p>
              </Upload.Dragger>
            </Form.Item>
          </>
        )}
      </Form>
    </Modal>
  );
}
