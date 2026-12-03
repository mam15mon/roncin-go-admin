import { ProFormDigit } from '@ant-design/pro-components';
import { Form } from 'antd';
import { PackageCountInput } from '@/components/ui';

type MeasurementCompareStatus =
  | 'match'
  | 'diff'
  | 'incomplete'
  | 'unitMismatch';

// compareMeasurement 计算实际相对委托的差额（保留 3 位小数与录入精度一致）；
// 仅当两侧件数单位均已录入且不同时判为单位不一致，缺单位时只比数值。
function compareMeasurement(
  consigned: unknown,
  actual: unknown,
  consignedUnit?: unknown,
  actualUnit?: unknown,
): { status: MeasurementCompareStatus; diff: number } {
  if (typeof consigned !== 'number' || typeof actual !== 'number') {
    return { status: 'incomplete', diff: 0 };
  }
  if (
    consignedUnit != null &&
    actualUnit != null &&
    String(consignedUnit) !== String(actualUnit)
  ) {
    return { status: 'unitMismatch', diff: actual - consigned };
  }
  const diff = Number((actual - consigned).toFixed(3));
  return { status: diff === 0 ? 'match' : 'diff', diff };
}

// formatMeasurementDiff 输出带符号差额；0 不会进入（match 已拦截），负数自带 - 号
function formatMeasurementDiff(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

export function SeaBillContentMeasurementComparison({
  namePathPrefix,
  disabled,
  consigned,
}: {
  namePathPrefix: (string | number)[];
  disabled: boolean;
  consigned: {
    packageCount: unknown;
    packageUnit: unknown;
    grossWeightKg: unknown;
    volumeCbm: unknown;
  };
}) {
  const form = Form.useFormInstance();
  // 件重尺对照差值：委托侧为订单级汇总字段，实际侧在提单内容前缀下；
  // 汇总行实时计算「实际 - 委托」差额，仅展示异常项，全部一致时收敛为一条绿色提示。
  const actualPackages = Form.useWatch(
    [...namePathPrefix, 'packageCount'],
    form,
  );
  const actualPackageUnit = Form.useWatch(
    [...namePathPrefix, 'packageUnit'],
    form,
  );
  const actualGrossWeightKg = Form.useWatch(
    [...namePathPrefix, 'grossWeightKg'],
    form,
  );
  const actualVolumeCbm = Form.useWatch([...namePathPrefix, 'volumeCbm'], form);
  const measurementCompares = [
    {
      label: '件数',
      unit: String(actualPackageUnit || consigned.packageUnit || ''),
      ...compareMeasurement(
        consigned.packageCount,
        actualPackages,
        consigned.packageUnit,
        actualPackageUnit,
      ),
    },
    {
      label: '毛重',
      unit: 'KG',
      ...compareMeasurement(consigned.grossWeightKg, actualGrossWeightKg),
    },
    {
      label: '体积',
      unit: 'CBM',
      ...compareMeasurement(consigned.volumeCbm, actualVolumeCbm),
    },
  ];
  const flaggedMeasurements = measurementCompares.filter(
    (item) => item.status === 'diff' || item.status === 'unitMismatch',
  );
  const hasComparableMeasurement = measurementCompares.some(
    (item) => item.status !== 'incomplete',
  );
  const comparisonGridColumns = '96px 1fr 1fr';
  const comparisonHeadCellStyle = {
    padding: '6px 12px',
    fontSize: 12,
    fontWeight: 600,
    color: 'rgba(0, 0, 0, 0.65)',
  };
  const comparisonLabelCellStyle = {
    padding: '6px 12px',
    fontSize: 13,
    color: 'rgba(0, 0, 0, 0.85)',
    display: 'flex',
    alignItems: 'center',
  };
  const comparisonValueCellStyle = {
    padding: '6px 12px',
    display: 'flex',
    alignItems: 'center',
    minWidth: 0,
    borderLeft: '1px solid #f0f0f0',
  };

  return (
    <div
      style={{
        border: '1px solid #f0f0f0',
        borderRadius: 4,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: comparisonGridColumns,
          background: '#fafafa',
        }}
      >
        <div style={comparisonHeadCellStyle}>指标</div>
        <div
          style={{
            ...comparisonHeadCellStyle,
            borderLeft: '1px solid #f0f0f0',
          }}
        >
          客户委托
        </div>
        <div
          style={{
            ...comparisonHeadCellStyle,
            borderLeft: '1px solid #f0f0f0',
          }}
        >
          订舱/实际
        </div>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: comparisonGridColumns,
          borderTop: '1px solid #f0f0f0',
        }}
      >
        <div style={comparisonLabelCellStyle}>件数</div>
        <div style={comparisonValueCellStyle}>
          <PackageCountInput
            countName="totalPackages"
            unitName="totalPackageUnit"
            countPlaceholder="0"
            unitPlaceholder="请选择单位"
            unitWidth={104}
            style={{ width: '100%' }}
            disabled={disabled || undefined}
          />
        </div>
        <div style={comparisonValueCellStyle}>
          <PackageCountInput
            countName={[...namePathPrefix, 'packageCount']}
            unitName={[...namePathPrefix, 'packageUnit']}
            countPlaceholder="0"
            unitPlaceholder="请选择单位"
            unitWidth={104}
            style={{ width: '100%' }}
            disabled={disabled || undefined}
          />
        </div>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: comparisonGridColumns,
          borderTop: '1px solid #f0f0f0',
        }}
      >
        <div style={comparisonLabelCellStyle}>毛重（KG）</div>
        <div style={comparisonValueCellStyle}>
          <ProFormDigit
            name="totalGrossWeightKg"
            placeholder="0"
            disabled={disabled || undefined}
            min={0}
            noStyle
            fieldProps={{ precision: 3, style: { width: '100%' } }}
          />
        </div>
        <div style={comparisonValueCellStyle}>
          <ProFormDigit
            name={[...namePathPrefix, 'grossWeightKg']}
            placeholder="0"
            disabled={disabled || undefined}
            min={0}
            noStyle
            fieldProps={{ precision: 3, style: { width: '100%' } }}
          />
        </div>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: comparisonGridColumns,
          borderTop: '1px solid #f0f0f0',
        }}
      >
        <div style={comparisonLabelCellStyle}>体积（CBM）</div>
        <div style={comparisonValueCellStyle}>
          <ProFormDigit
            name="totalVolumeCbm"
            placeholder="0"
            disabled={disabled || undefined}
            min={0}
            noStyle
            fieldProps={{ precision: 3, style: { width: '100%' } }}
          />
        </div>
        <div style={comparisonValueCellStyle}>
          <ProFormDigit
            name={[...namePathPrefix, 'volumeCbm']}
            placeholder="0"
            disabled={disabled || undefined}
            min={0}
            noStyle
            fieldProps={{ precision: 3, style: { width: '100%' } }}
          />
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          padding: '6px 12px',
          background: '#fafafa',
          borderTop: '1px solid #f0f0f0',
          fontSize: 12,
        }}
      >
        <span style={{ fontWeight: 600, color: 'rgba(0, 0, 0, 0.65)' }}>
          汇总
        </span>
        {flaggedMeasurements.length > 0 ? (
          flaggedMeasurements.map((item) => (
            <span
              key={item.label}
              style={{ color: '#fa8c16', fontWeight: 500 }}
            >
              {item.status === 'unitMismatch'
                ? `${item.label}：委托与实际单位不一致`
                : `${item.label}：实际${formatMeasurementDiff(item.diff)}${item.unit ? ` ${item.unit}` : ''}`}
            </span>
          ))
        ) : hasComparableMeasurement ? (
          <span style={{ color: '#52c41a', fontWeight: 500 }}>
            ✓ 委托与实际件重尺一致
          </span>
        ) : (
          <span style={{ color: 'rgba(0, 0, 0, 0.45)' }}>
            录入委托与实际件重尺后自动比对差额
          </span>
        )}
      </div>
    </div>
  );
}
