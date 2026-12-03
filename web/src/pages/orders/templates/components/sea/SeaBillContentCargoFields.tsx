import { DownloadOutlined } from '@ant-design/icons';
import { ProFormTextArea } from '@ant-design/pro-components';
import { App, Button, Checkbox, Form, Space, Tag } from 'antd';
import { FormRow } from '@/components/ui';

export function SeaBillContentCargoFields({
  namePathPrefix,
  disabled,
}: {
  namePathPrefix: (string | number)[];
  disabled: boolean;
}) {
  const form = Form.useFormInstance();
  const { message } = App.useApp();

  const handleImportFromCargoInfo = () => {
    if (!form) return;
    const goodsDescription = form.getFieldValue('goodsDescription');
    const totalPackages = form.getFieldValue('totalPackages');
    const totalPackageUnit = form.getFieldValue('totalPackageUnit');
    const totalGrossWeightKg = form.getFieldValue('totalGrossWeightKg');
    const totalVolumeCbm = form.getFieldValue('totalVolumeCbm');

    if (
      !goodsDescription &&
      totalPackages === undefined &&
      !totalPackageUnit &&
      totalGrossWeightKg === undefined &&
      totalVolumeCbm === undefined
    ) {
      message.warning('订单货物信息尚未录入件重尺或品名');
      return;
    }

    const updates: Record<string, unknown> = {};
    if (goodsDescription) updates.goodsDescriptionText = goodsDescription;
    if (totalPackages !== undefined) updates.packageCount = totalPackages;
    if (totalPackageUnit) updates.packageUnit = totalPackageUnit;
    if (totalGrossWeightKg !== undefined)
      updates.grossWeightKg = totalGrossWeightKg;
    if (totalVolumeCbm !== undefined) updates.volumeCbm = totalVolumeCbm;

    const currentContent = (form.getFieldValue(namePathPrefix) ?? {}) as Record<
      string,
      unknown
    >;
    form.setFieldValue(namePathPrefix, {
      ...currentContent,
      ...updates,
    });
    message.success('已从订单货物信息带入品名、件数、单位及毛重体积');
  };

  const CLAUSE_TEXT = 'SHIPPER LOAD,COUNT AND SEAL';
  const goodsDescriptionValue = Form.useWatch(
    [...namePathPrefix, 'goodsDescriptionText'],
    form,
  );
  const hasClause = Boolean(
    goodsDescriptionValue &&
      String(goodsDescriptionValue).includes(CLAUSE_TEXT),
  );

  const handleToggleClause = (targetChecked?: boolean) => {
    if (!form) return;
    const current =
      (form.getFieldValue([
        ...namePathPrefix,
        'goodsDescriptionText',
      ]) as string) || '';
    const isPresent = current.includes(CLAUSE_TEXT);
    const shouldAdd = targetChecked !== undefined ? targetChecked : !isPresent;

    if (shouldAdd && !isPresent) {
      const trimmed = current.trim();
      const next = trimmed ? `${trimmed}\n${CLAUSE_TEXT}` : CLAUSE_TEXT;
      form.setFieldValue([...namePathPrefix, 'goodsDescriptionText'], next);
    } else if (!shouldAdd && isPresent) {
      const next = current
        .replace(CLAUSE_TEXT, '')
        .replace(/\n\s*\n/g, '\n')
        .trim();
      form.setFieldValue([...namePathPrefix, 'goodsDescriptionText'], next);
    }
  };

  return (
    <>
      {/* 唛头与货物信息区块 */}
      <div
        className="roncin-sea-bill-heading"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 6,
          margin: '20px 0 12px 0',
        }}
      >
        <div
          className="roncin-sea-bill-heading-label"
          style={{ display: 'flex', alignItems: 'center' }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: '#1f2329' }}>
            实际与提单货物描述 (Actual B/L Marks & Cargo)
          </span>
          <Tag color="cyan" style={{ marginLeft: 8 }}>
            提单实际数据
          </Tag>
        </div>
        {!disabled && (
          <Button
            type="link"
            size="small"
            icon={<DownloadOutlined />}
            onClick={handleImportFromCargoInfo}
            tabIndex={-1}
            style={{ padding: 0 }}
          >
            从订单货物信息带入
          </Button>
        )}
      </div>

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
              唛头 (Marks & Numbers)
            </span>
            {!disabled && (
              <Tag
                style={{
                  cursor: 'pointer',
                  userSelect: 'none',
                  margin: 0,
                  fontSize: 11,
                  padding: '0 4px',
                }}
                onClick={() =>
                  form?.setFieldValue([...namePathPrefix, 'marksText'], 'N/M')
                }
              >
                + N/M
              </Tag>
            )}
          </div>
          <ProFormTextArea
            name={[...namePathPrefix, 'marksText']}
            placeholder="请输入唛头信息 (例如：N/M)"
            disabled={disabled || undefined}
            fieldProps={{ autoSize: { minRows: 5, maxRows: 12 } }}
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
              英文品名 / 提单货描
            </span>
            <Space size={6} align="center">
              <Checkbox
                name={`${namePathPrefix.join('_')}_exemptionClause`}
                checked={hasClause}
                disabled={disabled || undefined}
                onChange={(e) => handleToggleClause(e.target.checked)}
                style={{ fontSize: 12, userSelect: 'none' }}
              >
                免责条款
              </Checkbox>
              <Tag
                color={hasClause ? 'blue' : 'default'}
                style={{
                  cursor: disabled ? 'not-allowed' : 'pointer',
                  userSelect: 'none',
                  margin: 0,
                  fontSize: 11,
                  padding: '0 4px',
                  fontFamily: 'monospace',
                }}
                onClick={
                  !disabled ? () => handleToggleClause(!hasClause) : undefined
                }
              >
                SHIPPER LOAD,COUNT AND SEAL
              </Tag>
            </Space>
          </div>
          <ProFormTextArea
            name={[...namePathPrefix, 'goodsDescriptionText']}
            placeholder="请输入提单打印品名与货物描述"
            disabled={disabled || undefined}
            fieldProps={{ autoSize: { minRows: 5, maxRows: 12 } }}
            noStyle
          />
        </div>
      </FormRow>
    </>
  );
}
