import { useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { prepareFormDraftClear } from '@/components/layout/formDraft';
import { orderServiceUpdateOrder } from '@/services/roncin/orderService';
import { generateUUID } from '@/utils/uuid';
import type { ImportHandlingSaveResult } from '../import-handling/ImportHandlingPanel';
import { acceptsAirSaveBaseline } from '../order-kinds/air-export/air-save-baseline';
import type { OrderDetailFormValues } from '../order-kinds/form-values';
import { acceptsImportServiceSaveBaseline } from '../order-kinds/sea-import/service-save-baseline';
import {
  buildSeaDocumentUpdate,
  mergeSeaDocumentBaseline,
  seaDocumentFormValues,
} from '../sea-document-form';
import type { TemplateProps } from '../templates/types';
import type {
  OrderDetailApp,
  OrderDetailData,
  OrderDetailLockState,
  OrderDetailTarget,
} from './types';
import type { OrderDetailExternalSync } from './useOrderDetailExternalSync';
import type { OrderDetailFormState } from './useOrderDetailFormState';

type Options = {
  target: OrderDetailTarget;
  data: Pick<OrderDetailData, 'order' | 'loadData'>;
  form: OrderDetailFormState;
  sync: OrderDetailExternalSync;
  refreshLockState: OrderDetailLockState['refresh'];
  ensureBusinessWriteAllowed: () => boolean;
  message: OrderDetailApp['message'];
};

export function useOrderDetailSave({
  target: { orderId, orderFormIdentity, definition },
  data: { order, loadData },
  form: {
    formRef,
    currentDocuments,
    setDocumentBaseline,
    detailDraftKey,
    setSaving,
  },
  sync: {
    seaSave,
    changeNotice,
    refreshing,
    saveIdentityRef,
    explicitRefreshTokenRef,
  },
  refreshLockState,
  ensureBusinessWriteAllowed,
  message,
}: Options) {
  const queryClient = useQueryClient();
  // 草稿更新幂等键：每次提交意图一个键；失败重试沿用同键，成功后重新生成。
  // 后端以「同键 + 同 expectedVersion 重放返回当前草稿」保护超时重试场景。
  const updateIdempotencyKeyRef = useRef(generateUUID());

  // 保存修改提交处理：成功/失败只由订单更新接口决定，模板统一清草稿与脏状态。
  const handleSaveEdit = async (values: OrderDetailFormValues) => {
    if (!definition || !orderId || refreshing || !ensureBusinessWriteAllowed())
      return false;
    if (definition.transportMode === 'sea') {
      if (!currentDocuments) return false;
      try {
        const draftValues = formRef.current?.getFieldsValue(true) as
          | OrderDetailFormValues
          | undefined;
        if (!draftValues?.version)
          throw new Error('订单草稿信息不完整，输入已保留，请刷新后重试。');
        const payload = definition.form.buildUpdatePayload(
          orderId,
          draftValues.version,
          // onFinish 仅包含已注册字段；主单版本等元数据必须来自同一份完整编辑快照。
          { ...draftValues, ...values },
        );
        if (
          payload.seaMasterBill &&
          !payload.seaMasterBill.expectedCandidateVersion
        )
          throw new Error('订单草稿信息不完整，输入已保留，请刷新后重试。');
        const saved = await seaSave.submit({
          ...payload,
          seaDocument: buildSeaDocumentUpdate(draftValues, currentDocuments),
        });
        if (saved) message.success('保存订单成功');
        return saved;
      } catch (error) {
        message.error(
          error instanceof Error ? error.message : '保存订单失败，输入已保留',
        );
        return false;
      }
    }
    const submittedIdentity = orderFormIdentity;
    const submittedToken = explicitRefreshTokenRef.current;
    const submittedForm = formRef.current;
    const isCurrentSave = () =>
      submittedIdentity === saveIdentityRef.current &&
      submittedToken === explicitRefreshTokenRef.current &&
      submittedForm === formRef.current;
    const draftValues = submittedForm?.getFieldsValue(true) as
      | OrderDetailFormValues
      | undefined;
    const submittedValues = { ...draftValues, ...values };
    const submittedAir = submittedValues.airExport
      ? { ...submittedValues.airExport }
      : undefined;
    const submittedReason = submittedValues.airHouseChangeReason;
    const clearSubmittedDraft = prepareFormDraftClear(detailDraftKey);
    setSaving(true);
    try {
      const expectedVersion =
        definition.transportMode === 'air'
          ? draftValues?.version
          : order?.version;
      if (!expectedVersion)
        throw new Error('订单草稿信息不完整，输入已保留，请刷新后重试。');
      const payload = definition.form.buildUpdatePayload(
        orderId,
        expectedVersion,
        submittedValues,
      );
      const response = await orderServiceUpdateOrder(
        { id: orderId },
        { ...payload, idempotencyKey: updateIdempotencyKeyRef.current },
      );
      if (!response) return false;
      if (!isCurrentSave()) {
        if (response.success !== false && response.data?.id === orderId)
          clearSubmittedDraft();
        return false;
      }
      if (!response.data?.id || response.success === false)
        throw new Error('保存订单失败，请重试');
      updateIdempotencyKeyRef.current = generateUUID();
      let acceptedBaseline = true;
      if (definition.transportMode === 'air') {
        const saved = response.data;
        const savedAir = saved.airExport;
        acceptedBaseline = acceptsAirSaveBaseline(
          orderId,
          order?.organizationId,
          definition.businessType,
          submittedAir,
          payload,
          saved,
        );
        if (acceptedBaseline && savedAir) {
          submittedForm?.setFieldValue('version', saved.version);
          changeNotice.acceptSnapshot(saved);
          // 只推进本次确认的私有单证与关系；输入字段继续保留用户在途编辑。
          submittedForm?.setFieldValue(['airExport', 'house'], savedAir.house);
          submittedForm?.setFieldValue(
            ['airExport', 'linkVersion'],
            savedAir.linkVersion,
          );
          if (
            submittedForm?.getFieldValue('airHouseChangeReason') ===
            submittedReason
          )
            submittedForm?.setFieldValue('airHouseChangeReason', undefined);
        }
      }
      if (acceptedBaseline) message.success('保存订单成功');
      else message.warning('订单已保存，但已发生后续变动，请刷新后继续修改。');
      // 后台刷新不覆盖编辑字段，也不把已落库保存改判为写入失败。
      Promise.all([
        loadData(),
        refreshLockState(),
        ...(definition.transportMode === 'air'
          ? [queryClient.invalidateQueries({ queryKey: ['air-weight'] })]
          : []),
      ]).catch(() => {
        if (isCurrentSave())
          message.warning('订单已保存，但最新数据刷新失败，请手动刷新');
      });
      // 未采纳的后续快照继续保留当前输入及未保存保护，等待显式刷新。
      return acceptedBaseline;
    } catch (error: unknown) {
      if (isCurrentSave())
        message.error(error instanceof Error ? error.message : '保存订单失败');
      return false;
    } finally {
      if (isCurrentSave()) setSaving(false);
    }
  };

  const onOrderDataChanged: NonNullable<
    TemplateProps['onOrderDataChanged']
  > = async (document) => {
    const identity = orderFormIdentity;
    const token = explicitRefreshTokenRef.current;
    const previousOrderVersion = formRef.current?.getFieldValue('version') as
      | string
      | undefined;
    const previousMasterBillId = formRef.current?.getFieldValue([
      'seaMasterBill',
      'masterBillId',
    ]) as string | undefined;
    const previousMasterVersion = formRef.current?.getFieldValue(
      'seaMasterBillExpectedCandidateVersion',
    ) as OrderDetailFormValues['seaMasterBillExpectedCandidateVersion'];
    const bundle = await loadData();
    if (
      token !== explicitRefreshTokenRef.current ||
      saveIdentityRef.current !== identity ||
      !bundle?.seaDocuments
    )
      return;
    const latest = bundle.seaDocuments;
    // 正式动作只推进一次订单版本；重读包含其他更新时，不能给旧普通字段草稿套用新版本。
    if (
      previousOrderVersion &&
      bundle.order?.version &&
      BigInt(bundle.order.version) === BigInt(previousOrderVersion) + 1n
    )
      formRef.current?.setFieldValue('version', bundle.order.version);
    const latestMasterBill = bundle.order?.seaMasterBill;
    // 只采纳本次主单动作的递增版本；重读包含其他写入时保留旧草稿版本，由保存时的冲突校验保护。
    if (
      document === 'master' &&
      previousMasterBillId &&
      previousMasterVersion &&
      previousMasterBillId === latestMasterBill?.masterBillId &&
      latestMasterBill?.version &&
      BigInt(latestMasterBill.version) === BigInt(previousMasterVersion) + 1n
    ) {
      const editingMaster = formRef.current?.getFieldValue(
        'seaMasterBill',
      ) as API.SeaMasterBillSummary;
      // 主单动作只证明 MBL 自身推进，不能顺带采纳他人更新的独立航程。
      formRef.current?.setFieldValue('seaMasterBill', {
        ...editingMaster,
        version: latestMasterBill.version,
        status: latestMasterBill.status,
      });
      formRef.current?.setFieldValue(
        'seaMasterBillExpectedCandidateVersion',
        latestMasterBill.version,
      );
    }
    setDocumentBaseline((previous) => ({
      identity,
      documents: mergeSeaDocumentBaseline(
        previous?.identity === identity
          ? previous?.documents
          : currentDocuments,
        latest,
        document,
      ),
    }));
    const fields = seaDocumentFormValues(latest);
    if (document === 'master') {
      formRef.current?.setFieldValue(
        'seaMasterBillContentVersion',
        fields.seaMasterBillContentVersion,
      );
      formRef.current?.setFieldValue(
        'seaMasterBillContent',
        fields.seaMasterBillContent,
      );
    } else if (document === 'house') {
      formRef.current?.setFieldValue(
        'seaDocumentLinkVersion',
        fields.seaDocumentLinkVersion,
      );
      formRef.current?.setFieldValue('seaHouseBill', fields.seaHouseBill);
    } else {
      formRef.current?.setFieldsValue(fields);
    }
    if (bundle.order) changeNotice.acceptSnapshot(bundle.order);
  };

  const onImportServiceSaved = async ({
    orderId: savedOrderId,
    previousVersion,
    saved,
  }: ImportHandlingSaveResult) => {
    if (!definition || !order) return;
    const identity = orderFormIdentity;
    const token = explicitRefreshTokenRef.current;
    if (savedOrderId !== orderId || saveIdentityRef.current !== identity)
      return;
    const bundle = await loadData();
    if (
      saveIdentityRef.current !== identity ||
      token !== explicitRefreshTokenRef.current
    )
      return;
    const values = formRef.current?.getFieldsValue(true) as
      | OrderDetailFormValues
      | undefined;
    if (
      acceptsImportServiceSaveBaseline(
        values,
        previousVersion,
        saved,
        bundle?.order,
        bundle?.seaDocuments,
        order.organizationId,
        definition.businessType,
      ) &&
      bundle?.order
    ) {
      formRef.current?.setFieldValue('version', saved.orderVersion);
      changeNotice.acceptSnapshot(bundle.order);
    } else {
      message.warning(
        '这个订单已经发生变动，请重新刷新。未保存的订单输入已保留。',
      );
    }
    void refreshLockState();
  };

  return { handleSaveEdit, onOrderDataChanged, onImportServiceSaved };
}
