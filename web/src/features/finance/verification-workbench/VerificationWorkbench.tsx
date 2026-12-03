import { App, Modal } from 'antd';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { MODAL_SIZE } from '@/components/ui';
import { useVerificationAllocations } from './useVerificationAllocations';
import { useVerificationCandidates } from './useVerificationCandidates';
import { VerificationAllocationTable } from './VerificationAllocationTable';
import { VerificationCandidateTables } from './VerificationCandidateTables';
import { VerificationScopeForm } from './VerificationScopeForm';
import { VerificationShortfallForm } from './VerificationShortfallForm';
import {
  useVerificationSubmission,
  VerificationSubmitActions,
} from './VerificationSubmission';
import type {
  VerificationScope,
  VerificationWorkbenchInitialContext,
} from './verification-draft';

export type { VerificationWorkbenchInitialContext } from './verification-draft';

export type VerificationWorkbenchProps = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  initialContext?: VerificationWorkbenchInitialContext;
};

type Props = VerificationWorkbenchProps;

export default function VerificationWorkbench(props: Props) {
  const { initialState } = useInitialState();
  const userId = initialState?.currentUser?.id ?? '';
  const organizationId =
    initialState?.currentUser?.currentOrganization?.id ?? '';
  if (!props.open) return null;
  const ctxKey = props.initialContext
    ? `${props.initialContext.direction}:${props.initialContext.settlementPartyId}:${props.initialContext.currency}:${(props.initialContext.initialBills ?? []).map((item) => item.id).join(',')}:${(props.initialContext.initialCashflows ?? []).map((item) => item.id).join(',')}`
    : '';
  return (
    <VerificationSession
      key={`${userId}:${organizationId}:${ctxKey}`}
      {...props}
    />
  );
}

function VerificationSession({
  open,
  onClose,
  onCreated,
  initialContext,
}: Props) {
  const { markDirty, resetDirty } = useUnsavedChangesGuard({ enabled: open });
  const { message } = App.useApp();
  const { initialState } = useInitialState();
  const access = useAccess();
  const organization = initialState?.currentUser?.currentOrganization;
  const organizationId = organization?.id;
  const canOperate =
    Boolean(initialState?.currentUser?.id) &&
    access.canCreateFinanceVerifications &&
    access.canOperateOrganization(organizationId);
  const hasForeignInitialSource = Boolean(
    initialContext &&
      ((initialContext.initialBills ?? []).some(
        (item) => item.organizationId !== organizationId,
      ) ||
        (initialContext.initialCashflows ?? []).some(
          (item) => item.organizationId !== organizationId,
        )),
  );
  const effectiveInitialContext =
    initialContext && !hasForeignInitialSource ? initialContext : undefined;
  const [scope, setScope] = useState<VerificationScope>(() => ({
    direction: effectiveInitialContext?.direction ?? 'RECEIVABLE',
    settlementPartyId: effectiveInitialContext?.settlementPartyId,
    currency:
      effectiveInitialContext?.currency ??
      (organization?.baseCurrency || 'CNY'),
    verificationDate: dayjs(),
  }));

  const canCreateShortfall = canOperate && access.canCreateFinanceCashflows;
  const { invalidateSubmitSession, submit, submitting } =
    useVerificationSubmission({
      open,
      canOperate,
      organizationId,
      scope,
      resetDirty,
      onClose,
      onCreated,
    });
  const markDraftDirty = () => {
    invalidateSubmitSession();
    markDirty();
  };

  const allocations = useVerificationAllocations({
    initialContext: effectiveInitialContext,
    canOperate,
    canCreateShortfall,
    organizationId,
    markDraftDirty,
  });
  const candidates = useVerificationCandidates({
    open,
    canOperate,
    organizationId,
    scope,
    initialContext: effectiveInitialContext,
  });
  useEffect(() => {
    if (hasForeignInitialSource) {
      message.warning('所选来源不属于当前公司，不能带入核销');
    }
  }, [hasForeignInitialSource, message]);

  return (
    <Modal
      title="资金与账单核销工作台"
      open={open}
      width={MODAL_SIZE.XL}
      destroyOnHidden
      mask={{ closable: false }}
      onCancel={onClose}
      footer={
        <VerificationSubmitActions
          onClose={onClose}
          onSubmit={() => void submit(allocations)}
          submitting={submitting}
          allocationAmount={allocations.allocationAmount}
          validationMessage={allocations.validationMessage}
        />
      }
    >
      <VerificationScopeForm
        open={open}
        canOperate={canOperate}
        scope={scope}
        setScope={setScope}
        candidates={candidates}
        invalidateSubmitSession={invalidateSubmitSession}
        resetScopeSelections={allocations.resetScopeSelections}
        markDraftDirty={markDraftDirty}
      />
      <VerificationCandidateTables
        open={open}
        canOperate={canOperate}
        organizationId={organizationId}
        settlementPartyId={scope.settlementPartyId}
        currency={scope.currency}
        candidates={candidates}
        selection={allocations}
        invalidateSubmitSession={invalidateSubmitSession}
      />
      {canCreateShortfall && (
        <VerificationShortfallForm
          currency={scope.currency}
          draft={allocations}
          markDraftDirty={markDraftDirty}
        />
      )}
      <VerificationAllocationTable
        currency={scope.currency}
        note={scope.note}
        onNoteChange={(note) => setScope((value) => ({ ...value, note }))}
        draft={allocations}
        markDraftDirty={markDraftDirty}
      />
    </Modal>
  );
}
