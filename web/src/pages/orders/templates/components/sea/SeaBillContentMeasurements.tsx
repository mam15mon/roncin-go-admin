import { SwapOutlined } from '@ant-design/icons';
import { GridContext, ProFormDigit } from '@ant-design/pro-components';
import { App, Button, Form } from 'antd';
import type { ReactNode } from 'react';
import { PackageCountInput } from '@/components/ui';
import { trimDecimal } from '@/utils/format';
import styles from './SeaBillContentFormFields.module.less';
import { SeaBillContentMeasurementComparison } from './SeaBillContentMeasurementComparison';

const NON_GRID_CONTEXT = { grid: false };

export function SeaBillContentMeasurements({
  namePathPrefix,
  disabled,
  showCargoMeasurements,
  measurementsTitle,
  children,
}: {
  namePathPrefix: (string | number)[];
  disabled: boolean;
  showCargoMeasurements: boolean;
  measurementsTitle?: string;
  children: ReactNode;
}) {
  const form = Form.useFormInstance();
  const { message } = App.useApp();
  const consignedPackages = Form.useWatch('totalPackages', {
    form,
    preserve: true,
  });
  const consignedPackageUnit = Form.useWatch('totalPackageUnit', {
    form,
    preserve: true,
  });
  const consignedGrossWeightKg = Form.useWatch('totalGrossWeightKg', {
    form,
    preserve: true,
  });
  const consignedVolumeCbm = Form.useWatch('totalVolumeCbm', {
    form,
    preserve: true,
  });

  const handleImportMeasurementsFromCargo = () => {
    if (!form) return;
    const totalPackages = form.getFieldValue('totalPackages');
    const totalPackageUnit = form.getFieldValue('totalPackageUnit');
    const totalGrossWeightKg = form.getFieldValue('totalGrossWeightKg');
    const totalVolumeCbm = form.getFieldValue('totalVolumeCbm');

    if (
      totalPackages === undefined &&
      !totalPackageUnit &&
      totalGrossWeightKg === undefined &&
      totalVolumeCbm === undefined
    ) {
      message.warning('订单尚未录入委托件重尺数据');
      return;
    }

    const updates: Record<string, unknown> = {};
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
    message.success('已将委托件重尺同步至提单实际数据');
  };

  return (
    <>
      {/* 件重尺标题右侧保留带入动作；实际数据单独录入时使用普通表单分组。 */}
      <div
        className="roncin-sea-bill-heading"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 6,
          margin: '20px 0 8px 0',
        }}
      >
        <div
          className="roncin-sea-bill-heading-label"
          style={{ display: 'flex', alignItems: 'center' }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: '#1f2329' }}>
            {showCargoMeasurements
              ? '委托 vs 实际件重尺对照'
              : (measurementsTitle ?? 'HBL 实际件重尺')}
          </span>
        </div>
        {!disabled && (
          <Button
            type="link"
            size="small"
            icon={<SwapOutlined />}
            onClick={handleImportMeasurementsFromCargo}
            tabIndex={-1}
            style={{
              fontSize: 12,
              padding: '0 4px',
              height: 'auto',
              fontWeight: 'normal',
              color: '#1677ff',
            }}
          >
            带入委托件重尺 ↓
          </Button>
        )}
      </div>
      <div style={{ display: 'grid', gap: 12 }}>
        {showCargoMeasurements ? (
          <SeaBillContentMeasurementComparison
            namePathPrefix={namePathPrefix}
            disabled={disabled}
            consigned={{
              packageCount: consignedPackages,
              packageUnit: consignedPackageUnit,
              grossWeightKg: consignedGrossWeightKg,
              volumeCbm: consignedVolumeCbm,
            }}
          />
        ) : (
          <GridContext.Provider value={NON_GRID_CONTEXT}>
            <div className={styles.measurementMatrix}>
              <div className="measurement-row-labels" aria-hidden="true">
                <span />
                <span>委托</span>
                <span>实际</span>
              </div>
              <div className="measurement-column">
                <div className="measurement-heading">件数及单位</div>
                <div className="measurement-cell">
                  <span className="measurement-mobile-label" aria-hidden="true">
                    委托
                  </span>
                  <output
                    className="measurement-packages"
                    aria-label="委托件数及单位"
                  >
                    <span className="measurement-package-count">
                      {trimDecimal(consignedPackages)}
                    </span>{' '}
                    <span className="measurement-package-unit">
                      {consignedPackageUnit || ''}
                    </span>
                  </output>
                </div>
                <div className="measurement-cell">
                  <span className="measurement-mobile-label" aria-hidden="true">
                    实际
                  </span>
                  <fieldset
                    className="measurement-input"
                    aria-label="实际件数及单位"
                  >
                    <PackageCountInput
                      countName={[...namePathPrefix, 'packageCount']}
                      unitName={[...namePathPrefix, 'packageUnit']}
                      countPlaceholder="0"
                      unitPlaceholder="请选择单位"
                      unitWidth={104}
                      disabled={disabled || undefined}
                    />
                  </fieldset>
                </div>
              </div>
              <div className="measurement-column">
                <div className="measurement-heading">毛重（KG）</div>
                <div className="measurement-cell">
                  <span className="measurement-mobile-label" aria-hidden="true">
                    委托
                  </span>
                  <output aria-label="委托毛重（KG）">
                    {trimDecimal(consignedGrossWeightKg)}
                  </output>
                </div>
                <div className="measurement-cell">
                  <span className="measurement-mobile-label" aria-hidden="true">
                    实际
                  </span>
                  <div className="measurement-input">
                    <ProFormDigit
                      name={[...namePathPrefix, 'grossWeightKg']}
                      placeholder="0"
                      disabled={disabled || undefined}
                      min={0}
                      fieldProps={{
                        'aria-label': '实际毛重（KG）',
                        precision: 3,
                        formatter: (value, { userTyping, input }) =>
                          userTyping
                            ? input
                            : value == null || String(value) === ''
                              ? ''
                              : trimDecimal(value),
                        style: { width: '100%' },
                      }}
                    />
                  </div>
                </div>
              </div>
              <div className="measurement-column">
                <div className="measurement-heading">体积（CBM）</div>
                <div className="measurement-cell">
                  <span className="measurement-mobile-label" aria-hidden="true">
                    委托
                  </span>
                  <output aria-label="委托体积（CBM）">
                    {trimDecimal(consignedVolumeCbm)}
                  </output>
                </div>
                <div className="measurement-cell">
                  <span className="measurement-mobile-label" aria-hidden="true">
                    实际
                  </span>
                  <div className="measurement-input">
                    <ProFormDigit
                      name={[...namePathPrefix, 'volumeCbm']}
                      placeholder="0"
                      disabled={disabled || undefined}
                      min={0}
                      fieldProps={{
                        'aria-label': '实际体积（CBM）',
                        precision: 3,
                        formatter: (value, { userTyping, input }) =>
                          userTyping
                            ? input
                            : value == null || String(value) === ''
                              ? ''
                              : trimDecimal(value),
                        style: { width: '100%' },
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </GridContext.Provider>
        )}
        {children}
      </div>
    </>
  );
}
