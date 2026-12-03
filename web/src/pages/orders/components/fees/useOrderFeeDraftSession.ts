import { useLayoutEffect, useMemo } from 'react';
import {
  captureFormDraftSession,
  clearFormDraft,
  discardFormDraft,
  getFormDraft,
  getFormDraftKey,
  getFormDraftScope,
  hasFormDraft,
  prepareFormDraftClear,
  saveFormDraft,
} from '@/components/layout/formDraft';
import { resolveTabKey } from '@/components/layout/routeUtils';
import { history } from '@/router/history';
import { PAYABLE, RECEIVABLE } from './feeConstants';
import type { FeeSideDraft } from './orderFeeTableRequest';
import type { OrderFeeTableTabsProps } from './orderFeeTableTypes';

export function useOrderFeeDraftSession(
  draftActionsRef: OrderFeeTableTabsProps['draftActionsRef'],
  columnSettingScope: OrderFeeTableTabsProps['columnSettingScope'],
) {
  const location = history.location;
  const draftScope = getFormDraftScope(
    columnSettingScope?.userId,
    columnSettingScope?.organizationId,
  );
  const draftKeys = useMemo<Record<number, string>>(
    () => ({
      [RECEIVABLE]: getFormDraftKey(
        resolveTabKey(location.pathname),
        `${location.pathname}${location.search}:receivable`,
        draftScope,
      ),
      [PAYABLE]: getFormDraftKey(
        resolveTabKey(location.pathname),
        `${location.pathname}${location.search}:payable`,
        draftScope,
      ),
    }),
    [location.pathname, location.search, draftScope],
  );
  const draftSessions = useMemo<Record<number, object | undefined>>(
    () => ({
      [RECEIVABLE]: captureFormDraftSession(draftKeys[RECEIVABLE]),
      [PAYABLE]: captureFormDraftSession(draftKeys[PAYABLE]),
    }),
    [draftKeys],
  );
  useLayoutEffect(() => {
    if (!draftActionsRef) return;
    const actions = {
      hasDraft: () =>
        [RECEIVABLE, PAYABLE].some((direction) =>
          hasFormDraft(draftKeys[direction]),
        ),
      discard: () => {
        for (const direction of [RECEIVABLE, PAYABLE])
          discardFormDraft(draftKeys[direction], draftSessions[direction]);
      },
    };
    draftActionsRef.current = actions;
    return () => {
      if (draftActionsRef.current === actions)
        draftActionsRef.current = undefined;
    };
  }, [draftActionsRef, draftKeys, draftSessions]);
  const restoredDrafts = useMemo<Record<number, FeeSideDraft | null>>(
    () => ({
      [RECEIVABLE]: getFormDraft<FeeSideDraft>(draftKeys[RECEIVABLE]),
      [PAYABLE]: getFormDraft<FeeSideDraft>(draftKeys[PAYABLE]),
    }),
    [draftKeys],
  );
  const persistenceRef = useMemo<{ current: (direction: number) => void }>(
    () => ({ current: () => undefined }),
    [draftKeys],
  );

  const clearDraft = (direction: number) =>
    clearFormDraft(draftKeys[direction], draftSessions[direction]);

  const prepareDraftClear = (direction: number) =>
    prepareFormDraftClear(draftKeys[direction], draftSessions[direction]);

  const writeDraft = (direction: number, value: FeeSideDraft) =>
    saveFormDraft(draftKeys[direction], value, draftSessions[direction]);

  return {
    draftKeys,
    restoredDrafts,
    persistenceRef,
    clearDraft,
    prepareDraftClear,
    writeDraft,
  };
}
