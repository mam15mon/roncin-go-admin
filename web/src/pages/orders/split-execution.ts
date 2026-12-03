import type { FormInstance } from 'antd';
import type { MessageInstance } from 'antd/es/message/interface';
import type { RefObject } from 'react';
import { history } from '@/router/history';
import { seaOrderChangeServiceExecuteSeaOrderSplit } from '@/services/roncin/seaOrderChangeService';
import { isWriteResponse } from '@/utils/api';
import { computeCanonicalSha256 } from '@/utils/hash';
import type { SplitPlan } from './split-allocations';
import { buildExpectedVersions, buildSplitResults } from './split-requests';
import { buildSeaOrderSplitTargets, getErrorMessage } from './splitUtils';
import {
  buildSeaExternalConfirmation,
  type SeaExternalConfirmationFormValues,
} from './templates/components/sea/SeaExternalConfirmationFields';

export async function executeSplit({
  orderId,
  splitContext,
  plan,
  confirmationForm,
  message,
  canExecuteSplit,
  previewError,
  ensureSplitEditable,
  setSubmitting,
  prepareSubmittedDraft,
  editRevision,
  activeOrderIdRef,
  resetDirty,
}: {
  orderId: string;
  splitContext: API.SeaOrderSplitContextData | null;
  plan: SplitPlan;
  confirmationForm: FormInstance<SeaExternalConfirmationFormValues>;
  message: MessageInstance;
  canExecuteSplit: boolean;
  previewError: string | null;
  ensureSplitEditable: () => boolean;
  setSubmitting: (submitting: boolean) => void;
  prepareSubmittedDraft: () => () => void;
  editRevision: RefObject<number>;
  activeOrderIdRef: RefObject<string>;
  resetDirty: () => void;
}): Promise<false | undefined> {
  const { results, note } = plan;
  if (!ensureSplitEditable()) return false;
  if (!canExecuteSplit) {
    message.error(
      previewError || '拆票数据未满足守恒校验或存在门禁错误，请检查！',
    );
    return false;
  }
  // 任一结果换入其他母单（含新建）即产生内嵌改配，必须携带外部确认
  let confirmation: API.SeaExternalConfirmationInput | undefined;
  if (results.some((r) => r.targetType !== 'CURRENT')) {
    try {
      confirmation = buildSeaExternalConfirmation(
        await confirmationForm.validateFields(),
      );
    } catch {
      message.error('请完整填写承运方外部确认信息后再执行拆票');
      return false;
    }
  }
  setSubmitting(true);
  try {
    const targets = buildSeaOrderSplitTargets(results);
    const splitResults = buildSplitResults(splitContext, plan);
    const expectedVersions = buildExpectedVersions(splitContext, results);
    if (!expectedVersions) {
      message.error('未获取到有效拆票版本信息，请刷新重试！');
      return false;
    }

    // 稳定指纹与幂等键：同参数输入生成稳定 SHA-256 哈希，参数变化生成新 key
    const payloadForHash = {
      orderId,
      targets,
      results: splitResults,
      note: note ? note.trim() : undefined,
      expectedVersions,
      confirmation,
    };
    const hash = computeCanonicalSha256(payloadForHash);
    const fingerprint = `split-fp:${hash}`;
    const idempotencyKey = `split:${orderId}:${hash}`;

    const clearSubmittedDraft = prepareSubmittedDraft();
    const submittedRevision = editRevision.current;
    const resp = await seaOrderChangeServiceExecuteSeaOrderSplit(
      { orderId },
      {
        orderId,
        idempotencyKey,
        requestFingerprint: fingerprint,
        note: note ? note.trim() : undefined,
        targets,
        results: splitResults,
        expectedVersions,
        confirmation,
      },
    );
    if (
      !isWriteResponse(resp) ||
      !resp.data?.splitEventId ||
      resp.data.originalOrder?.orderId !== orderId
    )
      return false;

    clearSubmittedDraft();
    if (
      activeOrderIdRef.current !== orderId ||
      submittedRevision !== editRevision.current
    )
      return;
    const createdCount = resp?.data?.createdOrders?.length || 0;
    resetDirty();
    message.success(`拆票成功！原票已更新，成功生成 ${createdCount} 张新票`);
    history.push(`/orders/sea-export/${orderId}`);
  } catch (error: unknown) {
    message.error(getErrorMessage(error, '执行拆票失败'));
    return false;
  } finally {
    setSubmitting(false);
  }

  return undefined;
}
