import type { ActionType } from '@ant-design/pro-components';
import { App } from 'antd';
import React, { useEffect, useState } from 'react';
import {
  enterpriseResourceServiceBatchAssignAddressTypes,
  enterpriseResourceServiceBatchAssignAssignees,
  enterpriseResourceServiceBatchCreateAssociations,
  enterpriseResourceServiceBatchDeleteAssociations,
  enterpriseResourceServiceBatchRemoveAddressTypes,
  enterpriseResourceServiceBatchRemoveAssignees,
} from '@/services/roncin/enterpriseResourceService';
import { isWriteResponse } from '@/utils/api';

export function useResourceBatchActions(
  resourceType: number,
  actionRef: React.RefObject<ActionType | undefined>,
) {
  const { message } = App.useApp();
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);
  const [associationOpen, setAssociationOpen] = useState(false);
  const [associationMode, setAssociationMode] = useState<'link' | 'unlink'>(
    'link',
  );
  const [associationPartners, setAssociationPartners] = useState<string[]>([]);
  const [addressTypeOpen, setAddressTypeOpen] = useState(false);
  const [addressTypeMode, setAddressTypeMode] = useState<'assign' | 'remove'>(
    'assign',
  );
  const [batchAddressTypes, setBatchAddressTypes] = useState<number[]>([]);
  const [assigneeOpen, setAssigneeOpen] = useState(false);
  const [assigneeMode, setAssigneeMode] = useState<'assign' | 'remove'>(
    'assign',
  );
  const [batchAssignees, setBatchAssignees] = useState<string[]>([]);
  useEffect(() => {
    setSelectedKeys([]);
  }, [resourceType]);

  const submitAssociation = async (): Promise<false | undefined> => {
    if (!selectedKeys.length || !associationPartners.length) return;
    setBatchSubmitting(true);
    try {
      const body = {
        resourceIds: selectedKeys.map(String),
        partnerIds: associationPartners,
      };
      const response =
        associationMode === 'link'
          ? await enterpriseResourceServiceBatchCreateAssociations(body)
          : await enterpriseResourceServiceBatchDeleteAssociations(body);
      if (!isWriteResponse(response)) return false;
      message.success(associationMode === 'link' ? '已关联企业' : '已解除关联');
      setAssociationOpen(false);
      setSelectedKeys([]);
      actionRef.current?.reload();

      return undefined;
    } finally {
      setBatchSubmitting(false);
    }
  };

  const submitAddressTypes = async (): Promise<false | undefined> => {
    if (!selectedKeys.length || !batchAddressTypes.length) return;
    setBatchSubmitting(true);
    try {
      const body = {
        resourceIds: selectedKeys.map(String),
        addressTypes: batchAddressTypes,
      };
      const response =
        addressTypeMode === 'assign'
          ? await enterpriseResourceServiceBatchAssignAddressTypes(body)
          : await enterpriseResourceServiceBatchRemoveAddressTypes(body);
      if (!isWriteResponse(response)) return false;
      message.success(
        addressTypeMode === 'assign' ? '已分配地址类型' : '已移除地址类型',
      );
      setAddressTypeOpen(false);
      setSelectedKeys([]);
      actionRef.current?.reload();

      return undefined;
    } finally {
      setBatchSubmitting(false);
    }
  };

  const submitAssignees = async (): Promise<false | undefined> => {
    if (!selectedKeys.length || !batchAssignees.length) return;
    setBatchSubmitting(true);
    try {
      const body = {
        resourceIds: selectedKeys.map(String),
        assigneeIds: batchAssignees,
      };
      const response =
        assigneeMode === 'assign'
          ? await enterpriseResourceServiceBatchAssignAssignees(body)
          : await enterpriseResourceServiceBatchRemoveAssignees(body);
      if (!isWriteResponse(response)) return false;
      message.success(
        assigneeMode === 'assign' ? '已关联人员' : '已移除关联人员',
      );
      setAssigneeOpen(false);
      setSelectedKeys([]);
      actionRef.current?.reload();

      return undefined;
    } finally {
      setBatchSubmitting(false);
    }
  };

  return {
    selectedKeys,
    setSelectedKeys,
    associationPartners,
    batchAssignees,
    openAssociation(mode: typeof associationMode, searchPartners: () => void) {
      setAssociationMode(mode);
      setAssociationPartners([]);
      void searchPartners();
      setAssociationOpen(true);
    },
    openAddressType() {
      setAddressTypeMode('assign');
      setBatchAddressTypes([]);
      setAddressTypeOpen(true);
    },
    openAssignee(searchAssignees: () => void) {
      setAssigneeMode('assign');
      setBatchAssignees([]);
      void searchAssignees();
      setAssigneeOpen(true);
    },
    associationProps: {
      selectedCount: selectedKeys.length,
      submitting: batchSubmitting,
      open: associationOpen,
      setOpen: setAssociationOpen,
      mode: associationMode,
      partners: associationPartners,
      setPartners: setAssociationPartners,
      onOk: () => void submitAssociation(),
    },
    addressTypeProps: {
      selectedCount: selectedKeys.length,
      submitting: batchSubmitting,
      open: addressTypeOpen,
      setOpen: setAddressTypeOpen,
      mode: addressTypeMode,
      setMode: setAddressTypeMode,
      batchAddressTypes,
      setBatchAddressTypes,
      onOk: () => void submitAddressTypes(),
    },
    assigneeProps: {
      selectedCount: selectedKeys.length,
      submitting: batchSubmitting,
      open: assigneeOpen,
      setOpen: setAssigneeOpen,
      mode: assigneeMode,
      setMode: setAssigneeMode,
      batchAssignees,
      setBatchAssignees,
      onOk: () => void submitAssignees(),
    },
  };
}
