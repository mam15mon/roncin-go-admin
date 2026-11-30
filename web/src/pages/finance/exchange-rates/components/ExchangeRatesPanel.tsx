import {
  CloudSyncOutlined,
  DownloadOutlined,
  EditOutlined,
  PlusOutlined,
  StopOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProFormDatePicker, ProFormText } from '@ant-design/pro-components';
import { paginationSizeChanger } from '@root/config/pagination';
import { useQuery } from '@tanstack/react-query';
import { App, Button, Card, Form, Space, Tag, Tooltip } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import React, { useRef, useState } from 'react';
import { useAccess } from '@/app/access';
import {
  AsyncPopconfirm,
  GuardedModalForm,
  ProFormSearchableSelect,
  ResponsiveProTable as ProTable,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { currencyQueryOptions } from '@/features/master-data/currencies';
import {
  exchangeRateServiceCreateExchangeRateSetting,
  exchangeRateServiceDisableExchangeRateSetting,
  exchangeRateServiceListExchangeRateSettings,
  exchangeRateServiceUpdateExchangeRateSetting,
} from '@/services/roncin/exchangeRateService';
import {
  ensureListResponse,
  isWriteResponse,
  toTableRequest,
} from '@/utils/api';
import { isPositiveExactDecimal } from '@/utils/decimal';
import { trimDecimal } from '@/utils/format';
import { ExchangeRateImportModal } from './ExchangeRateImportModal';
import { ExchangeRateSyncModal } from './ExchangeRateSyncModal';
import { exchangeRateWeekRange } from './exchangeRateBusinessDate';
import { downloadExchangeRateImportTemplate } from './exchangeRateTemplate';

const exchangeRatePattern = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/;

type ExchangeRateFormValues = {
  fromCurrency: string;
  toCurrency: string;
  effectiveFrom: string | Dayjs;
  arRate: string;
  apRate: string;
  rate?: string;
};

export const rateRule =
  (label: string, required: boolean) => async (_: unknown, value?: string) => {
    if (!value) {
      if (required) throw new Error(`请输入${label}`);
      return;
    }
    if (
      !isPositiveExactDecimal(value, exchangeRatePattern) ||
      Number(value) <= 0
    ) {
      throw new Error(`${label}必须大于 0，最多 10 位整数、4 位小数`);
    }
  };

export function ExchangeRatesPanel() {
  const access = useAccess();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [form] = Form.useForm<ExchangeRateFormValues>();
  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [editing, setEditing] = useState<API.ExchangeRateSetting>();
  const [baseCurrency, setBaseCurrency] = useState('');
  const currencyQuery = useQuery(currencyQueryOptions());
  const currencies = currencyQuery.data ?? [];

  const openCreate = () => {
    setEditing(undefined);
    form.resetFields();
    form.setFieldsValue({
      toCurrency: baseCurrency,
      effectiveFrom: dayjs(),
    });
    setModalOpen(true);
  };

  const openEdit = (record: API.ExchangeRateSetting) => {
    setEditing(record);
    form.setFieldsValue({
      fromCurrency: record.fromCurrency,
      toCurrency: record.toCurrency,
      effectiveFrom: record.effectiveFrom
        ? dayjs(record.effectiveFrom)
        : undefined,
      arRate: trimDecimal(record.arRate),
      apRate: trimDecimal(record.apRate),
      rate: trimDecimal(record.rate),
    });
    setModalOpen(true);
  };

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      await downloadExchangeRateImportTemplate(message);
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const columns: ProColumns<API.ExchangeRateSetting>[] = [
    {
      title: '序号',
      dataIndex: 'index',
      valueType: 'index',
      width: 55,
      align: 'center',
    },
    {
      title: '币种对',
      dataIndex: 'fromCurrency',
      width: 220,
      render: (_, record) => {
        const from = currencies.find((c) => c.code === record.fromCurrency);
        const to = currencies.find((c) => c.code === record.toCurrency);
        const fromLabel = from?.name
          ? `${record.fromCurrency} (${from.name})`
          : record.fromCurrency;
        const toLabel = to?.name
          ? `${record.toCurrency} (${to.name})`
          : record.toCurrency;
        return `${fromLabel} → ${toLabel}`;
      },
    },
    {
      title: '应收汇率（现汇买入价）',
      dataIndex: 'arRate',
      align: 'right',
      width: 150,
      render: (_, record) => (
        <span style={{ fontWeight: 600, color: '#1677ff' }}>
          {trimDecimal(record.arRate)}
        </span>
      ),
    },
    {
      title: '应付汇率（现汇卖出价）',
      dataIndex: 'apRate',
      align: 'right',
      width: 150,
      render: (_, record) => (
        <span style={{ fontWeight: 600, color: '#52c41a' }}>
          {trimDecimal(record.apRate)}
        </span>
      ),
    },
    {
      title: '基准汇率',
      dataIndex: 'rate',
      align: 'right',
      width: 110,
      render: (_, record) => (
        <Tooltip title="中行折算价口径，内部审计与报表基准">
          <span style={{ color: '#8c8c8c' }}>{trimDecimal(record.rate)}</span>
        </Tooltip>
      ),
    },
    {
      title: '生效周',
      dataIndex: 'effectiveFrom',
      width: 200,
      render: (_, record) =>
        exchangeRateWeekRange(record.effectiveFrom, record.effectiveTo),
    },
    {
      title: '状态',
      dataIndex: 'isActive',
      width: 80,
      render: (_, record) =>
        record.isActive ? <Tag color="green">启用</Tag> : <Tag>停用</Tag>,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 150,
      render: (_, record) => {
        const canEdit = record.isActive && access.canUpdateExchangeRates;
        const canDisable = record.isActive && access.canDisableExchangeRates;
        return (
          <Space size="small">
            {canEdit && (
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                onClick={() => openEdit(record)}
              >
                编辑
              </Button>
            )}
            {canDisable && (
              <AsyncPopconfirm
                title="确定停用该汇率设置？"
                onConfirm={async (): Promise<false | undefined> => {
                  if (!record.id) return false;
                  const writeResponse1 =
                    await exchangeRateServiceDisableExchangeRateSetting(
                      { id: record.id },
                      { id: record.id },
                    );
                  if (!isWriteResponse(writeResponse1)) return false;
                  message.success('汇率已停用');
                  actionRef.current?.reload();

                  return undefined;
                }}
              >
                <Button type="link" danger size="small" icon={<StopOutlined />}>
                  停用
                </Button>
              </AsyncPopconfirm>
            )}
          </Space>
        );
      },
    },
  ];

  const currencyOptions = currencies
    .filter((c) => c.enabled !== false)
    .map((c) => ({
      label:
        `${c.code} - ${c.name || ''} ${c.symbol ? `(${c.symbol})` : ''}`.trim(),
      value: c.code ?? '',
    }));

  const initialValues: Partial<ExchangeRateFormValues> = editing
    ? {
        fromCurrency: editing.fromCurrency,
        toCurrency: editing.toCurrency,
        effectiveFrom: editing.effectiveFrom
          ? dayjs(editing.effectiveFrom)
          : undefined,
        arRate: trimDecimal(editing.arRate),
        apRate: trimDecimal(editing.apRate),
        rate: trimDecimal(editing.rate),
      }
    : { toCurrency: baseCurrency, effectiveFrom: dayjs() };

  const columnSettings = useColumnSettings<ProColumns<API.ExchangeRateSetting>>(
    {
      tableKey: 'finance:exchange-rates',
      columns,
      structuralKeys: ['index'],
    },
  );

  return (
    <Card
      variant="borderless"
      style={{
        borderRadius: 8,
        border: '1px solid #f0f0f0',
        backgroundColor: '#ffffff',
      }}
      styles={{ body: { padding: '12px 16px' } }}
    >
      <ProTable<API.ExchangeRateSetting>
        actionRef={actionRef}
        rowKey="id"
        columns={columnSettings.columns}
        search={false}
        pagination={{
          defaultPageSize: 20,
          showSizeChanger: paginationSizeChanger,
          pageSizeOptions: ['10', '20', '50', '100', '200'],
          showTotal: (total) => `共 ${total} 条`,
        }}
        cardProps={false}
        tableAlertRender={false}
        tableAlertOptionRender={false}
        options={{ reload: true, density: true, setting: false }}
        request={async (params) => {
          const rateResponse = ensureListResponse(
            await exchangeRateServiceListExchangeRateSettings({
              page: params.current,
              pageSize: params.pageSize,
            }),
            '汇率列表加载失败',
          );
          setBaseCurrency(rateResponse.baseCurrency ?? '');
          return toTableRequest(rateResponse);
        }}
        toolBarRender={() => [
          columnSettings.entry,
          ...(access.canCreateExchangeRates
            ? [
                <Tooltip
                  key="sync-tip"
                  title={
                    baseCurrency === 'CNY'
                      ? '抓取中国银行现汇买卖价，一键维护本周（或预设下周）汇率'
                      : `按本币 ${baseCurrency} 抓取国际直盘或中行交叉盘牌价`
                  }
                >
                  <Button
                    key="sync"
                    type="primary"
                    ghost
                    icon={<CloudSyncOutlined />}
                    onClick={() => setSyncModalOpen(true)}
                  >
                    {baseCurrency === 'CNY'
                      ? '从中国银行同步周汇率'
                      : '一键同步周汇率'}
                  </Button>
                </Tooltip>,
              ]
            : []),
          <Button
            key="download-template"
            icon={<DownloadOutlined />}
            loading={downloadingTemplate}
            onClick={handleDownloadTemplate}
          >
            下载模板
          </Button>,
          ...(access.canCreateExchangeRates
            ? [
                <Button
                  key="import"
                  icon={<UploadOutlined />}
                  onClick={() => setImportModalOpen(true)}
                >
                  批量导入
                </Button>,
              ]
            : []),
          ...(access.canCreateExchangeRates
            ? [
                <Button
                  key="create"
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={openCreate}
                >
                  新建汇率
                </Button>,
              ]
            : []),
        ]}
      />

      <GuardedModalForm<ExchangeRateFormValues>
        guardIdentity={editing?.id}
        title={editing ? '编辑汇率' : '新建汇率'}
        open={modalOpen}
        initialValues={initialValues}
        layout="horizontal"
        labelAlign="right"
        labelCol={{ flex: '150px' }}
        wrapperCol={{ flex: 'auto' }}
        form={form}
        modalProps={{
          destroyOnHidden: true,
          onCancel: () => setModalOpen(false),
          width: 620,
        }}
        onOpenChange={(visible) => {
          setModalOpen(visible);
          if (!visible) setEditing(undefined);
        }}
        onFinish={async (values) => {
          const effectiveFrom = dayjs(values.effectiveFrom).format(
            'YYYY-MM-DDTHH:mm:ssZ',
          );
          if (
            values.arRate &&
            values.apRate &&
            !isPositiveExactDecimal(values.arRate, exchangeRatePattern)
          ) {
            message.error('应收汇率格式不正确');
            return false;
          }
          const input = {
            fromCurrency: values.fromCurrency.trim().toUpperCase(),
            toCurrency: values.toCurrency.trim().toUpperCase(),
            effectiveFrom,
            arRate: values.arRate,
            apRate: values.apRate,
            rate: values.rate,
          };
          if (editing?.id) {
            const writeResponse2 =
              await exchangeRateServiceUpdateExchangeRateSetting(
                { id: editing.id },
                { id: editing.id, ...input },
              );
            if (!isWriteResponse(writeResponse2, true)) return false;
            message.success('汇率更新成功');
          } else {
            const writeResponse3 =
              await exchangeRateServiceCreateExchangeRateSetting(input);
            if (!isWriteResponse(writeResponse3, true)) return false;
            message.success('汇率创建成功');
          }
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormSearchableSelect
          name="fromCurrency"
          label="原币"
          showSearch
          options={currencyOptions}
          placeholder="请选择原币币种（支持代码/名称搜索）"
          rules={[
            { required: true, message: '请选择原币币种' },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (value && value === getFieldValue('toCurrency')) {
                  return Promise.reject(new Error('原币不能与目标本币相同'));
                }
                return Promise.resolve();
              },
            }),
          ]}
        />
        <ProFormSearchableSelect
          name="toCurrency"
          label="本币"
          showSearch
          disabled
          options={
            currencyOptions.length > 0
              ? currencyOptions
              : [{ label: baseCurrency, value: baseCurrency }]
          }
          placeholder="请选择本币币种"
          rules={[
            { required: true, message: '请选择本币币种' },
            () => ({
              validator(_, value) {
                if (value && baseCurrency && value !== baseCurrency) {
                  return Promise.reject(
                    new Error(
                      `当前组织本币为 ${baseCurrency}，本币必须与组织本币一致`,
                    ),
                  );
                }
                return Promise.resolve();
              },
            }),
          ]}
        />
        <ProFormDatePicker
          name="effectiveFrom"
          label="生效周"
          extra="任选目标自然周内日期，保存后按该自然周（周一至周日）生效"
          rules={[{ required: true, message: '请选择生效周' }]}
          fieldProps={{ style: { width: '100%' } }}
        />
        <ProFormText
          name="arRate"
          label="应收汇率"
          extra="现汇买入价：客户账单（AR）折本币收款使用"
          rules={[
            { required: true, message: '请输入应收汇率' },
            { validator: rateRule('应收汇率', true) },
          ]}
        />
        <ProFormText
          name="apRate"
          label="应付汇率"
          extra="现汇卖出价：供应商账单（AP）折本币付款使用"
          rules={[
            { required: true, message: '请输入应付汇率' },
            { validator: rateRule('应付汇率', true) },
          ]}
        />
        <ProFormText
          name="rate"
          label="基准汇率"
          extra="中行折算价口径（可空），缺省按应收/应付中间价记录"
          rules={[{ validator: rateRule('基准汇率', false) }]}
        />
      </GuardedModalForm>

      <ExchangeRateImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onSuccess={() => actionRef.current?.reload()}
      />

      <ExchangeRateSyncModal
        open={syncModalOpen}
        baseCurrency={baseCurrency}
        onClose={() => setSyncModalOpen(false)}
        onSuccess={() => actionRef.current?.reload()}
      />
    </Card>
  );
}

export default ExchangeRatesPanel;
