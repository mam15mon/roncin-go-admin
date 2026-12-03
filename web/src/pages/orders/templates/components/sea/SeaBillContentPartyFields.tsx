import { DownloadOutlined } from '@ant-design/icons';
import { ProFormTextArea } from '@ant-design/pro-components';
import { Button, Form, Segmented, Space, Tag } from 'antd';
import { useState } from 'react';
import { FormRow } from '@/components/ui';
import { useSeaBillContentPartyImport } from './SeaBillContentPartyImport';

export function SeaBillContentPartyFields({
  namePathPrefix,
  disabled,
}: {
  namePathPrefix: (string | number)[];
  disabled: boolean;
}) {
  const form = Form.useFormInstance();
  const [notifyTab, setNotifyTab] = useState<'notify' | 'secondNotify'>(
    'notify',
  );

  const {
    importingShipper,
    importingAgent,
    handleImportShipperFromCustomer,
    handleImportForeignAgent,
  } = useSeaBillContentPartyImport(form, namePathPrefix);
  const secondNotifyValue = Form.useWatch(
    [...namePathPrefix, 'secondNotifyPartyText'],
    form,
  );
  const hasSecondNotify = Boolean(
    secondNotifyValue && String(secondNotifyValue).trim(),
  );

  return (
    <FormRow cols={2}>
      <div style={{ minWidth: 0 }}>
        <div
          className="roncin-sea-bill-heading"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            // 窄列下操作按钮换行，避免压到相邻列标题。
            flexWrap: 'wrap',
            gap: 6,
            marginBottom: 6,
            minHeight: 24,
          }}
        >
          <span
            style={{
              fontSize: 13,
              fontWeight: 500,
              color: 'rgba(0, 0, 0, 0.88)',
            }}
          >
            发货人 (Shipper)
          </span>
          {!disabled && (
            <Button
              type="link"
              size="small"
              icon={<DownloadOutlined />}
              loading={importingShipper}
              onClick={handleImportShipperFromCustomer}
              tabIndex={-1}
              style={{
                padding: 0,
                height: 'auto',
                fontSize: 12,
                fontWeight: 'normal',
              }}
            >
              从委托客户带入
            </Button>
          )}
        </div>
        <ProFormTextArea
          name={[...namePathPrefix, 'shipperText']}
          placeholder="请输入发货人英文名称与详细地址"
          disabled={disabled || undefined}
          fieldProps={{ autoSize: { minRows: 4, maxRows: 10 } }}
          noStyle
        />
      </div>
      <div style={{ minWidth: 0 }}>
        <div
          className="roncin-sea-bill-heading"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            // 窄列下操作按钮换行，避免压到相邻列标题。
            flexWrap: 'wrap',
            gap: 6,
            marginBottom: 6,
            minHeight: 24,
          }}
        >
          <span
            style={{
              fontSize: 13,
              fontWeight: 500,
              color: 'rgba(0, 0, 0, 0.88)',
            }}
          >
            收货人 (Consignee)
          </span>
          {!disabled && (
            <Space size={4}>
              <Tag
                style={{
                  cursor: 'pointer',
                  userSelect: 'none',
                  margin: 0,
                  fontSize: 11,
                  padding: '0 4px',
                }}
                onClick={() =>
                  form?.setFieldValue(
                    [...namePathPrefix, 'consigneeText'],
                    'TO ORDER',
                  )
                }
              >
                + TO ORDER
              </Tag>
              <Tag
                style={{
                  cursor: 'pointer',
                  userSelect: 'none',
                  margin: 0,
                  fontSize: 11,
                  padding: '0 4px',
                }}
                onClick={() =>
                  form?.setFieldValue(
                    [...namePathPrefix, 'consigneeText'],
                    'TO ORDER OF SHIPPER',
                  )
                }
              >
                + TO ORDER OF SHIPPER
              </Tag>
            </Space>
          )}
        </div>
        <ProFormTextArea
          name={[...namePathPrefix, 'consigneeText']}
          placeholder="请输入收货人名称与地址 (TO ORDER 或具体收货人)"
          disabled={disabled || undefined}
          fieldProps={{ autoSize: { minRows: 4, maxRows: 10 } }}
          noStyle
        />
      </div>

      {/* 通知人与第二通知人 Tab 切换 */}
      <div style={{ minWidth: 0 }}>
        <div
          className="roncin-sea-bill-heading"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            // 窄列下操作按钮换行，避免压到相邻列标题。
            flexWrap: 'wrap',
            gap: 6,
            marginBottom: 6,
            minHeight: 24,
          }}
        >
          <Segmented
            classNames={{
              root: 'roncin-sea-notify-tabs',
              label: 'roncin-sea-notify-tab-label',
              item: 'roncin-sea-notify-tab-item',
            }}
            size="small"
            value={notifyTab}
            onChange={(val) => setNotifyTab(val as 'notify' | 'secondNotify')}
            options={[
              {
                value: 'notify',
                label: '通知人 (Notify Party)',
              },
              {
                value: 'secondNotify',
                label: (
                  <Space size={4} className="roncin-sea-notify-tab-content">
                    <span>第二通知人 (Second Notify Party)</span>
                    {hasSecondNotify ? (
                      <Tag
                        color="blue"
                        variant="filled"
                        style={{
                          margin: 0,
                          fontSize: 10,
                          lineHeight: '16px',
                          padding: '0 4px',
                        }}
                      >
                        已填写
                      </Tag>
                    ) : null}
                  </Space>
                ),
              },
            ]}
          />
          {!disabled && notifyTab === 'notify' && (
            <Tag
              style={{
                cursor: 'pointer',
                userSelect: 'none',
                margin: 0,
                fontSize: 11,
                padding: '0 4px',
              }}
              onClick={() =>
                form?.setFieldValue(
                  [...namePathPrefix, 'notifyPartyText'],
                  'SAME AS CONSIGNEE',
                )
              }
            >
              + SAME AS CONSIGNEE
            </Tag>
          )}
        </div>
        {notifyTab === 'notify' ? (
          <ProFormTextArea
            name={[...namePathPrefix, 'notifyPartyText']}
            placeholder="请输入通知人名称与详细地址 (例如：SAME AS CONSIGNEE)"
            disabled={disabled || undefined}
            fieldProps={{ autoSize: { minRows: 4, maxRows: 10 } }}
            noStyle
          />
        ) : (
          <ProFormTextArea
            name={[...namePathPrefix, 'secondNotifyPartyText']}
            placeholder="请输入第二通知人名称与详细地址 (选填，多数提单无需填写)"
            disabled={disabled || undefined}
            fieldProps={{ autoSize: { minRows: 4, maxRows: 10 } }}
            noStyle
          />
        )}
      </div>

      {/* 外国代理 (Foreign Agent) */}
      <div style={{ minWidth: 0 }}>
        <div
          className="roncin-sea-bill-heading"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            // 窄列下操作按钮换行，避免压到相邻列标题。
            flexWrap: 'wrap',
            gap: 6,
            marginBottom: 6,
            minHeight: 24,
          }}
        >
          <span
            style={{
              fontSize: 13,
              fontWeight: 500,
              color: 'rgba(0, 0, 0, 0.88)',
            }}
          >
            外国代理 (Foreign Agent)
          </span>
          {!disabled && (
            <Button
              type="link"
              size="small"
              icon={<DownloadOutlined />}
              loading={importingAgent}
              onClick={handleImportForeignAgent}
              tabIndex={-1}
              style={{
                padding: 0,
                height: 'auto',
                fontSize: 12,
                fontWeight: 'normal',
              }}
            >
              从国外代理带入
            </Button>
          )}
        </div>
        <ProFormTextArea
          name={[...namePathPrefix, 'foreignAgentText']}
          placeholder="请输入目的港/国外代理名称、地址与联系方式"
          disabled={disabled || undefined}
          fieldProps={{ autoSize: { minRows: 4, maxRows: 10 } }}
          noStyle
        />
      </div>
    </FormRow>
  );
}
