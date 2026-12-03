import type { ProFormInstance } from '@ant-design/pro-components';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getFormDraft,
  getFormDraftKey,
  parseFormDraftMetadata,
} from '@/components/layout/formDraft';
import { resolveTabKey } from '@/components/layout/routeUtils';
import type { OrderFormTemplateActions } from '@/components/ui/order-template/types';
import type { OrderDetailFormValues } from '../order-kinds/form-values';
import { seaDocumentFormValues } from '../sea-document-form';
import type { OrderDetailData, OrderDetailTarget } from './types';

export function useOrderDetailFormState(
  kind: string | undefined,
  { orderId, orderFormIdentity, definition }: OrderDetailTarget,
  { order, shippingDocs, seaDocuments, personnel, draftScope }: OrderDetailData,
) {
  const formRef = useRef<ProFormInstance | undefined>(undefined);
  const templateActionsRef = useRef<
    OrderFormTemplateActions<OrderDetailFormValues> | undefined
  >(undefined);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const detailDraftPath = `/orders/${kind}/${orderId}`;
  const detailDraftKey = getFormDraftKey(
    resolveTabKey(detailDraftPath),
    detailDraftPath,
    draftScope,
  );
  const restoredDocuments = useMemo(() => {
    const saved = getFormDraft<{ __draftMetadata?: string }>(detailDraftKey);
    if (!saved?.__draftMetadata) return undefined;
    return parseFormDraftMetadata<API.SeaOrderDocuments>(saved.__draftMetadata);
  }, [detailDraftKey]);
  const [documentBaseline, setDocumentBaseline] = useState<{
    identity?: string;
    documents?: API.SeaOrderDocuments;
  }>();
  const currentDocuments =
    documentBaseline?.identity === orderFormIdentity
      ? documentBaseline?.documents
      : (restoredDocuments ?? seaDocuments);
  useEffect(() => {
    if (seaDocuments && documentBaseline?.identity !== orderFormIdentity)
      setDocumentBaseline({
        identity: orderFormIdentity,
        documents: restoredDocuments ?? seaDocuments,
      });
  }, [
    documentBaseline?.identity,
    orderFormIdentity,
    seaDocuments,
    restoredDocuments,
  ]);

  // 未保存值和原始文档基线随仍打开的业务页签恢复。
  const initialValues = useMemo(
    () => ({
      ...(definition?.form.buildDetailInitialValues(
        order,
        shippingDocs,
        personnel,
      ) ?? {}),
      ...seaDocumentFormValues(currentDocuments),
      id: order?.id,
      version: order?.version,
      seaMasterBillExpectedCandidateVersion: order?.seaMasterBill?.version,
    }),
    [definition, order, shippingDocs, personnel, currentDocuments],
  );

  const resetEditableForm = () =>
    templateActionsRef.current?.resetTo({
      ...initialValues,
      id: order?.id,
      version: order?.version,
      seaMasterBillExpectedCandidateVersion: order?.seaMasterBill?.version,
      ...seaDocumentFormValues(currentDocuments),
    });

  return {
    formRef,
    templateActionsRef,
    detailDraftPath,
    detailDraftKey,
    currentDocuments,
    setDocumentBaseline,
    initialValues,
    resetEditableForm,
    saving,
    setSaving,
    dirty,
    setDirty,
  };
}

export type OrderDetailFormState = ReturnType<typeof useOrderDetailFormState>;
