import { SeaBillContentCargoFields } from './SeaBillContentCargoFields';
import styles from './SeaBillContentFormFields.module.less';
import { SeaBillContentMeasurements } from './SeaBillContentMeasurements';
import { SeaBillContentPartyFields } from './SeaBillContentPartyFields';
import { SeaBillContentTermsFields } from './SeaBillContentTermsFields';
import { SeaCollapsibleNotesField } from './SeaCollapsibleNotesField';

export function SeaBillContentFormFields({
  namePathPrefix,
  disabled = false,
  showCargoMeasurements = true,
  measurementsTitle,
}: {
  namePathPrefix: (string | number)[];
  disabled?: boolean;
  /** false 时以紧凑三列矩阵对照委托摘要与实际件重尺。 */
  showCargoMeasurements?: boolean;
  /** showCargoMeasurements=false 时的区块标题（默认 HBL 实际件重尺）。 */
  measurementsTitle?: string;
}) {
  return (
    <div>
      <div className={styles.verticalFields}>
        <SeaBillContentPartyFields
          namePathPrefix={namePathPrefix}
          disabled={disabled}
        />
        <SeaBillContentCargoFields
          namePathPrefix={namePathPrefix}
          disabled={disabled}
        />
      </div>

      <SeaBillContentMeasurements
        namePathPrefix={namePathPrefix}
        disabled={disabled}
        showCargoMeasurements={showCargoMeasurements}
        measurementsTitle={measurementsTitle}
      >
        <SeaBillContentTermsFields
          namePathPrefix={namePathPrefix}
          disabled={disabled}
        />
      </SeaBillContentMeasurements>

      <SeaCollapsibleNotesField
        name={[...namePathPrefix, 'clauses']}
        label="提单特别条款 (Clauses)"
        placeholder="选填，请输入提单特别条款"
        disabled={disabled || undefined}
        maxLength={1000}
      />
    </div>
  );
}
